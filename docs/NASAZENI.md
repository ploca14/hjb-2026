# Nasazení RT-CareFlow na server

> **Změna postupu.** Instalace je teď jeden soubor `compose.yml` (obraz se stáhne z GHCR) a jeden soubor `.env` podle `.env.example`;
> povinné jsou jen databáze, `ADMIN_PASSWORD` a `PUBLIC_URL`. Postup níže popisuje předchozí tři soubory a bude přepsán;
> příkazy `docker compose -f docker-compose.prod*.yml …` nahradí `docker compose up -d`, volby `-f docker-compose.prod.db.yml`,
> `--profile whisper` a `-f docker-compose.local-ai.yml` nahradí `COMPOSE_PROFILES=db`, `whisper`, `local-ai` v `.env`.

Návod pro IT MOÚ: jak RT-CareFlow rozběhnout na vlastním serveru. Podrobný seznam všech nastavení je v
[DEPLOYMENT.md](DEPLOYMENT.md) (anglicky); tady je postup krok za krokem.

RT-CareFlow je jeden Docker kontejner (webová aplikace, API a úlohy na pozadí) a databáze SQL Server (vaše, nebo
samostatný kontejner, viz krok 3). Nic dalšího nepotřebuje: žádnou frontu, žádný další server.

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

- Linux server **x86_64** (SQL Server v Dockeru na ARM neběží), **4 GB RAM**, 20 GB disku. S vlastním SQL Serverem (cesta A níže)
  stačí 2 GB RAM.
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

Demo má heslo napsané přímo na přihlašovací stránce, takže **do něj nepatří skuteční pacienti**. Demo potřebuje složku
`07-rt-careflow/` se zadáním z hackathonu; je v repozitáři. Až budete chtít
přejít na ostrou verzi, demo vypněte a smažte (to je jediné místo, kde `-v` patří: smaže demo databázi):

```sh
docker compose down -v
```

## Krok 3: Nastavit ostrou verzi

Ostrá verze (`docker-compose.prod.yml`) začíná s prázdnou databází, bez ukázkových dat a bez AI asistenta (ten jde zapnout, viz [AI asistent](#ai-asistent)). Vznikne v ní
jediný účet `admin`. Všechna nastavení jsou v `.env.prod`:

```sh
cp .env.prod.example .env.prod
chmod 600 .env.prod
```

Hesla a klíče vygenerujte třeba přes `openssl rand -base64 24`.

### Databáze: dvě cesty, vyberte jednu

| | A. Existující SQL Server nemocnice | B. Samostatný SQL kontejner |
| --- | --- | --- |
| Kdy | SQL Server už máte (zálohy, licence, DBA) | Chcete vše na jednom serveru |
| `.env.prod` | `DB_CONNECTION_STRING=…` (`DB_PASSWORD` nepotřebujete) | `DB_PASSWORD=…`, volitelně `MSSQL_PID` |
| Příkaz v kroku 4 | `docker compose -f docker-compose.prod.yml …` | `docker compose -f docker-compose.prod.yml -f docker-compose.prod.db.yml …` |

#### A. Existující SQL Server

Databázi, přihlášení a práva založí DBA. Dvě varianty:

**A1. Nejmenší práva (doporučeno).** DBA spustí skript s databází (`sa` nebo jiný správce), aplikace dostane jen práva
na data a schéma se nikdy samo nemění:

```sql
-- 1) databáze, přihlášení a uživatel
CREATE DATABASE RtCareFlow;
GO
CREATE LOGIN rtcareflow WITH PASSWORD = 'dlouhé-náhodné-heslo', CHECK_POLICY = ON, CHECK_EXPIRATION = OFF;
GO
USE RtCareFlow;
GO
CREATE USER rtcareflow FOR LOGIN rtcareflow WITH DEFAULT_SCHEMA = dbo;
ALTER ROLE db_datareader ADD MEMBER rtcareflow;
ALTER ROLE db_datawriter ADD MEMBER rtcareflow;
GRANT EXECUTE TO rtcareflow;
GO
```

2) Tabulky vytvoří skript, který je součástí repozitáře (idempotentní: jde pustit znovu a udělá jen to, co chybí).
Spouští se **jako správce databáze, s přepínačem `-I`** (SQL Server jinak odmítne filtrované indexy):

```sh
sqlcmd -S sql01.mou.local -U sa -d RtCareFlow -I -b -i deploy/sql/rtcareflow-migrations.sql
```

3) V `.env.prod`:

```text
DB_CONNECTION_STRING=Server=sql01.mou.local;Database=RtCareFlow;User Id=rtcareflow;Password=dlouhé-náhodné-heslo;Encrypt=True;TrustServerCertificate=True
DB_AUTO_MIGRATE=false
```

S `DB_AUTO_MIGRATE=false` aplikace schéma nemění: při startu jen ověří, že je databáze na poslední verzi, a když není,
zapíše do logu jednu jasnou větu a nenaběhne. Dál sama doplní číselníky kroků, oprávnění role Admin a účet `admin`
(to jsou obyčejné zápisy dat). **Po každé nové verzi aplikace** (`git pull`) DBA znovu pustí skript `rtcareflow-migrations.sql`
a teprve potom spustíte aplikaci.

Ověřeno: s tímto přihlášením funguje zakládání pacientů a sérií, dokončování kroků, příjem z CT simulátoru, odhlašování
a ostatní běžný provoz. Bez AI klíče aplikace nezakládá žádné další schéma. **Výjimka:** zapnete-li AI asistenta s klíčem
(kapitola o AI níže), při startu si založí schéma `ai` a pohledy `widgets`, a to potřebuje práva DDL. Pak použijte A2.
Tuto kombinaci (A1 + AI klíč) jsme nezkoušeli.

**A2. Jednoduše.** Přihlášení má `db_owner` jen na tuto jednu databázi a aplikace si schéma spravuje sama
(`DB_AUTO_MIGRATE` nechte na výchozím `true`):

```sql
CREATE DATABASE RtCareFlow;
GO
CREATE LOGIN rtcareflow WITH PASSWORD = 'dlouhé-náhodné-heslo', CHECK_POLICY = ON, CHECK_EXPIRATION = OFF;
GO
USE RtCareFlow;
GO
CREATE USER rtcareflow FOR LOGIN rtcareflow;
ALTER ROLE db_owner ADD MEMBER rtcareflow;
GO
```

**Šifrování spojení.** `Encrypt=True` nechte vždy. `TrustServerCertificate=True` spojení zašifruje, ale
neověří, že mluví opravdu s vaším serverem; na první vyzkoušení stačí. Pro ostrý provoz dejte SQL Serveru certifikát
vystavený nemocniční CA, v connection stringu napište `TrustServerCertificate=False` (výchozí) a certifikát CA vložte do složky
`certs/` podle [Interní certifikační autority](#interní-certifikační-autorita-nemocnice-aria-smtp-sql-přes-tls). Jméno serveru v
connection stringu se musí shodovat s certifikátem (jinak `HostNameInCertificate=<jméno z certifikátu>`). S nemocniční
CA jsme to ověřili proti SQL Serveru v kontejneru s certifikátem od zkušební CA (viz kapitola o CA); váš server a vaše CA
ověřte při prvním spuštění.

Server v connection stringu musí být z kontejneru dosažitelný: použijte jméno nebo adresu serveru; `localhost` by v kontejneru znamenalo samotný kontejner.

Heslo se znaky `;` nebo `=` dejte v connection stringu do apostrofů: `Password='…'`.

#### B. Samostatný SQL kontejner

V `.env.prod` vyplňte `DB_PASSWORD` (min. 8 znaků, velká i malá písmena a číslice) a nechte `DB_CONNECTION_STRING` zakomentované.
Kontejner `db` si vezme edici z `MSSQL_PID`:

- **`Express`** (výchozí): zdarma i pro ostrý provoz, databáze do 10 GB, což aplikaci s rezervou stačí.
- **`Standard`**, **`Enterprise`**, **`Web`**: pokud máte licenci, kterou smíte v kontejneru použít. Zadáním edice
  prohlašujete, že licenci máte.
- nebo **produktový klíč** (25 znaků), `MSSQL_PID=XXXXX-XXXXX-XXXXX-XXXXX-XXXXX`.

Port databáze se na hostiteli nepublikuje, je dostupná jen aplikaci.

### Ostatní řádky

| Řádek | Co vyplnit |
| --- | --- |
| `DB_CONNECTION_STRING` nebo `DB_PASSWORD` | Podle zvolené cesty (viz výše). |
| `ADMIN_PASSWORD` | Počáteční heslo účtu `admin` (aspoň **12 znaků**). Aplikace bez něj nenaběhne, dokud účet `admin` neexistuje. Při prvním přihlášení se musí změnit. |
| `PUBLIC_URL` | Adresa, na které budou lidé aplikaci otevírat, např. `https://rtcareflow.mou.cz`. |
| `INTAKE_API_KEY` | Klíč pro CT simulátor. Vygenerujte. |
| `ARIA_INGEST_API_KEY` | Klíč, kterým ARIA posílá objednávky ozařování. Vygenerujte. |
| `ARIA_BASE_URL`, `ARIA_API_KEY`, `ARIA_USER`, `ARIA_PASSWORD` | Přístup k bráně ARIA. Zatím nemáte? Napište cokoli, např. `zatim`. |
| `SMTP_HOST`, `SMTP_FROM` a další `SMTP_…` | Server pro e-maily a adresa odesílatele. Zatím nemáte? `SMTP_HOST=localhost`. |
| `APP_PORT` | Nepovinné. Port na `127.0.0.1`, výchozí 8080. |
| `IDLE_TIMEOUT_MINUTES` | Nepovinné. Po kolika minutách bez práce se uživatel odhlásí (výchozí 30). |

Chcete převzít data ze staré Access aplikace? To se musí udělat **před krokem 4**, viz
[Data ze staré Access aplikace](#data-ze-staré-access-aplikace) na konci návodu.

## Krok 4: Spustit

Aplikace v kontejneru neběží jako root (uživatel `app`, uid 1654). Složka `data/` (přijaté CSV, dávky pro ARIA) proto
musí být pro tohoto uživatele zapisovatelná. Podsložka `data/keys` drží klíče, kterými se podepisují přihlašovací
cookies; musí patřit uid 1654 a nikdo jiný ji nesmí číst. Vytvořte je předem:

```sh
mkdir -p data/keys import
sudo chown -R 1654:1654 data
sudo chmod 700 data/keys
```

Klíče jsou obyčejné soubory (na Windows je šifruje DPAPI). Jsou to klíče jen pro podpis cookies, ne pro data pacientů, takže
je to ochrana navíc. Chcete je šifrovat i na Linuxu? Dejte do `data/` soubor `keys.pfx` (PKCS#12 s privátním klíčem,
např. `openssl req -x509 -newkey rsa:2048 -nodes -keyout k.pem -out k.crt -days 3650 -subj /CN=rtcareflow && openssl pkcs12 -export -inkey k.pem -in k.crt -out data/keys.pfx`)
a do `.env.prod` `KEYS_CERT_PATH=/data/keys.pfx` a `KEYS_CERT_PASSWORD=…`.

Potom, podle zvolené cesty z kroku 3:

```sh
# A: vlastní SQL Server
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
# B: SQL kontejner
docker compose -f docker-compose.prod.yml -f docker-compose.prod.db.yml --env-file .env.prod up -d --build
```

Poprvé to trvá 5–10 minut. Hotovo je, když health check vrátí `Healthy`:

```sh
curl http://127.0.0.1:8080/health/ready
```

`/health` říká jen, že proces žije; `/health/ready` ověří i spojení s databází (200 `Healthy`, jinak 503). Totéž
hlídá healthcheck kontejneru `app` (`docker compose ps` ukáže `healthy`; kontejner nemá `curl`, volá se přes `bash`).
Logy kontejnerů se točí samy (5 souborů po 20 MB na službu).

Databáze se poprvé chvíli rozbíhá, takže první minutu může vracet chybu. Kontejnery mají
`restart: unless-stopped`, po restartu serveru naběhnou samy. Databázové migrace proběhnou při každém startu (kromě cesty A1, kde je pouští DBA). V logu při prvním startu uvidíte
upozornění `Legacy import skipped` (nevyplnili jste import z Accessu) a `No XML encryptor configured` (klíče cookies jsou
obyčejné soubory, viz výše); obojí je v pořádku.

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

1. Otevřete adresu aplikace a přihlaste se jako `admin` s heslem z `ADMIN_PASSWORD`. Aplikace vás hned pošle na stránku
   **Změna hesla**; do té doby nejde nic jiného. Zvolte si vlastní heslo (aspoň 12 znaků).
2. V menu **Správa → Uživatelé** založte skutečné lékaře a fyziky. U každého vyplňte **e-mail** (jinak mu nepřijdou
   upozornění) a u lékařů **ARIA ID**, aby se jejich úkoly propsaly do ARIA. Heslo, které zadáte, si člověk při prvním
   přihlášení změní. Totéž platí, když někomu heslo nastavíte znovu (zapomenuté heslo).
3. V **Správa → Číselníky** zkontrolujte ozařovače a jejich ARIA ID (např. `TrueBeam_LU1`).
4. Role a oprávnění jsou v **Správa → Role a oprávnění**. Smazat sérii nebo pacienta smí jen role s oprávněním `series.delete`
   (ve výchozím stavu Admin); smazané jdou vrátit v **Správa → Smazané série**.

Účty `lekar` a `fyzik` v ostré verzi nevznikají, jsou jen v demu. Kdokoli se může heslo změnit sám v menu vlevo dole
(**Změnit heslo**); ostatní jeho přihlášení se tím odhlásí. Deaktivovaný uživatel je odhlášen okamžitě, jeho další
požadavek dostane 401. Bez práce se uživatel po 30 minutách odhlásí (`IDLE_TIMEOUT_MINUTES`).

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
# cesta B (SQL kontejner): export COMPOSE_FILE=docker-compose.prod.yml:docker-compose.prod.db.yml
# lokální model: připojte :docker-compose.local-ai.yml (a :docker-compose.local-ai.gpu.yml); Whisper: export COMPOSE_PROFILES=whisper
```

| Co chcete | Příkaz |
| --- | --- |
| Zjistit, jestli běží | `docker compose ps` |
| Vidět, co aplikace hlásí | `docker compose logs --tail 100 app` |
| Nainstalovat novou verzi | `git pull` a pak `docker compose up -d --build` (na cestě A1 mezitím DBA pustí nový `deploy/sql/rtcareflow-migrations.sql`) |
| Restartovat | `docker compose restart app` |
| Zastavit | `docker compose down` |

**Pozor:** nikdy nespouštějte `docker compose down -v`, to smaže celou databázi.

### Zálohy

Všechno důležité je v databázi. Na cestě A ji zálohuje DBA vašimi běžnými nástroji. Na cestě B ji zazálohujete do složky `backup`:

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
| `Database login failed or the account lacks the rights …` v logu a aplikace se hned vypne | Heslo nebo účet v `DB_CONNECTION_STRING` nesedí, nebo účet nemá potřebná práva: s `DB_AUTO_MIGRATE=true` potřebuje `db_owner`, s `false` stačí `db_datareader` + `db_datawriter` + `EXECUTE`. Aplikace se kvůli tomu nezkouší znovu 30×, opravte a spusťte ji znovu. |
| `The database schema is not up to date …` | `DB_AUTO_MIGRATE=false` a DBA ještě nespustil nejnovější `deploy/sql/rtcareflow-migrations.sql`. |
| `ConnectionStrings:Default is not set` | Na cestě A chybí `DB_CONNECTION_STRING` v `.env.prod`; na cestě B jste zapomněli `-f docker-compose.prod.db.yml`. |
| `The initial password of the admin account is not set` | Vyplňte `ADMIN_PASSWORD` (aspoň 12 znaků). Potřeba jen dokud účet `admin` neexistuje. |
| `UnauthorizedAccessException` v logu, nepřijímají se CSV / nepřežijí přihlášení restart | Složka `data/` není pro uid 1654 zapisovatelná: `sudo chown 1654:1654 data`. |
| CT simulátor dostává 401 | V `.env.prod` je `INTAKE_API_KEY`? V ostré verzi zabudovaný ukázkový klíč nefunguje; v logu je jednou hláška `The CT intake API is disabled`. |
| Databáze hned spadne (`docker compose logs db`) | Server má málo paměti (potřeba aspoň 4 GB), nebo `DB_PASSWORD` je moc jednoduché (potřebuje velká i malá písmena a číslice). |
| Nejde se přihlásit jako admin | Heslo z `ADMIN_PASSWORD` platí jen při prvním spuštění a po prvním přihlášení se mění. Po 10 špatných pokusech je účet 5 minut zamčený. Zapomenuté heslo jiného uživatele nastaví admin v **Správa → Uživatelé**; zapomenuté heslo admina jen DBA přes SQL. |
| Aplikace odmítá heslo „aspoň 12 znaků“ | Pravidlo platí pro všechna hesla (založení uživatele, reset i změna). |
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

Import zakládá pomocné tabulky ve schématu `legacy` (DDL), proto se při **tomto jediném spuštění** musí aplikace připojit
jako `db_owner`. Na cestě A1 buď přihlášení po dobu importu přidejte do `db_owner` a potom ho odeberte, nebo import
pusťte s přihlášením A2 a pak přepněte na A1. Při dalších startech se import přeskočí a práva navíc nejsou potřeba.
Lidé z Accessu vzniknou jako osoby bez přihlášení; žádný demo účet se na ně neváže.

Výsledek uvidíte v aplikaci ve **Správa → Datové chyby** (část Migrace z Accessu). Potom složku `import/` smažte, jsou v ní údaje
pacientů.

### Interní certifikační autorita nemocnice (ARIA, SMTP, SQL přes TLS)

Brána ARIA (`https://<aria>:55051`), SMTP relay se STARTTLS a SQL Server s `Encrypt=True` často používají certifikát
od interní CA nemocnice, kterou kontejner nezná. Bez ní skončí volání chybou `The remote certificate is invalid`.

1. Ve složce aplikace vytvořte `certs/` a vložte do ní certifikát(y) CA ve formátu PEM, přípona `.crt` nebo `.pem`
   (kořenová i případná mezilehlá CA): `mkdir -p certs && cp mou-root-ca.crt certs/`.
2. Znovu spusťte aplikaci příkazem z kroku 4 (po změně souborů stačí `docker compose … up -d app`; kontejner se
   přitom vytvoří znovu). Složka se do kontejneru připojuje jen pro čtení jako `/certs`.

Aplikace důvěřuje certifikátům v `certs/` navíc ke standardním veřejným kořenovým CA, nic se neinstaluje a nic
nevyžaduje root. Prázdná nebo chybějící složka nic nemění.

**Co nastavit u jednotlivých spojení**

- **ARIA:** `ARIA_BASE_URL=https://<jméno serveru>:<port>`. Jméno musí být v certifikátu brány (položka SAN), adresa IP
  nebo jiné jméno neprojde.
- **SMTP:** `SMTP_SSL=true` zapne **STARTTLS** (spojení začne nešifrované a po příkazu `STARTTLS` přejde na TLS). Aplikace
  používá `System.Net.Mail.SmtpClient`, který nezná implicitní TLS (SMTPS, obvykle port 465): s ním spojení nenavážete.
  Použijte relay, který nabízí STARTTLS (typicky port 587 nebo 25), a v `SMTP_PORT` jeho port. Jméno v `SMTP_HOST` musí
  odpovídat certifikátu relaye.
- **SQL Server:** v `DB_CONNECTION_STRING` nechte `Encrypt=True` a smažte `TrustServerCertificate=True` (výchozí je
  `False`). Jméno serveru v connection stringu musí odpovídat certifikátu SQL Serveru, jinak
  `HostNameInCertificate=<jméno z certifikátu>`.

**Jak poznáte, že chybí CA nebo že je špatně**

- Odchozí zprávy (ARIA, e-mail) zůstanou v **Správa → Odchozí zprávy** ve stavu „Chyba – opakuje se" (po několika pokusech „Neodesláno") a text chyby
  končí na `The remote certificate is invalid because of errors in the certificate chain: PartialChain`. Po přidání CA je
  odešle tlačítko „Odeslat znovu" (nebo další automatický pokus).
- SQL Server: aplikace při startu opakuje `Database not ready … error occurred during the pre-login handshake`.
  Zpráva neříká, že jde o certifikát. Zkuste stejné spojení s `TrustServerCertificate=True`: pokud projde, chybí CA
  nebo nesedí jméno serveru.

**Jak jsme to ověřili.** Na jedné kopii `main` (30. 11. 2026): produkční compose s `docker-compose.prod.db.yml`, kontejner pod
uid 1654, jednorázová CA v `certs/`, ARIA (nginx s TLS před simulátorem), Mailpit se STARTTLS (bez něj nepřijme nic) a SQL
Server s certifikátem z té CA (`mssql-conf`, `network.tlscert` a `network.tlskey`), aplikace se k SQL připojila přes
`Encrypt=True;TrustServerCertificate=False`. Skutečné předání kroku lékaři: zpráva `UpdateDoctorAssignedToPatientRequest`
v konzoli simulátoru ARIA, e-mail v Mailpitu. Bez CA v `certs/` skončily obě zprávy chybou `PartialChain`, po přidání CA a
opakování byly `Sent`. Postup si můžete zopakovat: `tools/ca-test/` (`gen-certs.sh`, `docker-compose.ca-test.yml`). Neověřeno:
SMTP přes implicitní TLS (aplikace ho nepodporuje), klientský certifikát (mTLS), ARIA a SMTP relay samotné MOÚ.

### Dokumentace API

Ostrá verze nemá veřejný `/api/docs` ani `/openapi/v1.json` (vrací 404). Potřebujete-li je, přidejte do `.env.prod`
`DOCS_ENABLED=true`: pak jsou dostupné jen přihlášenému uživateli. Stav `/fhir/r4/metadata` se nemění (FHIR ho
očekává bez přihlášení).

### Přihlašování doménovým účtem

**Zatím jen místní účty** (vytváří je admin v aplikaci). Přihlášení přes Active Directory zatím není hotové: když zapnete
`Auth__Ldap__Enabled=true`, aplikace se vypne se zprávou „LDAP login is not implemented yet“, aby nikdo nemyslel, že AD
funguje. Doděláme ho, jakmile MOÚ poskytne zkušební účet AD.

### AI asistent

V ostré verzi AI asistent není a v aplikaci ho neuvidíte. Zapnout ho jde dvěma způsoby (pak znovu krok 4):

- **Google Gemini:** do `.env.prod` přidejte `AI_API_KEY=<klíč ke Gemini>`. Data z obrazovky pak odcházejí do Googlu.
- **Lokální model**, data neopustí nemocnici: viz [Lokální model](#lokální-model) níže.

Bez klíče a bez lokálního modelu je AI vypnuté úplně: server nemá žádné AI adresy (404), v databázi nevznikne schéma
`ai`/`widgets` a v aplikaci není žádný asistent. Přepínače se zapékají při sestavení webu, takže po změně `AI_API_KEY`
spusťte `up -d --build`. Zapomenutý starý `AI_API_KEY` v `.env.prod` nechává asistenta zapnutý. Podrobnosti a skript pro
úklid schémat: [DEPLOYMENT.md](DEPLOYMENT.md#ai-assistant-featuresai).

#### Lokální model

K hotové ostré verzi stačí přidat soubor `docker-compose.local-ai.yml`. Spustí [Ollama](https://ollama.com/) s modelem
a proxy [LiteLLM](https://docs.litellm.ai/), která aplikaci převede Gemini API na lokální model. `AI_API_KEY` ani
`AI_BASE_URL` nastavovat nemusíte, asistent se v aplikaci objeví sám. Soubory za `-f` se vždy skládají podle zvolené
cesty z kroku 3:

```sh
# A: vlastní SQL Server
docker compose -f docker-compose.prod.yml -f docker-compose.local-ai.yml --env-file .env.prod up -d --build
# B: SQL kontejner
docker compose -f docker-compose.prod.yml -f docker-compose.prod.db.yml -f docker-compose.local-ai.yml --env-file .env.prod up -d --build
```

S NVIDIA grafikou přidejte na konec ještě `-f docker-compose.local-ai.gpu.yml` (na serveru musí být ovladač NVIDIA a
[NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/)). Bez grafiky se
spustí taky, ale pomalu, viz níže. Všechny tyto kombinace jsme ověřili jen přes `docker compose … config -q`; model jsme na
serveru nespouštěli.

Poprvé se stáhne model (výchozí má 19 GB, potřebuje to internet), průběh uvidíte přes
`docker compose -f docker-compose.prod.yml -f docker-compose.local-ai.yml logs -f llm-pull` (na cestě B přidejte `-f docker-compose.prod.db.yml`; s `COMPOSE_FILE` z kapitoly Každodenní provoz stačí `docker compose logs -f llm-pull`). Model zůstane v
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
   `TRANSCRIBE_URL=http://whisper:8000` a ke svému příkazu z kroku 4 přidejte `--profile whisper`, např. na cestě A
   `docker compose -f docker-compose.prod.yml --env-file .env.prod --profile whisper up -d --build`, na cestě B navíc
   `-f docker-compose.prod.db.yml`. S lokálním modelem se `--profile whisper` přidá ke stejnému příkazu.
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

## Známá omezení

Co při předání nemáme hotové nebo ověřené. Počítejte s tím při plánování ostrého provozu.

- **Přihlášení doménovým účtem (AD/LDAP) není** implementováno, jen místní účty (viz výše).
- **Lokální AI model je slabý a potřebuje grafiku.** Bez GPU je asistent nepoužitelný; i s ní je horší než Gemini a údaje
  je nutné ověřovat (viz Lokální model).
- **IIS jsme nezkoušeli.** Vyzkoušený je Docker na Linuxu (a na macOS pro vývoj). Zmínka o IIS v kroku 7 vychází jen z čtení kódu.
- **Nemocniční CA** je ověřená na zkušební CA a simulovaných službách: ARIA přes HTTPS, SMTP se STARTTLS a SQL Server s
  `Encrypt=True;TrustServerCertificate=False`, všechno z aplikace pod uid 1654 (viz kapitola o CA). S CA, ARIA, SMTP relayem a
  SQL Serverem MOÚ to vyzkoušeno není. SMTP přes implicitní TLS (port 465) aplikace nepodporuje, jen STARTTLS.
- **Audit čtení a doba uchování dat** (kdo si kdy prohlédl pacienta, jak dlouho se drží smazané záznamy a historie) je
  rozhodnutí pro pověřence pro ochranu osobních údajů. Aplikace zapisuje změny do neměnného logu, čtení nezaznamenává a
  nic sama nemaže (smazané série zůstávají a jdou vrátit).
- **Cesta A1 s AI klíčem** (nejmenší práva + Gemini) nebyla zkoušena, viz výše.
- **Testy e2e ve složce `tests/e2e`** jsou pro vývojáře, ne pro nasazení; specifikace v `ux/` potřebují demo se zadaným datem
  (`APP_TODAY=2026-09-11`), viz [AGENTS.md](../AGENTS.md). S ním prošlo všech 26 testů.
- Aplikace běží jako **jedna instance** (úlohy na pozadí jsou ve stejném procesu); vysoká dostupnost není řešena.
