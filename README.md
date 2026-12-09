# RagnaDocker

## Config Emulador

#### 1 º - Baixe o emulador ou adicione o seu emulador na pasta [serve](https://github.com/rathena) como rathena.
EXP: 
````
  ./serve/rathena
````
#### 2 º - Referencia do seu amulador.
EXP: 
````
- ./serve/rathena:/emulador
````
#### 3 º - Nas configurações de acesso ao banco de dados que os emuladores utilizam como o arquivo ````inter_athena.conf````, substitua ````127.0.0.1```` por ````db````.
EXP-PASTA: 
````
  /db/sql-file
    - item_db.sql
    - mob_db.sql
    - logs.sql
    - main.sql
````
EXP-docker-compose.yaml: 
````
  - ./db/sql-files:/docker-entrypoint-initdb.d
````

#### 4 º - Nas configurações de acesso como ````char_athena.conf````, ````login_athena.conf```` e ````map_athena.conf```` substitua ````127.0.0.1```` por ````server````.
#### Mudar os arquivos
````
    rathena/conf/inter_athena.conf
    rathena/conf/char_athena.conf  
    rathena/conf/map_athena.conf
    rathena/conf/login_athena.conf
    rathena/conf/subnet_athena.conf
    rathena/src/custom/defines_pre.hpp
````
## Arquivos inter_athena.conf
Mude de as linhas ````_ip: 127.0.0.1```` para ````_ip: db````
EXP:
````login_server_ip: 127.0.0.1```` para  ````login_server_ip: db````
## Arquivos char_athena.conf
Mude as linhas
````
//login_ip: 127.0.0.1
//bind_ip: 127.0.0.1
//char_ip: 127.0.0.1
````
Para
````
login_ip: serve
bind_ip: serve
char_ip: serve
````
Lembrar de remover ````//```` os comentário
## Arquivos map_athena.conf
Mude as linhas
````
//char_ip: 127.0.0.1
//bind_ip: 127.0.0.1
//map_ip: 127.0.0.1
````
Para
````
char_ip: serve
bind_ip: serve
map_ip: serve
````
Lembrar de remover ````//```` os comentário
## Arquivos login_athena.conf
Mude as linhas
````
//bind_ip: 127.0.0.1
````
Para
````
bind_ip: serve
````
Lembrar de remover ````//```` os comentário
## Packet obfuscation

Il progetto usa `PACKETVER=20141022`, compatibile con la build roBrowser
inclusa nel progetto. Il client roBrowser deve usare lo stesso packetver e
`packetKeys: true`.

Le chiavi:
````
#define PACKET_OBFUSCATION_KEY1 0x290551EA
#define PACKET_OBFUSCATION_KEY2 0x2B952C75
#define PACKET_OBFUSCATION_KEY3 0x2D67669B
````
sono le chiavi ufficiali per `PACKETVER=20141022`.
<details><summary><b>NEMO to diff ur client Packet Encryption</b></summary>
<p>

Use NEMO to diff ur client, and...

Do NOT select:

Disable Packet Encryption (Recommended)
Select:

Packet First Key Encryption, and following ur 1st key
Packet Second Key Encryption, and following ur 2nd key
Packet Third Key Encryption, and following ur 3rd key
Then make sure put your custom keys on db/[import/]packet_db.txt, in packet_keys_use: <key1>,<key2>,<key3>

[packet-keys](https://www.robrowser.com/prototype/packet-keys/)

</p>
</details>

#### Copile o seu emulador. 
Elembrar de acessar o conteiner do emulador ````docker exec -i -t serve-ragnarok /bin/bash````.

Exemplo:  ````./configure --enable-packetver=20230404 && make clean && make server```` ou ````./entrypoint.sh````
## Config RoBrawser
#### Mudar os arquivos
````
    app/roBrowser/client/Client.php
    app/roBrowser/client/index.php
    e
    app/roBrowser/client/BGM
    app/roBrowser/client/data
    app/roBrowser/client/resources
````
## Arquivos Client.php
Mude as linhas
````if (file_exists($local_pathEncoded) && !is_dir($local_pathEncoded) && is_readable($local_pathEncoded)) {````

Para

````if (file_exists($local_pathEncoded) && is_readable($local_pathEncoded)) {````

## Arquivos index.php
#### 1º passo
Mude as linhas
````if (empty($_SERVER['REDIRECT_STATUS']) || $_SERVER['REDIRECT_STATUS'] != 404 || empty($_SERVER['REQUEST_URI'])) {````

Para

````if (empty($_SERVER['REDIRECT_STATUS']) || empty($_SERVER['REQUEST_URI'])) {````

#### 2º passo
Comentar a linha
````
if (!preg_match( '/\/('. $directory . '\/)?(data|BGM)\//', $path)) {
		Debug::write('Forbidden directory, you can just access files located in data and BGM folder.', 'error');
		Debug::output();
	}
````

Para

````
	// if (!preg_match( '/\/('. $directory . '\/)?(data|BGM)\//', $path)) {
	// 	Debug::write('Forbidden directory, you can just access files located in data and BGM folder.', 'error');
	// 	Debug::output();
	// }
````

#### 4º passo
1 - app/roBrowser/client/BGM
  - Os arquivos .mp3 do seu serve

2 - app/roBrowser/client/data
  - Adicione a sua pasta ````data```` em ````./data````.
 
3 - app/roBrowser/client/resources
  - E em ````resources```` a ````data.grf```` completa com a ````DATA.INI```` configurada.

Il client remoto può leggere direttamente i file dai GRF indicati in
`client/resources/DATA.INI`; non è necessario esportare tutto il contenuto di
`data.grf` nella cartella `client/data`. `CLIENT_AUTOEXTRACT` deve restare
`false`. La cartella `data` viene controllata prima dei GRF e può contenere
solo override o file personalizzati.


# Comandos Mais usados 
#### Start o docker-composer
docker-compose -f "docker-compose.yaml" up -d --build
docker compose --env-file .env.renewal up -d --build --force-recreate
#### Stop o docker-composer
docker compose -f "docker-compose.yaml" down
docker compose --env-file .env.renewal down
#### Configurar o Emulador
"./configure && make clean && make server" ou "./configure && make clean && make sql"
#### Start do emulador 
"./athena-start start"
#### Start no proxy 
"wsproxy -a serve:6900,serve:6121,serve:5121"

Obs:
````
	1 - Quando terminar de rodar os comandos é só abrir o navegador http://localhost:8080/
	2 - Os navegadores modernos impõem políticas de segurança mais rígidas, e conexões WebSocket devem ser feitas por meio de URLs seguras (WSS) quando a página principal é carregada por HTTPS. Utilize o ROBrowser no mesmo servidor do emulador para facilitar a comunicação.
	3  - Teste a sua conexão com o websocat. Tente instalar utilizando cargo install websocat e executando o comando como exemplo: "websocat ws://websocket.example.com:5999/127.0.0.1:690"	
````

## Atualizações e hardening Docker

I servizi dell'applicazione ora vengono eseguiti senza root e senza
capabilities. PHP-FPM usa UID/GID `1001` per impostazione predefinita. Su host
Linux imposta `APP_UID` e `APP_GID` con l'UID/GID non-root proprietario dei
file client, necessario per la cache GRF.

Il pannello phpMyAdmin è pubblicato solo su `127.0.0.1` per impostazione
predefinita. Per renderlo raggiungibile da un altro host, usa un tunnel SSH
oppure imposta `PHPMYADMIN_BIND_ADDRESS` consapevolmente.

Il container dell'emulatore usa Ubuntu 26.04 e PCRE2. Poiché la versione
corrente di rAthena usa ancora le API PCRE1, `entrypoint.sh` compila un piccolo
adattatore compatibile verso PCRE2 e abilita `PCRE_SUPPORT`, incluse le funzioni
script `preg_match` e `defpattern`. L'adattatore copre le API e le opzioni
attualmente usate da rAthena in questo repository; non aggiunge PCRE1, ormai
legacy e non disponibile nei repository Ubuntu 26.04.
Le directory `serve/rathena/npc` e `serve/rathena/db` sono montate direttamente
nel container in sola lettura. Le modifiche locali diventano visibili nel
runtime senza ricreare l'immagine Docker; per applicarle in gioco serve il
comando di reload rAthena appropriato (per gli NPC, `@reloadscript`).
L'entrypoint esclude entrambe dalla sincronizzazione sul volume di build per
non sovrascrivere i mount read-only.

L'immagine MariaDB usa `13.1.2` e monta il datadir standard `db/dbdata`.
L'eventuale datadir della versione 12.3 viene conservato separatamente come
`db/dbdata-12.3-backup`; non riutilizzare un datadir tra versioni maggiori.
Per migrare i dati serve un backup logico e un restore verificato sulla nuova
versione. [Percorsi ufficiali di upgrade MariaDB](https://mariadb.com/docs/server/server-management/install-and-upgrade-mariadb/upgrading/mariadb-community-server-upgrade-paths.md).
Compose abilita `MARIADB_AUTO_UPGRADE=1`: l'immagine ufficiale esegue
`mariadb-upgrade` all'avvio quando rileva che le tabelle di sistema richiedono
un aggiornamento e conserva un backup delle tabelle `mysql` nel datadir.
Questa opzione non sostituisce un backup completo né rende sicuri salti di
versione non supportati.
Il volume Docker `fluxcp-schema-versions` conserva invece gli indicatori delle
migrazioni FluxCP tra le ricreazioni del container.

Il WebSocket proxy del gioco accetta connessioni soltanto ai tre servizi
rAthena configurati (login, character e map) e viene verificato tramite
healthcheck prima dell'avvio del client Renewal.

## BunkerWeb e roBrowser

BunkerWeb mantiene la `Permissions-Policy` restrittiva predefinita, ma consente
`autoplay`, `fullscreen` e `gamepad` sullo stesso host per roBrowser. I valori
predefiniti li disabilitano e possono impedire l'audio, il fullscreen o l'uso
del gamepad. La policy usa solo direttive supportate dai browser correnti per
evitare gli avvisi sulle feature sconosciute. Le risposte di `/renewal/` sono
bufferizzate; il WebSocket `/renewal/wsproxy/` resta non bufferizzato.
`text/plain` resta escluso da gzip. Il client carica prima
`msgstringtable.txt` e poi prova anche il CSV: un 404 sul CSV è normale se quel
file opzionale non esiste e non impedisce la lettura del TXT.
L'endpoint applicativo `/renewal/` è statico (Vite preview) e non richiede
WebSocket. In BunkerWeb l'upgrade è abilitato sulle route dedicate del proxy:
`/renewal/wsproxy/` e `/wsproxy/`. Il dominio BunkerWeb nel
profilo Renewal deve essere quello pubblico (`roita.servegame.com`):
`CLIENT_PUBLIC_HOST` deve usare `https://` e `FLUX_SERVER_ADDRESS` il solo
hostname, non l'IP LAN; `FLUX_FORCE_HTTPS=1`. Imposta anche un indirizzo email
reale per Let's Encrypt.
Il CRS 953100 può interpretare stringhe legittime degli asset del gioco come
leakage PHP; la configurazione esclude solo questa regola per il namespace
statico `/client/` (anche sotto `/renewal/`), senza disattivare il CRS né le
altre sue regole per tali asset o per il resto del sito. In questo modo nuovi
file statici non richiedono eccezioni individuali.
Gli errori 404 sono esclusi dal ban Bad Behavior, perché gli asset opzionali
possono mancare. Il WAF resta attivo. Per applicare queste modifiche:

```sh
docker compose --env-file .env.renewal up -d --force-recreate bunkerweb
```

# Comandos uteis
 - docker exec -i -t serve-ragnarok /bin/bash
 - ./entrypoint.sh 
 - ./configure && make clean && make server
 - ./configure --enable-packetver=20230404 && make clean && make server
 - wsproxy -a serve:6900,serve:6121,serve:5121
 - docker-compose -f "docker-compose.yaml" up -d --build
 - wsproxy -a serve:6900,serve:6121,serve:5121 & ./athena-start start
 - mysql -uragnarok -pragnarok;
 - USE ragnarok;
