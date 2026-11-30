# Nasazení RT-CareFlow na server

Návod pro IT MOÚ: jak RT-CareFlow rozběhnout na vlastním serveru. Podrobný seznam všech nastavení je v
[DEPLOYMENT.md](DEPLOYMENT.md) (anglicky); tady je postup krok za krokem.

RT-CareFlow je jeden Docker kontejner (webová aplikace, API a úlohy na pozadí) a databáze SQL Server. Nic dalšího
nepotřebuje: žádnou frontu, žádný další server.

> **Když si nebudete vědět rady**, zeptejte se ChatGPT. Zkopírujte do něj celý tento návod, napište, ve kterém kroku
> jste, a vložte chybovou hlášku z terminálu. Třeba takhle:
>
> ```text
> Instaluji aplikaci podle tohoto návodu na Linux server. Jsem v kroku 4 a příkaz skončil touto chybou:
> <sem vložte chybu>
> Co mám udělat?
>
> Návod:
> <sem vložte celý tento návod>
> ```

## Co budete potřebovat

- Linux server **x86_64** (SQL Server v Dockeru na ARM neběží), **4 GB RAM**, 20 GB disku.
- Docker s Compose v2 a git; při sestavení přístup na internet (npm, NuGet, `mcr.microsoft.com`).
- Pro ostrý provoz: doménu s HTTPS certifikátem, SMTP relay a přístup k bráně ARIA. Nemáte je hned? Aplikace
  poběží i bez nich, doplníte je později.

## Krok 1: Stáhnout aplikaci

```sh
git clone https://github.com/ploca14/hjb-2026.git rtcareflow
cd rtcareflow
```

Všechny další příkazy spouštějte ve složce `rtcareflow`.

## Krok 2: Vyzkoušet s ukázkovými daty (nepovinné)

Chcete si aplikaci nejdřív jen proklikat? Spusťte demo verzi s vymyšlenými pacienty ze zadání hackathonu:

```sh
docker compose up -d --build
```

Poprvé to trvá 5–10 minut. Pak v prohlížeči otevřete `http://ADRESA-SERVERU:8080` a přihlaste se jako `lekar`,
`fyzik` nebo `admin`, heslo `Demo123!`.

Demo má heslo napsané přímo na přihlašovací stránce, takže **do něj nepatří skuteční pacienti**. Až budete chtít
přejít na ostrou verzi, demo vypněte a smažte:

```sh
docker compose down -v
```

## Krok 3: Nastavit ostrou verzi

Ostrá verze (`docker-compose.prod.yml`) začíná s prázdnou databází, bez ukázkových dat a bez AI asistenta.
Všechna nastavení jsou v `.env.prod`:

```sh
cp .env.prod.example .env.prod
chmod 600 .env.prod
```

Hesla a klíče vygenerujte třeba přes `openssl rand -base64 24`.

| Řádek | Co vyplnit |
| --- | --- |
| `DB_PASSWORD` | Heslo do databáze. Vygenerujte. |
| `ADMIN_PASSWORD` | Heslo, kterým se poprvé přihlásíte jako `admin`. Vymyslete si ho (aspoň 6 znaků). |
| `PUBLIC_URL` | Adresa, na které budou lidé aplikaci otevírat, např. `https://rtcareflow.mou.cz`. |
| `INTAKE_API_KEY` | Klíč pro CT simulátor. Vygenerujte. |
| `ARIA_INGEST_API_KEY` | Klíč, kterým ARIA posílá objednávky ozařování. Vygenerujte. |
| `ARIA_BASE_URL`, `ARIA_API_KEY`, `ARIA_USER`, `ARIA_PASSWORD` | Přístup k bráně ARIA. Zatím nemáte? Napište cokoli, např. `zatim`. |
| `SMTP_HOST`, `SMTP_FROM` a další `SMTP_…` | Server pro e-maily a adresa odesílatele. Zatím nemáte? `SMTP_HOST=localhost`. |

Chcete převzít data ze staré Access aplikace? To se musí udělat **před krokem 4**, viz
[Data ze staré Access aplikace](#data-ze-staré-access-aplikace) na konci návodu.

## Krok 4: Spustit

Aplikace v kontejneru neběží jako root (uživatel `app`, uid 1654). Složka `data/` (přijaté CSV, klíče přihlášení,
dávky pro ARIA) proto musí být pro tohoto uživatele zapisovatelná; vytvořte ji předem:

```sh
mkdir -p data import
sudo chown 1654:1654 data
```

Potom:

```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Poprvé to trvá 5–10 minut. Hotovo je, když health check vrátí `Healthy`:

```sh
curl http://127.0.0.1:8080/health/ready
```

`/health` říká jen, že proces žije; `/health/ready` ověří i spojení s databází (200 `Healthy`, jinak 503). Totéž
hlídá healthcheck kontejneru `app` (`docker compose ps` ukáže `healthy`; kontejner nemá `curl`, volá se přes `bash`).
Logy kontejnerů se točí samy (5 souborů po 20 MB na službu).

Databáze se poprvé chvíli rozbíhá, takže první minutu může vracet chybu. Kontejnery mají
`restart: unless-stopped`, po restartu serveru naběhnou samy. Databázové migrace proběhnou při každém startu.

## Krok 5: HTTPS

Aplikace poslouchá jen na `127.0.0.1:8080` a HTTPS neřeší; postavte před ni reverse proxy (nahrávání souborů až
60 MB). Příklad pro nginx:

```nginx
server {
    listen 443 ssl;
    server_name rtcareflow.mou.cz;
    ssl_certificate     /etc/ssl/rtcareflow.crt;
    ssl_certificate_key /etc/ssl/rtcareflow.key;
    client_max_body_size 60m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Krok 6: První přihlášení a uživatelé

1. Otevřete adresu aplikace a přihlaste se jako `admin` s heslem z `ADMIN_PASSWORD`.
2. V menu **Správa → Uživatelé** si u účtu admin nastavte nové heslo.
3. Tamtéž založte skutečné lékaře a fyziky. U každého vyplňte **e-mail** (jinak mu nepřijdou upozornění) a u lékařů
   **ARIA ID**, aby se jejich úkoly propsaly do ARIA.
4. Účty `lekar` a `fyzik` (vznikly automaticky) přepněte na **neaktivní**.
5. V **Správa → Číselníky** zkontrolujte ozařovače a jejich ARIA ID (např. `TrueBeam_LU1`).

## Krok 7: Napojit CT simulátor a ARIA

Tohle může počkat, aplikace se dá používat i bez toho. Pošlete kolegům, kteří spravují CT simulátor a ARIA, tyto
informace (klíče jsou ty, které jste vyplnili v `.env.prod`):

- **CT simulátor** posílá nové pacienty na `https://ADRESA/api/v1/ct-simulations` s hlavičkou
  `X-Api-Key: <INTAKE_API_KEY>`. Nebo ukládá CSV soubory do složky `data/intake/` v adresáři aplikace. Nic se
  nezaloží samo: záznam čeká v aplikaci v **Import**, dokud ho někdo nepotvrdí.
- **ARIA** posílá každou noc export objednávek (`PatientActivity.csv`) na
  `https://ADRESA/api/v1/dashboard/patient-activities/csv` s hlavičkou `X-Api-Key: <ARIA_INGEST_API_KEY>`. Soubor
  jde také ručně nahrát v aplikaci v **Import → ARIA**.
- **RT-CareFlow posílá do ARIA**, kdo dělá konturaci (přes bránu ARIA z kroku 3), a přiřazení fyziků ukládá jako
  CSV soubory do složky `data/aria-out/`, odkud si je má ARIA brát.

Technické podrobnosti pro ně jsou v [DEPLOYMENT.md](DEPLOYMENT.md) (anglicky).

Proxy musí posílat `X-Forwarded-Proto` a `X-Forwarded-For` (jako výše): podle nich aplikace pozná HTTPS a označí
přihlašovací cookie jako `Secure`. Důvěřuje jim jen od proxy na stejném stroji a z docker sítě (172.16.0.0/12).
Připojuje-li se proxy z jiné adresy, zapište ji do `.env.prod` jako `PROXY_IP=<adresa>` (nebo
`ForwardedHeaders__KnownNetworks__0=10.1.0.0/16` pro celou síť). Na IIS (in-process, bez Dockeru) žádné nastavení
netřeba: aplikace tam dostává skutečné schéma od IIS.

Aplikace posílá `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` a `Referrer-Policy`. Hlavičku
`Content-Security-Policy` neposílá: nebyla ověřena proti všem obrazovkám a AI asistentu; chcete-li ji, přidejte ji na proxy a
vyzkoušejte aplikaci.

## Každodenní provoz

Příkazy níže počítají s tím, že máte nastavené:

```sh
export COMPOSE_FILE=docker-compose.prod.yml COMPOSE_ENV_FILES=.env.prod
```

| Co chcete | Příkaz |
| --- | --- |
| Zjistit, jestli běží | `docker compose ps` |
| Vidět, co aplikace hlásí | `docker compose logs --tail 100 app` |
| Nainstalovat novou verzi | `git pull` a pak `docker compose up -d --build` |
| Restartovat | `docker compose restart app` |
| Zastavit | `docker compose down` |

**Pozor:** nikdy nespouštějte `docker compose down -v`, to smaže celou databázi.

### Zálohy

Všechno důležité je v databázi. Tímhle ji zazálohujete do složky `backup`:

```sh
mkdir -p backup
docker compose exec db mkdir -p /var/opt/mssql/backup
docker compose exec db sh -c '/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -Q "BACKUP DATABASE RtCareFlow TO DISK=N'"'"'/var/opt/mssql/backup/rtcareflow.bak'"'"' WITH INIT"'
docker compose cp db:/var/opt/mssql/backup/rtcareflow.bak ./backup/rtcareflow-$(date +%F).bak
```

Pouštějte to denně z cronu a zálohy kopírujte mimo server. Zálohujte i složku `data/` (přijaté CSV dávky,
klíče přihlašovacích cookies).

## Když něco nejde

| Co se děje | Co s tím |
| --- | --- |
| `required variable … is missing a value` | V `.env.prod` chybí vyplnit řádek, který hláška jmenuje. |
| `curl` nevypíše `Healthy` ani po pár minutách | Podívejte se do `docker compose logs --tail 100 app`. Hláška `Database not ready` znamená, že nesedí heslo do databáze: `DB_PASSWORD` se nastavuje jen při úplně prvním spuštění, později už ho měnit nejde. |
| `Database login failed or the account lacks the rights …` v logu a aplikace se hned vypne | Heslo nebo účet v `DB_CONNECTION_STRING` nesedí, nebo účet nemá právo měnit schéma (potřebuje `db_owner` na databázi). Aplikace se kvůli tomu nezkouší znovu 30×, opravte a spusťte ji znovu. |
| `UnauthorizedAccessException` v logu, nepřijímají se CSV / nepřežijí přihlášení restart | Složka `data/` není pro uid 1654 zapisovatelná: `sudo chown 1654:1654 data`. |
| CT simulátor dostává 401 | V `.env.prod` je `INTAKE_API_KEY`? V ostré verzi zabudovaný ukázkový klíč nefunguje; v logu je jednou hláška `The CT intake API is disabled`. |
| Databáze hned spadne (`docker compose logs db`) | Server má málo paměti (potřeba aspoň 4 GB), nebo `DB_PASSWORD` je moc jednoduché (potřebuje velká i malá písmena a číslice). |
| Nejde se přihlásit jako admin | Heslo z `ADMIN_PASSWORD` platí jen při prvním spuštění. Po 10 špatných pokusech je účet 5 minut zamčený. |
| Nechodí e-maily | Zkontrolujte `SMTP_…` v `.env.prod` a e-mail u uživatele. Stav odeslání je v aplikaci ve **Správa → Odchozí zprávy**. |
| Nic se nepropisuje do ARIA | Zkontrolujte `ARIA_…` v `.env.prod` a ARIA ID u lékaře. V **Správa → Odchozí zprávy** jde neodeslané poslat znovu. |
| Provoz LU1–LU5 je prázdný | Ještě nepřišel export z ARIA (krok 7), nebo nesedí ARIA ID ozařovačů v Číselnících. |

Po každé změně v `.env.prod` aplikaci znovu spusťte příkazem z kroku 4.

## Pro pokročilé

### Data ze staré Access aplikace

Při **úplně prvním** spuštění umí aplikace převzít pacienty, série, kurzy a číselníky z Accessu. Potřebuje k tomu
SQL skripty ve stejném tvaru jako složka `07-rt-careflow/2. migrace do mssql` ze zadání (`Návrh databáze.txt`,
`Naplneni ciselniku.txt`, `Naplneni pacientu.txt`, `Naplneni sérií.txt`, `Naplneni kurzu.txt`).

1. Skripty z ostré Access databáze nahrajte do složky `import/` v adresáři aplikace.
2. Do `.env.prod` přidejte řádek `LEGACY_SCRIPTS_PATH=/import`.
3. Pokračujte krokem 4.

Výsledek uvidíte v aplikaci ve **Správa → Migrace z Accessu**. Potom složku `import/` smažte, jsou v ní údaje
pacientů.

### Databáze na nemocničním SQL Serveru

Místo databáze v Dockeru můžete použít existující SQL Server (i s jeho zálohami):

1. Na SQL Serveru založte prázdnou databázi `RtCareFlow` a uživatele s právem `db_owner`.
2. Do `.env.prod` přidejte
   `DB_CONNECTION_STRING=Server=<server>;Database=RtCareFlow;User Id=<uživatel>;Password=<heslo>;TrustServerCertificate=True`.
3. Místo kroku 4 spusťte jen aplikaci:
   `docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --no-deps app`.

Databáze v Dockeru používá bezplatnou edici SQL Server Express, která aplikaci s rezervou stačí.

### Přihlašování doménovým účtem

Přihlašování přes Active Directory je připravené, ale vypnuté. Nastavení je v
[DEPLOYMENT.md](DEPLOYMENT.md#login--ldap-lane-b-off-by-default).

### AI asistent

V ostré verzi AI asistent není a v aplikaci ho vůbec neuvidíte. Zapnout ho jde dvěma způsoby (pak znovu krok 4):

- **Google Gemini:** do `.env.prod` přidejte `AI_API_KEY=<klíč ke Gemini>`. Data z obrazovky pak odcházejí do Googlu.

Bez klíče a bez lokálního modelu je AI vypnuté úplně: server nemá žádné AI adresy (404), v databázi nevznikne schéma `ai`/`widgets` a v aplikaci žádný asistent. Přepínače se zapékají při sestavení webu, takže po změně `AI_API_KEY` v `.env.prod` spusťte `up -d --build`. Zapomenutý starý `AI_API_KEY` asistenta nechává zapnutý. Podrobnosti a skript pro úklid schémat: [DEPLOYMENT.md](DEPLOYMENT.md#ai-assistant-featuresai).
- **Lokální model**, data neopustí nemocnici: viz [Lokální model](#lokální-model) níže.

#### Lokální model

K hotové ostré verzi stačí přidat soubor `docker-compose.local-ai.yml`. Spustí [Ollama](https://ollama.com/) s modelem
a proxy [LiteLLM](https://docs.litellm.ai/), která aplikaci převede Gemini API na lokální model. `AI_API_KEY` ani
`AI_BASE_URL` nastavovat nemusíte, asistent se v aplikaci objeví sám.

```sh
docker compose -f docker-compose.prod.yml -f docker-compose.local-ai.yml --env-file .env.prod up -d --build
```

S NVIDIA grafikou přidejte `-f docker-compose.local-ai.gpu.yml` (na serveru musí být ovladač NVIDIA a
[NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/)). Bez grafiky se
spustí taky, ale pomalu, viz níže.

Poprvé se stáhne model (výchozí má 19 GB, potřebuje to internet), průběh uvidíte přes
`docker compose -f docker-compose.prod.yml -f docker-compose.local-ai.yml logs -f llm-pull`. Model zůstane v
Docker volume `ollama-models`, příště už se nestahuje. Aplikace běží hned, asistent začne odpovídat, až je model
stažený. Po stažení už nic na internet nechodí.

**Hardware.** Výchozí model je `qwen3:30b-a3b-instruct-2507-q4_K_M` (Qwen3 30B, jen 3 miliardy parametrů aktivních
najednou, z otevřených modelů patří k lepším ve volání nástrojů a česky umí). Potřebuje asi 20 GB paměti grafiky
(nebo RAM) plus pár GB na kontext. Jedna žádost asistenta má kolem 15 000 tokenů (popis nástrojů a obsah stránky), takže **bez
grafiky je asistent v praxi nepoužitelný**: procesor je zpracovává rychlostí jednotek tokenů za sekundu, odpověď by
trvala minuty.

| Velikost | `LLM_MODEL` | Paměť | Poznámka |
| --- | --- | --- | --- |
| Menší | `qwen3:4b-instruct-2507-q4_K_M` | asi 4 GB | Jen na vyzkoušení. Volání nástrojů nezvládá spolehlivě, odpovídá zmateně. |
| Výchozí | `qwen3:30b-a3b-instruct-2507-q4_K_M` | asi 20 GB | Jedna grafika 24 GB (RTX 3090/4090, L4) nebo víc RAM. |
| Větší | `gpt-oss:120b` | asi 65 GB | Jedna grafika 80 GB (A100/H100). Tuto variantu jsme nezkoušeli. |

**Změna modelu.** Do `.env.prod` přidejte např. `LLM_MODEL=gpt-oss:20b` a spusťte stejný příkaz znovu. Model musí
umět volání nástrojů (tool calling), jinak asistent na stránce nic neudělá. Stejný model slouží pro asistenta,
rychlé úlohy i tvorbu widgetů. Další volitelné proměnné (`LLM_CONTEXT`, `LLM_TIMEOUT_SECONDS`, `LLM_OLLAMA_URL`)
jsou v [DEPLOYMENT.md](DEPLOYMENT.md#ai-assistant-featuresai).

**Buďte realisté: lokální model je slabší než Gemini.** Vyzkoušeno na ukázkové databázi (Mac s Apple GPU, ne s NVIDIA): výchozí model zvládl
tvorbu widgetu na nástěnce a jednoduchou akci v aplikaci (otevření stránky). Na dotaz „Kdo začíná ozařování do tří
dnů?“ ale odpověděl špatně: opsal číslo z jiné dlaždice místo toho, aby sérii vyhledal nástrojem. Je pomalejší, občas
si vymýšlí a česky píše hůř (menší modely občas sklouznou do slovenštiny). Údaje, podle kterých se rozhodujete,
si vždy ověřte v aplikaci. Pro ostrý provoz asistenta to zatím berte jako pokus.

**Diktování** je součást asistenta. Bez dalšího nastavení přepisuje řeč rozpoznávání vestavěné v prohlížeči (Chrome,
Edge, Safari), které posílá zvuk výrobci prohlížeče (Google, Microsoft, Apple), ve Firefoxu se zvuk posílá přes
aplikaci do Gemini. Nemocnice, kde zvuk nesmí ven, může zapnout **lokální diktování**: přepis dělá Whisper na vašem
serveru a prohlížeč ani aplikace neposílají zvuk nikam jinam.

1. Spusťte přepisovací server. Nejjednodušší je kontejner `whisper` z `docker-compose.prod.yml` (CPU, model
   `large-v3-turbo`, při prvním startu se stáhne asi 1,6 GB do volume `whisper-cache`). V `.env.prod` nastavte
   `TRANSCRIBE_URL=http://whisper:8000` a přidejte profil: `docker compose -f docker-compose.prod.yml --env-file .env.prod --profile whisper up -d --build`.
2. Máte už vlastní server? Stačí jakýkoli s OpenAI API pro přepis (`POST /v1/audio/transcriptions`: speaches,
   whisper.cpp server, LocalAI, vLLM). Do `.env.prod` dejte jeho adresu bez `/v1` jako `TRANSCRIBE_URL` a název
   modelu jako `TRANSCRIBE_MODEL`.
3. `TRANSCRIBE_URL` se zapéká do webu při sestavení, takže po jeho změně vždy znovu `up -d --build`. Když je
   nastavená, diktování používá **jen** tenhle server: žádné rozpoznávání v prohlížeči, žádný Gemini, a když server
   neodpovídá, diktování ohlásí chybu místo odeslání zvuku jinam.

Rychlost: na CPU trvá přepis několik sekund, během mluvení se text průběžně aktualizuje po 2–3 s, po skončení se
přepíše celá nahrávka. Je-li to pomalé, nastavte menší `TRANSCRIBE_MODEL=Systran/faster-whisper-small` (rychlejší,
méně přesný), nebo server s GPU. Port Whisperu se ven nepublikuje, volá ho jen aplikace.

Co dál odchází ven: stejně jako dřív úklid přepsaného textu (běží přes model asistenta, tedy lokální, pokud jste
nastavili `AI_BASE_URL`). Do logů se zvuk ani přepis nezapisují.
