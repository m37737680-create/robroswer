import argparse
import atexit
import json
import os
import re
import sys
import time
from pathlib import Path

import requests


if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
QUEST_FILE = SCRIPT_DIR / "data" / "questid2display.txt"
QUEST_DB_FILES = (
    SCRIPT_DIR / "db" / "import" / "quest_db.yml",
    SCRIPT_DIR / "db" / "re" / "quest_db.yml",
)
CACHE_FILE = SCRIPT_DIR / "questid2display_translation_cache_v3.json"
DEFAULT_API_URL = "http://127.0.0.1:1234/v1"
DEFAULT_MODEL = os.environ.get("OLLAMA_MODEL", "google/gemma-4-e4b")
DEFAULT_DELAY = 0.15

ENGLISH_WORDS = set(
    """
    a about after again all also an and any are as at back be become before bring
    by can check collect complete conquer deliver defeat discover do dungeon each
    find first for from get go has have head help her here hunt in into is it its
    job kill learn level look make me mine more near need new next of off on one
    or our out over reach receive return search second speak spoke start take talk
    the their them then there these they thing this those through to try two up
    visit was we what when where which who with you your
    academy adventure adventurer battle change class collect complete defeat
    experience instructor item level monster quest reward solo training
    aid change-changing great heaviest introduction looking things
    """.split()
)

NPC_TITLE_WORDS = set(
    """
    captain clerk doctor father guard instructor knight manager merchant mother
    officer owner professor recruiter sage sister soldier therapist tutor wizard
    adventurer chief director expert guildsman guide principal researcher
    """.split()
)
NPC_TITLE_PREFIX_WORDS = {
    "academy", "adept", "attribute", "battle", "great", "high", "information",
}

ITALIAN_WORDS = set(
    """
    a ad al alla alle anche ancora avere avrai avrete che chi ci con cosa da dal
    dalla dalle degli dei del della delle di dove e ed era essere fai fare fino
    fra gli ha hai hanno il in indica insieme la le lo loro lui ma mi mio molti
    nel nella nelle non o per poi può puoi quale quando questo qui se sei senza
    sarà sono su sul sulla tra un una uno vai viene visita trova parla parla
    completa consegna raccogli uccidi sconfiggi ottieni missione livello
    accademia avanzata attributi attributo capitano classe classi cronaca
    entrata guida guardia incantamenti introduzione iscrizione istruttore
    nebbia negozi oscura percorso prima raffinamento seconda terza titolo
    verso
    """.split()
)

WORD_RE = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ]+")
GAME_ID_RE = re.compile(r"\b[a-zA-Z][a-zA-Z0-9]*(?:_[a-zA-Z0-9]+)+\b")
ITALIAN_ELISION_RE = re.compile(
    r"(?<!\w)(all|dell|nell|sull|dall|coll|un|l|d|c|m|s|t|v|quell|quest)'(?=[a-zà-öø-ÿ])",
    re.IGNORECASE,
)
HEADER_RE = re.compile(r"^(\d+)#([^#]*)#([^#]*)#([^#]*)#$")
QUEST_ID_RE = re.compile(r"^\s*-\s*Id:\s*(\d+)\s*(?:#.*)?$")
TITLE_RE = re.compile(r"^(?P<prefix>\s*Title:\s*)(?P<value>.*?)(?P<ending>\r\n|\n|\r)?$")
KEEP_TOKEN_RE = re.compile(r"__KEEP_(\d+)__")


def line_parts(line):
    if line.endswith("\r\n"):
        return line[:-2], "\r\n"
    if line.endswith("\n") or line.endswith("\r"):
        return line[:-1], line[-1:]
    return line, ""


def read_text_exact(path):
    with path.open("r", encoding="utf-8", newline="") as file:
        return file.read()


def parse_records(lines):
    records = []
    malformed = []
    index = 0

    while index < len(lines):
        header, _ = line_parts(lines[index])
        header_match = HEADER_RE.fullmatch(header)
        if not header_match:
            if re.match(r"^\d+#", header):
                malformed.append((index + 1, header))
            index += 1
            continue

        body_indexes = []
        cursor = index + 1
        valid = True
        while cursor < len(lines) and len(body_indexes) < 3:
            body, _ = line_parts(lines[cursor])
            if body == "" or re.match(r"^\d+#", body):
                break
            if not body.endswith("#") or "#" in body[:-1]:
                valid = False
                break
            body_indexes.append(cursor)
            cursor += 1

        if not body_indexes:
            valid = False

        separator_index = None
        if valid and cursor < len(lines):
            following, _ = line_parts(lines[cursor])
            if following == "":
                separator_index = cursor
            elif not re.match(r"^\d+#", following):
                valid = False

        if not valid:
            malformed.append((index + 1, header))
            index += 1
            continue

        records.append({
            "start": index,
            "id": int(header_match.group(1)),
            "title": header_match.group(2),
            "body_indexes": body_indexes,
        })
        index = (separator_index + 1) if separator_index is not None else cursor

    return records, malformed


def language_word_counts(text):
    normalized = GAME_ID_RE.sub(" ", text).replace("’", "'")
    words = [word.casefold() for word in WORD_RE.findall(normalized)]
    english_hits = sum(word in ENGLISH_WORDS for word in words)
    italian_hits = sum(word in ITALIAN_WORDS for word in words)
    elisions = [match.group(1).casefold() for match in ITALIAN_ELISION_RE.finditer(normalized)]
    english_hits -= sum(word in ENGLISH_WORDS for word in elisions)
    italian_hits += len(elisions)
    return english_hits, italian_hits


def is_english_candidate(text):
    english_hits, italian_hits = language_word_counts(text)
    return english_hits > 0 and english_hits > italian_hits


def is_italian_candidate(text):
    english_hits, italian_hits = language_word_counts(text)
    return italian_hits > 0 and italian_hits >= english_hits


def yaml_scalar_parts(value):
    quote = None
    quote_end = len(value)
    escaped = False
    for index, char in enumerate(value):
        if quote == '"':
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                quote = None
                quote_end = index + 1
        elif quote == "'":
            if char == "'" and index + 1 < len(value) and value[index + 1] == "'":
                continue
            elif char == "'":
                quote = None
                quote_end = index + 1
        elif char in ("'", '"') and not value[:index].strip():
            quote = char
        elif char == "#" and (index == 0 or value[index - 1].isspace()):
            scalar = value[:index].rstrip()
            return scalar, value[len(scalar):], None

    if quote is not None:
        return value, "", quote
    if quote_end < len(value):
        return value[:quote_end], value[quote_end:], value[0]
    return value.rstrip(), value[len(value.rstrip()):], None


def decode_yaml_scalar(scalar):
    stripped = scalar.strip()
    if stripped.startswith('"'):
        if not stripped.endswith('"'):
            raise ValueError("Valore YAML con virgolette doppie non chiuse.")
        return json.loads(stripped), '"'
    if stripped.startswith("'"):
        if not stripped.endswith("'"):
            raise ValueError("Valore YAML con virgolette singole non chiuse.")
        return stripped[1:-1].replace("''", "'"), "'"
    return stripped, None


def encode_yaml_scalar(value, quote_style):
    if quote_style == '"':
        return json.dumps(value, ensure_ascii=False)
    if quote_style == "'":
        return "'" + value.replace("'", "''") + "'"
    if (
        value
        and value == value.strip()
        and not value.startswith(tuple("!&*{}[],#?|-<>=@`'\""))
        and not re.search(r":\s|[\r\n]|\s#", value)
    ):
        return value
    return json.dumps(value, ensure_ascii=False)


def update_yaml_titles(path, titles):
    original = read_text_exact(path)
    lines = original.splitlines(keepends=True)
    current_id = None
    updated = set()

    for index, line in enumerate(lines):
        content, ending = line_parts(line)
        id_match = QUEST_ID_RE.match(content)
        if id_match:
            current_id = int(id_match.group(1))
            continue
        if current_id not in titles:
            continue

        title_match = TITLE_RE.match(line)
        if not title_match:
            continue
        scalar, comment, _ = yaml_scalar_parts(title_match.group("value"))
        try:
            old_title, quote_style = decode_yaml_scalar(scalar)
        except ValueError as error:
            print(
                f"Avviso: titolo YAML anomalo per ID {current_id} in {path.name}: {error}",
                file=sys.stderr,
            )
            continue
        new_title = titles[current_id]
        if old_title == new_title:
            updated.add(current_id)
            continue
        encoded = encode_yaml_scalar(new_title, quote_style)
        lines[index] = title_match.group("prefix") + encoded + comment + ending
        updated.add(current_id)
        current_id = None

    return "".join(lines), updated


def yaml_names_from_file(path):
    names = set()
    try:
        with path.open("r", encoding="utf-8-sig") as file:
            for line in file:
                match = re.match(r"^\s+Name:\s*(.*?)\s*$", line)
                if not match:
                    continue
                scalar, _, _ = yaml_scalar_parts(match.group(1))
                try:
                    name, _ = decode_yaml_scalar(scalar)
                except ValueError:
                    continue
                if len(name) > 1 and re.search(r"[A-Za-z]", name):
                    names.add(name.casefold())
    except OSError as error:
        print(f"Avviso: impossibile leggere il glossario {path}: {error}", file=sys.stderr)
    return names


def load_game_names():
    names = set()
    database_roots = (
        REPO_ROOT / "serve" / "rathena" / "db" / "re",
        SCRIPT_DIR / "db" / "re",
    )
    for root in database_roots:
        if not root.is_dir():
            continue
        for pattern in ("item_db_*.yml", "mob_db*.yml"):
            for path in root.glob(pattern):
                names.update(yaml_names_from_file(path))
    return names


def find_game_name_spans(text, names):
    tokens = list(re.finditer(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9][A-Za-zÀ-ÖØ-öø-ÿ0-9'’_-]*", text))
    spans = []
    start = 0
    while start < len(tokens):
        token = tokens[start].group(0)
        if not token[:1].isupper():
            start += 1
            continue

        match_end = None
        for end in range(min(start + 8, len(tokens)), start, -1):
            candidate = text[tokens[start].start():tokens[end - 1].end()].casefold()
            if candidate in names:
                match_end = end
                break
        if match_end is None:
            start += 1
            continue
        spans.append((tokens[start].start(), tokens[match_end - 1].end()))
        start = match_end
    return spans


def find_proper_name_spans(text):
    tokens = list(re.finditer(r"\b[A-Z][A-Za-zÀ-ÖØ-öø-ÿ'’-]*\b", text))
    common_words = ENGLISH_WORDS | ITALIAN_WORDS
    connectors = {"de", "del", "della", "di", "of", "van", "von"}
    spans = []

    for index, token in enumerate(tokens):
        word = token.group(0).casefold()
        is_npc_title = word in NPC_TITLE_WORDS
        if word in common_words and not is_npc_title:
            continue

        first = index
        last = index
        while first > 0:
            previous = tokens[first - 1]
            previous_word = previous.group(0).casefold()
            gap = text[previous.end():tokens[first].start()]
            if gap.isspace() and (
                previous_word in connectors
                or previous_word not in common_words
                or previous_word in NPC_TITLE_WORDS
            ):
                first -= 1
            else:
                break
        while last + 1 < len(tokens):
            following = tokens[last + 1]
            following_word = following.group(0).casefold()
            gap = text[tokens[last].end():following.start()]
            if gap.isspace() and (
                following_word in connectors
                or following_word not in common_words
                or following_word in NPC_TITLE_WORDS
            ):
                last += 1
            else:
                break

        start = tokens[first].start()
        end = tokens[last].end()
        if is_npc_title:
            while first > 0:
                previous = tokens[first - 1]
                previous_word = previous.group(0).casefold()
                if (
                    text[previous.end():tokens[first].start()].isspace()
                    and (
                        previous_word in NPC_TITLE_PREFIX_WORDS
                        or previous_word in NPC_TITLE_WORDS
                        or previous_word not in common_words
                    )
                ):
                    first -= 1
                    start = tokens[first].start()
                else:
                    break
            while last + 1 < len(tokens):
                following = tokens[last + 1]
                following_word = following.group(0).casefold()
                if (
                    text[tokens[last].end():following.start()].isspace()
                    and (
                        following_word in NPC_TITLE_PREFIX_WORDS
                        or following_word in NPC_TITLE_WORDS
                        or following_word not in common_words
                    )
                ):
                    last += 1
                    end = following.end()
                else:
                    break
        spans.append((start, end))

    return spans


def record_text_fields(lines, record):
    yield record["title"]
    for body_index in record["body_indexes"]:
        body, _ = line_parts(lines[body_index])
        yield body[:-1]


class QuestTranslator:
    def __init__(self, api_url, model, delay, cache_path, names, cache_write=True):
        self.api_url = api_url.rstrip("/")
        self.model = model
        self.delay = delay
        self.cache_path = cache_path
        self.names = names
        self.cache_write = cache_write
        self.session = requests.Session()
        self.session.headers.update({
            "Content-Type": "application/json",
            "Authorization": "Bearer sk-no-key-required",
        })
        self.cache = {}
        self.dirty = 0
        self.stats = {
            "api_calls": 0,
            "cache_hits": 0,
            "translated": 0,
            "skipped_italian_or_ambiguous": 0,
            "failed": 0,
        }
        self.load_cache()
        if self.cache_write:
            atexit.register(self.save_cache)

    def load_cache(self):
        if not self.cache_path.exists():
            return
        try:
            data = json.loads(self.cache_path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            raise RuntimeError(f"Cache non leggibile ({self.cache_path}): {error}") from error
        if not isinstance(data, dict):
            raise RuntimeError(f"La cache {self.cache_path} non contiene un oggetto JSON.")
        self.cache = {
            key: value for key, value in data.items()
            if isinstance(key, str) and isinstance(value, str)
        }

    def save_cache(self, force=False):
        if not self.cache_write:
            return
        if not self.dirty and not force:
            return
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.cache_path.with_suffix(self.cache_path.suffix + ".tmp")
        temporary.write_text(
            json.dumps(self.cache, ensure_ascii=False, indent=1) + "\n",
            encoding="utf-8",
            newline="",
        )
        os.replace(temporary, self.cache_path)
        self.dirty = 0

    def cached_translation(self, text):
        cached = self.cache.get(text)
        if (
            cached
            and "\n" not in cached
            and "\r" not in cached
            and "#" not in cached
        ):
            return cached
        return None

    def mask_protected_text(self, text):
        spans = find_game_name_spans(text, self.names)
        spans.extend(find_proper_name_spans(text))
        for match in re.finditer(
            r"<[^<>]*>|\^[0-9A-Fa-f]{6}|\\[nt]|"
            r"\b[a-zA-Z][a-zA-Z0-9]*(?:_[a-zA-Z0-9]+)+\b|"
            r"\b\d+(?:[.,]\d+)*\b",
            text,
        ):
            spans.append((match.start(), match.end()))

        spans.sort(key=lambda span: (span[0], -(span[1] - span[0])))
        chosen = []
        for span in spans:
            if chosen and span[0] < chosen[-1][1]:
                continue
            chosen.append(span)

        protected = []
        pieces = []
        cursor = 0
        for start, end in chosen:
            pieces.append(text[cursor:start])
            token = f"__KEEP_{len(protected)}__"
            protected.append(text[start:end])
            pieces.append(token)
            cursor = end
        pieces.append(text[cursor:])
        return "".join(pieces), protected

    def is_translatable(self, text):
        if not text.strip():
            return False
        protected_text, _ = self.mask_protected_text(text)
        remaining_text = KEEP_TOKEN_RE.sub(" ", protected_text)
        return is_english_candidate(remaining_text)

    def translate(self, text):
        if not self.is_translatable(text):
            self.stats["skipped_italian_or_ambiguous"] += 1
            return None
        if KEEP_TOKEN_RE.search(text):
            self.stats["failed"] += 1
            print("Campo saltato: contiene già un segnaposto riservato.", file=sys.stderr)
            return None

        cached = self.cached_translation(text)
        if cached is not None:
            self.stats["cache_hits"] += 1
            return cached

        leading = re.match(r"^\s*", text).group(0)
        trailing = re.search(r"\s*$", text).group(0)
        core = text[len(leading):len(text) - len(trailing)] if trailing else text[len(leading):]
        protected_text, protected = self.mask_protected_text(core)
        if not is_english_candidate(KEEP_TOKEN_RE.sub(" ", protected_text)):
            self.stats["skipped_italian_or_ambiguous"] += 1
            return text
        payload = {
            "model": self.model,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "Translate this Ragnarok Online quest UI text from English to natural Italian. "
                        "Return only the translation as one line, with no quotes or explanation. "
                        "If a phrase is already Italian, leave it unchanged. Keep every __KEEP_n__ "
                        "placeholder exactly as provided and in the same order. Do not translate NPC "
                        "or character names, monster names, item names, materials, skills, classes, "
                        "map names or game terminology; if the text is only a proper name or game "
                        "term, return it unchanged. Translate only the surrounding sentence. "
                        "Do not add or remove facts, quantities, requirements, or punctuation."
                    ),
                },
                {"role": "user", "content": protected_text},
            ],
            "temperature": 0,
        }

        try:
            if self.delay > 0:
                time.sleep(self.delay)
            response = self.session.post(
                f"{self.api_url}/chat/completions",
                json=payload,
                timeout=120,
            )
            response.raise_for_status()
            self.stats["api_calls"] += 1
            data = response.json()
            response_text = data["choices"][0]["message"]["content"]
            if not isinstance(response_text, str):
                raise ValueError("Il modello non ha restituito testo.")
            translated = response_text.strip()
            if (
                not translated
                or "\n" in translated
                or "\r" in translated
                or "#" in translated
            ):
                raise ValueError("Il modello ha restituito testo vuoto o delimitatori non validi.")

            returned_tokens = KEEP_TOKEN_RE.findall(translated)
            if returned_tokens != [str(index) for index in range(len(protected))]:
                raise ValueError("Il modello ha modificato o riordinato i segnaposto protetti.")

            translated = KEEP_TOKEN_RE.sub(
                lambda match: protected[int(match.group(1))],
                translated,
            )
            if "#" in translated or "\n" in translated or "\r" in translated:
                raise ValueError("La traduzione contiene caratteri non ammessi nel campo.")

            translated = leading + translated + trailing
            self.cache[text] = translated
            self.dirty += 1
            self.stats["translated"] += 1
            if self.dirty >= 25:
                self.save_cache()
            return translated
        except (requests.RequestException, ValueError, KeyError, TypeError, IndexError) as error:
            self.stats["failed"] += 1
            print(f"Traduzione saltata per {text[:70]!r}: {error}", file=sys.stderr)
            return None


def format_display_field(text):
    if "#" in text or "\n" in text or "\r" in text:
        return None
    return text + "#"


def write_atomic(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(text, encoding="utf-8", newline="")
    os.replace(temporary, path)


def translated_copy_path(path):
    return path.with_name(f"{path.stem}-ita{path.suffix}")


def print_translation_progress(record_number, record_count, record, field_name,
                               translated_records, total_records,
                               translated_fields, total_fields, status):
    remaining_records = max(0, total_records - translated_records)
    remaining_fields = max(0, total_fields - translated_fields)
    print(
        f"[Record {record_number}/{record_count} | ID {record['id']} | {field_name}] "
        f"{status} - record tradotti: {translated_records}/{total_records}; "
        f"record mancanti: {remaining_records}; campi tradotti: "
        f"{translated_fields}/{total_fields}; campi mancanti: {remaining_fields}",
        flush=True,
    )


def process(args):
    if not QUEST_FILE.is_file():
        raise FileNotFoundError(f"File quest non trovato: {QUEST_FILE}")
    original = read_text_exact(QUEST_FILE)
    lines = original.splitlines(keepends=True)
    records, malformed = parse_records(lines)
    if not records:
        raise RuntimeError(f"Nessun record valido trovato in {QUEST_FILE}")

    print(f"Record validi: {len(records)}; record anomali ignorati: {len(malformed)}")
    for line_number, header in malformed:
        print(
            f"Record anomalo ignorato alla riga {line_number}: {header[:120]!r}",
            file=sys.stderr,
        )
    if args.check_only:
        print("Controllo completato: nessun file modificato e nessuna chiamata al modello.")
        return

    translator = QuestTranslator(
        api_url=args.api_url,
        model=args.model,
        delay=args.delay,
        cache_path=CACHE_FILE,
        names=load_game_names(),
        cache_write=not args.dry_run,
    )
    record_candidate_counts = []
    record_pending_counts = []
    total_text_fields = 0
    for record in records:
        texts = list(record_text_fields(lines, record))
        candidates = [text for text in texts if translator.is_translatable(text)]
        record_candidate_counts.append(len(candidates))
        record_pending_counts.append(
            sum(1 for text in candidates if translator.cached_translation(text) is None)
        )
        total_text_fields += sum(1 for text in texts if text.strip())

    record_limit = min(len(records), args.limit or len(records))
    total_english_fields = sum(record_candidate_counts)
    total_english_records = sum(1 for count in record_candidate_counts if count)
    pending_indexes = [
        index for index, count in enumerate(record_pending_counts[:record_limit]) if count
    ]
    pending_fields = sum(record_pending_counts[:record_limit])
    resume_record = pending_indexes[0] + 1 if pending_indexes else record_limit + 1
    print(
        f"Record con testo inglese: {total_english_records}; "
        f"campi inglesi: {total_english_fields}; record da analizzare: "
        f"{record_limit}/{len(records)}.",
        flush=True,
    )
    if pending_indexes:
        print(
            f"Cache riutilizzata: {len(translator.cache)} traduzioni da "
            f"{translator.cache_path.name}; ripresa dal record {resume_record}/"
            f"{record_limit}, con {len(pending_indexes)} record e "
            f"{pending_fields} campi ancora da tradurre.",
            flush=True,
        )
    else:
        print(
            f"Cache riutilizzata: {len(translator.cache)} traduzioni da "
            f"{translator.cache_path.name}; nessun campo nuovo da inviare al modello.",
            flush=True,
        )

    title_translations = {}
    translated_fields = 0
    translated_records = 0
    skipped_records = 0

    def report_progress(*progress_args):
        if progress_args[0] >= resume_record:
            print_translation_progress(*progress_args)

    for record_number, record in enumerate(records, 1):
        if args.limit and record_number > args.limit:
            break
        header_index = record["start"]
        header, header_ending = line_parts(lines[header_index])
        header_parts = header.split("#")
        title = record["title"]
        body_fields = []
        for body_index in record["body_indexes"]:
            body, _ = line_parts(lines[body_index])
            body_fields.append((body_index, body[:-1]))
        record_candidates = record_candidate_counts[record_number - 1]
        candidate_label = (
            f"{record_candidates} campo da tradurre"
            if record_candidates == 1
            else f"{record_candidates} campi da tradurre"
        )
        report_progress(
            record_number,
            record_limit,
            record,
            candidate_label if record_candidates else "-",
            translated_records,
            total_english_records,
            translated_fields,
            total_english_fields,
            "In elaborazione" if record_candidates else "Nessun campo inglese",
        )

        if translator.is_translatable(title):
            translated_title = translator.translate(title)
            if translated_title is not None and translated_title != title:
                candidate = "#".join((header_parts[0], translated_title, header_parts[2], header_parts[3], ""))
                if HEADER_RE.fullmatch(candidate):
                    lines[header_index] = candidate + header_ending
                    title_translations[record["id"]] = translated_title
                    if not translator.is_translatable(translated_title):
                        translated_fields += 1
                    report_progress(
                        record_number, record_limit, record, "titolo",
                        translated_records, total_english_records,
                        translated_fields, total_english_fields,
                        "Tradotto" if not translator.is_translatable(translated_title) else "Parzialmente tradotto",
                    )
                else:
                    skipped_records += 1
                    print(f"Titolo saltato per ID {record['id']}: formato non valido.", file=sys.stderr)
                    report_progress(
                        record_number, record_limit, record, "titolo",
                        translated_records, total_english_records,
                        translated_fields, total_english_fields, "Saltato: formato non valido",
                    )
            else:
                report_progress(
                    record_number, record_limit, record, "titolo",
                    translated_records, total_english_records,
                    translated_fields, total_english_fields, "Non tradotto",
                )
        elif is_italian_candidate(title):
            title_translations[record["id"]] = title

        for body_index, source_text in body_fields:
            if not translator.is_translatable(source_text):
                continue
            translated_text = translator.translate(source_text)
            if translated_text is None or translated_text == source_text:
                report_progress(
                    record_number, record_limit, record, "descrizione",
                    translated_records, total_english_records,
                    translated_fields, total_english_fields, "Non tradotto",
                )
                continue
            _, ending = line_parts(lines[body_index])
            replacement = format_display_field(translated_text)
            if replacement is None or not replacement.endswith("#"):
                skipped_records += 1
                print(f"Campo saltato per ID {record['id']}: delimitatore non valido.", file=sys.stderr)
                report_progress(
                    record_number, record_limit, record, "descrizione",
                    translated_records, total_english_records,
                    translated_fields, total_english_fields, "Saltato: delimitatore non valido",
                )
                continue
            lines[body_index] = replacement + ending
            fully_translated = not translator.is_translatable(translated_text)
            if fully_translated:
                translated_fields += 1
            report_progress(
                record_number, record_limit, record, "descrizione",
                translated_records, total_english_records,
                translated_fields, total_english_fields,
                "Tradotto" if fully_translated else "Parzialmente tradotto",
            )

        if record_candidates:
            updated_header, _ = line_parts(lines[header_index])
            updated_title = updated_header.split("#", 4)[1]
            remaining_record_fields = [updated_title]
            remaining_record_fields.extend(
                line_parts(lines[index])[0][:-1] for index, _ in body_fields
            )
            record_complete = not any(
                translator.is_translatable(text) for text in remaining_record_fields
            )
            if record_complete:
                translated_records += 1
            report_progress(
                record_number, record_limit, record, "riepilogo record",
                translated_records, total_english_records,
                translated_fields, total_english_fields,
                "Record completato" if record_complete else "Record ancora da completare",
            )

    translated_display = "".join(lines)
    if len(translated_display.splitlines()) != len(original.splitlines()):
        raise RuntimeError("Verifica fallita: il numero di righe del file sarebbe cambiato.")
    if [m.group(1) for m in re.finditer(r"(?m)^(\d+)#", original)] != [
        m.group(1) for m in re.finditer(r"(?m)^(\d+)#", translated_display)
    ]:
        raise RuntimeError("Verifica fallita: uno o più ID quest sarebbero cambiati.")
    if sum(line.count("#") for line in original.splitlines()) != sum(
        line.count("#") for line in translated_display.splitlines()
    ):
        raise RuntimeError("Verifica fallita: il numero totale di delimitatori # sarebbe cambiato.")

    updated_databases = {}
    for database in QUEST_DB_FILES:
        if not database.is_file():
            print(f"Avviso: database quest non trovato, ignorato: {database}", file=sys.stderr)
            continue
        updated_text, updated_ids = update_yaml_titles(database, title_translations)
        updated_databases[database] = updated_text
        not_found = set(title_translations) - updated_ids
        if not_found:
            print(
                f"Avviso: {database.name}: nessun Title corrispondente per gli ID "
                + ", ".join(str(value) for value in sorted(not_found)),
                file=sys.stderr,
            )

    if args.dry_run:
        print("Modalità dry-run: file non modificati.")
    else:
        display_copy = translated_copy_path(QUEST_FILE)
        write_atomic(display_copy, translated_display)
        print(f"Copia tradotta salvata: {display_copy}")
        for path, content in updated_databases.items():
            database_copy = translated_copy_path(path)
            write_atomic(database_copy, content)
            print(f"Copia tradotta salvata: {database_copy}")

    if not args.dry_run:
        translator.save_cache(force=True)
    print(
        f"Campi di testo analizzati: {total_text_fields}; record inglesi: "
        f"{translated_records}/{total_english_records}; record ancora da completare: "
        f"{max(0, total_english_records - translated_records)}; campi inglesi: "
        f"{translated_fields}/{total_english_fields}; campi ancora da tradurre: "
        f"{max(0, total_english_fields - translated_fields)}; "
        f"già italiani o non riconosciuti come inglese: "
        f"{total_text_fields - total_english_fields}; errori/skippati: "
        f"{translator.stats['failed'] + skipped_records}; titoli quest sincronizzati: "
        f"{len(title_translations)}."
    )
    print(
        f"Chiamate al modello: {translator.stats['api_calls']}; cache: "
        f"{translator.stats['cache_hits']} hit."
    )


def main():
    parser = argparse.ArgumentParser(
        description="Traduce le voci inglesi di questid2display e sincronizza i titoli nei quest_db."
    )
    parser.add_argument("--api-url", default=DEFAULT_API_URL, help="URL base API locale OpenAI-compatible")
    parser.add_argument("--model", default=DEFAULT_MODEL, help="Modello configurato nel server locale")
    parser.add_argument("--delay", type=float, default=DEFAULT_DELAY, help="Pausa tra richieste in secondi")
    parser.add_argument("--limit", type=int, default=0, help="Limita il numero di record per una prova")
    parser.add_argument("--dry-run", action="store_true", help="Traduci ma non scrivere i file")
    parser.add_argument("--check-only", action="store_true", help="Controlla la struttura senza chiamare il modello")
    args = parser.parse_args()

    if args.delay < 0:
        parser.error("--delay non può essere negativo")
    if args.limit < 0:
        parser.error("--limit non può essere negativo")
    process(args)


if __name__ == "__main__":
    main()
