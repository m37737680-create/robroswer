# Traduzioni NPC

Esegui i comandi dalla cartella principale del repository.

Traduci con cache e API locale (`http://127.0.0.1:1234/v1`):

```powershell
.\traduzione\venv\Scripts\python.exe .\traduzione\tradricorsivocodifica.py
```

Ricrea i file tradotti solo dalla cache, senza API:

```powershell
.\traduzione\venv\Scripts\python.exe .\traduzione\tradricorsivocodifica.py --rebuild-from-cache
```

Applica le traduzioni:

```powershell
.\traduzione\venv\Scripts\python.exe .\traduzione\riorganization.py
```

`riorganization.py` sostituisce gli originali con i file tradotti. Fai una copia di sicurezza prima di eseguirlo.

## Traduzione delle quest

`traduzionedatadb.py` legge i file originali e crea copie tradotte con suffisso `-ita`: `data/questid2display-ita.txt`, `db/import/quest_db-ita.yml` e `db/re/quest_db-ita.yml`. Gli originali restano sempre intatti e fungono da backup. Il programma traduce i campi inglesi usando l'API locale, sincronizza i titoli per ID nei database e lascia invariati i record anomali. Protegge i nomi di mostri e oggetti presenti nei database e i nomi propri riconosciuti nel testo. Durante l'esecuzione mostra il numero e l'ID del record corrente, quanti campi ha tradotto e quanti ne restano; al termine stampa il riepilogo.

La cache persistente è sempre `questid2display_translation_cache_v3.json` nella cartella `traduzione`: a ogni avvio viene riutilizzata, non ne viene creata una nuova per sessione. Se interrompi lo script con `Ctrl+C`, le traduzioni già ottenute vengono salvate; al riavvio mostra il primo record con campi ancora assenti dalla cache e richiede al modello solo quelli mancanti. I record già tradotti vengono ricostruiti in memoria usando la stessa cache.

Controlla prima il formato del file e, facoltativamente, prova un piccolo gruppo senza scrivere i risultati:

```powershell
.\traduzione\venv\Scripts\python.exe .\traduzione\traduzionedatadb.py --check-only
.\traduzione\venv\Scripts\python.exe .\traduzione\traduzionedatadb.py --limit 5 --dry-run
```

Per tradurre e salvare tutte le voci rilevate come inglesi nelle copie `-ita`:

```powershell
.\traduzione\venv\Scripts\python.exe .\traduzione\traduzionedatadb.py
```

































#Set-ExecutionPolicy RemoteSigned -Scope Process 
python3.13 -m venv venv 
.\venv\Scripts\Activate.ps1
pip install requests


powershell -ExecutionPolicy Bypass -Command ".venv\Scripts\Activate.ps1"                                                                                                              

# 1. Avvia screen

screen -S traduzione



# 2. Esegui lo script

sudo python3 ./traduzione.py



# 3. Esci (senza terminare lo script)

CTRL + A, poi D



# 4. Da un'altra sessione SSH, ricollegati

screen -r traduzione

screen -r 12345



# 5. Se vuoi terminare tutto

CTRL + A, poi K









screen -ls













screen -S nome_sessione	Crea una nuova sessione con un nome personalizzato

screen -ls	Mostra tutte le sessioni attive

screen -r nome_sessione	Ricollegati a una sessione esistente

CTRL + A, poi D	Detach (esci lasciando il processo in esecuzione)

CTRL + A, poi K	Kill (termina la sessione corrente)

CTRL + A, poi C	Crea una nuova finestra (tab) nella stessa sessione

CTRL + A, poi N	Passa alla finestra successiva

CTRL + A, poi P	Passa alla finestra precedente

exit	Chiude la sessione (se dentro screen)











Come eseguire lo script:
Dalla cartella c:\Users\utente\Desktop\ragnarokserver\robroswer\traduzione:

Il traduttore usa solo Ollama tramite API locale OpenAI-compatible:

http://127.0.0.1:8080/v1

Modello predefinito:

google/gemma-4-e4b

La cache viene salvata in translation_cache.json. Non vengono usati Google
Translate, deep-translator, cookie o servizi esterni.

## Modalità 1: rebuild offline dalla cache

powershell
.\venv\Scripts\python tradricorsivocodifica.py --rebuild-from-cache

Questa modalità:

- non contatta Ollama e funziona senza Internet;
- ricrea e sovrascrive tutti i file -ita.txt;
- copia direttamente le frasi già presenti nella cache;
- lascia in inglese le frasi non ancora presenti nella cache;
- salva i file incompleti in translation_pending.json.

## Modalità 2: ricostruzione e completamento con Ollama

powershell
.\venv\Scripts\python tradricorsivocodifica.py

Questa è la modalità da usare per completare il lavoro:

- ricrea e sovrascrive tutti i file -ita.txt;
- usa direttamente la cache per le frasi già tradotte;
- invia a Ollama solo le frasi assenti dalla cache;
- aggiunge le nuove traduzioni alla cache;
- se la cache non esiste, la crea da zero;
- se una richiesta fallisce, salva il file in translation_pending.json;
- può essere interrotta con CTRL+C e ripresa senza perdere la cache.

Quindi il flusso consigliato è:

1. usa --rebuild-from-cache per ricostruire gli output senza Ollama;
2. avvia il comando normale quando Ollama è attivo;
3. il comando normale ricrea gli output e completa solo le frasi mancanti.

Configurazione del server locale:

- avvia Ollama o il proxy OpenAI-compatible sulla porta 8080;
- assicurati che il modello esposto si chiami google/gemma-4-e4b;
- se il nome è diverso, imposta OLLAMA_MODEL prima dell'avvio.

Esempio PowerShell:

$env:OLLAMA_MODEL = "google/gemma-4-e4b"
.\venv\Scripts\python tradricorsivocodifica.py

Per testare un singolo file:

powershell
.\venv\Scripts\python tradricorsivocodifica.py npc/cities/alberta.txt
Una volta terminato, per applicare i file tradotti (rimuovere originali e rinominare):

powershell
.\venv\Scripts\python riorganization.py
(È stato corretto anche il percorso predefinito in 

riorganization.py
).