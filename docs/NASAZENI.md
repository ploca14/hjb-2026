# Nasazení RT-CareFlow na server

Návod pro IT MOÚ: jak RT-CareFlow rozběhnout na vlastním serveru. Podrobný seznam všech nastavení je v
[DEPLOYMENT.md](DEPLOYMENT.md) (anglicky); tady je postup krok za krokem.

RT-CareFlow je jeden Docker kontejner (webová aplikace, API a úlohy na pozadí) a databáze SQL Server. Nic dalšího
nepotřebuje: žádnou frontu, žádný další server.

## Co potřebujete

- Linuxový server **x86_64** (SQL Server v Dockeru na ARM neběží), aspoň 2 jádra, **4 GB RAM** a 20 GB disku.
- **Docker** s **Compose v2** (`docker compose version` vypíše verzi 2.x).
- **git**, a při sestavení přístup na internet (stahují se balíčky npm, NuGet a obrazy z `mcr.microsoft.com`).
- Pro ostrý provoz navíc: reverse proxy s HTTPS (nginx, IIS, Traefik…), SMTP relay a přístupové údaje k bráně ARIA.

```sh
git clone https://github.com/ploca14/hjb-2026.git rtcareflow
cd rtcareflow
```

Jsou dvě varianty. **A** je demo s anonymizovanými daty ze zadání hackathonu, na vyzkoušení. **B** je čistá instalace
pro skutečný provoz.

## A. Vyzkoušení s demo daty (5 minut)

```sh
docker compose up -d --build
```

První sestavení trvá 5–10 minut. Pak otevřete http://SERVER:8080 a přihlaste se jako `lekar`, `fyzik` nebo `admin`,
heslo `Demo123!`. Běží i simulovaná ARIA (http://SERVER:8090, ukazuje, co aplikace do ARIA posílá) a Mailpit
(http://SERVER:8025, zachytává odeslané e-maily, nic nejde ven).

Demo má heslo napsané přímo na přihlašovací stránce a databáze má výchozí heslo, takže **nepatří do sítě
s ostrými daty**. Vypnutí: `docker compose down` (data zůstanou), `docker compose down -v` (smaže i databázi).

## B. Ostrý provoz

Používá `docker-compose.prod.yml`. Rozdíly proti demu:

- prázdná databáze: žádná demo data, žádné vymyšlené pacienty, „dnes“ je skutečné datum,
- bez simulované ARIA a bez Mailpitu: aplikace mluví s vaší ARIA a vaším SMTP,
- **bez AI asistenta**, protože by posílal data do externí služby (Google Gemini). Pole asistenta dole na stránce
  zůstává vidět, ale neodpoví. Pozor: diktování do polí používá rozpoznávání řeči prohlížeče, které v Chromu
  posílá zvuk na servery Googlu. Pokud to nechcete, nediktujte, nebo diktování zakažte politikou prohlížeče,
- přihlašovací stránka bez demo účtů a hesla,
- všechna hesla a klíče se berou z `.env.prod`; když některé chybí, compose odmítne start a řekne které,
- aplikace poslouchá jen na `127.0.0.1:8080`, ven ji vystaví až reverse proxy s HTTPS.

### 1. Konfigurace

```sh
cp .env.prod.example .env.prod
chmod 600 .env.prod
```

Vyplňte `.env.prod`. Náhodné klíče vygenerujete přes `openssl rand -base64 24`.

| Proměnná | Co do ní patří |
| --- | --- |
| `DB_PASSWORD` | Heslo `sa` do SQL Serveru (min. 8 znaků, velká + malá písmena + číslice nebo symbol) |
| `ADMIN_PASSWORD` | Počáteční heslo účtu `admin` (min. 6 znaků); po prvním přihlášení ho změňte |
| `PUBLIC_URL` | Adresa, na které budou lidé aplikaci otevírat, např. `https://rtcareflow.mou.cz` (odkazy v e-mailech) |
| `INTAKE_API_KEY` | Klíč, kterým se CT simulátor prokazuje při posílání pacientů |
| `ARIA_INGEST_API_KEY` | Klíč, kterým ARIA posílá export objednávek pro přehled Provoz LU1–LU5 |
| `ARIA_BASE_URL`, `ARIA_API_KEY`, `ARIA_USER`, `ARIA_PASSWORD` | Brána ARIA Access (`https://<host>:55051`) a uživatel Shared Frameworku s právy Import/Export |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SSL`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Nemocniční SMTP relay a adresa odesílatele |

Nemáte zatím přístup do ARIA? Vyplňte do `ARIA_*` cokoli. Aplikace poběží normálně, jen zprávy do ARIA skončí ve
stavu „Chyba“ (vidět v administraci pod Odchozí zprávy) a po nastavení správných údajů je jde poslat znovu.

### 2. Data z Accessu (volitelné, jen před prvním spuštěním)

Při prvním startu umí aplikace převzít série, kurzy, pacienty a číselníky z původní Access aplikace. Čte je ze
skriptů T-SQL ve stejném formátu jako složka `07-rt-careflow/2. migrace do mssql` ze zadání (`Návrh databáze.txt`,
`Naplneni ciselniku.txt`, `Naplneni pacientu.txt`, `Naplneni sérií.txt`, `Naplneni kurzu.txt`).

1. Vygenerujte tyto skripty z ostré Access databáze a dejte je do složky `import/` vedle `docker-compose.prod.yml`.
2. Do `.env.prod` přidejte `LEGACY_SCRIPTS_PATH=/import`.

Import proběhne jednou, při prvním startu s prázdnou databází. Výsledek a nalezené nesrovnalosti (duplicitní RČ,
chybějící data…) uvidí admin v aplikaci ve **Správa → Migrace z Accessu**. Po úspěšném importu složku `import/` smažte, obsahuje
osobní údaje.

### 3. Spuštění

```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f app   # čekejte na "Database ready"
curl http://127.0.0.1:8080/health                                              # → Healthy
```

Databázové migrace proběhnou samy při každém startu. Kontejnery mají `restart: unless-stopped`, takže naběhnou
i po restartu serveru.

Aby se příkazy nemusely psát pořád dlouze:

```sh
export COMPOSE_FILE=docker-compose.prod.yml COMPOSE_ENV_FILES=.env.prod
docker compose ps
```

### 4. Reverse proxy s HTTPS

Aplikace sama HTTPS neřeší. Příklad pro nginx:

```nginx
server {
    listen 443 ssl;
    server_name rtcareflow.mou.cz;
    ssl_certificate     /etc/ssl/rtcareflow.crt;
    ssl_certificate_key /etc/ssl/rtcareflow.key;
    client_max_body_size 60m;   # ruční nahrání exportu z ARIA má limit 50 MB

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### 5. První přihlášení a uživatelé

1. Přihlaste se jako `admin` s heslem z `ADMIN_PASSWORD`.
2. **Správa → Uživatelé:** u účtu admin nastavte nové heslo. Založte skutečné lékaře, fyziky a správce. U každého
   vyplňte **e-mail** (jinak mu nepřijdou upozornění) a u lékařů **ARIA ID (DoctorId)**, jinak se přiřazení
   konturace do ARIA nepropíše.
3. Vestavěné účty `lekar` a `fyzik` (mají stejné počáteční heslo jako admin) přepněte na neaktivní.
4. **Správa → Číselníky:** zkontrolujte ozařovače a jejich ARIA ID (`MachineId` z ARIA, např. `TrueBeam_LU1`),
   podle nich se páruje Provoz LU1–LU5.
5. **Správa → Role a oprávnění:** případně upravte, co která role smí.

Přihlášení přes doménu (AD/LDAP) je připravené, ale vypnuté; nastavení je v
[DEPLOYMENT.md](DEPLOYMENT.md#login--ldap-lane-b-off-by-default). Proměnné `Auth__Ldap__…` se přidají do sekce
`environment` služby `app` v `docker-compose.prod.yml`.

### 6. Napojení okolních systémů

**CT simulátor → RT-CareFlow.** Buď REST API:

```sh
curl -X POST https://rtcareflow.mou.cz/api/v1/ct-simulations \
  -H "X-Api-Key: $INTAKE_API_KEY" -H 'Content-Type: application/json' \
  -d '{"patientId":"8611156316","lastName":"Novák","firstName":"Jan","courseId":"C2.1","ctSimDate":"2026-12-03"}'
# → 202 {"intakeId":1,"status":"Pending","proposal":"NewPatientAndSeries",...}
```

nebo CSV soubory do složky `data/intake/` na serveru (hlavička `PatientId;LastName;FirstName;CourseId;CtSimDate`,
datum `dd.MM.yyyy`, UTF-8). Nic se nezaloží samo: záznam čeká v **Import → CT simulace**, dokud ho někdo nepotvrdí.

**ARIA → RT-CareFlow (Provoz LU1–LU5).** Noční export objednávek (`PatientActivity.csv`):

```sh
curl -X POST https://rtcareflow.mou.cz/api/v1/dashboard/patient-activities/csv \
  -H "X-Api-Key: $ARIA_INGEST_API_KEY" -H 'Content-Type: text/csv' \
  --data-binary @PatientActivity.csv
```

Jde ho i ručně nahrát v **Import → ARIA**, nebo ho noční úloha může přepisovat přímo v
`data/aria-activity/PatientActivity.csv`.

**RT-CareFlow → ARIA.** Přiřazení lékaře ke konturaci jde přes bránu ARIA (`ARIA_BASE_URL`). Přiřazení fyziků se
zapisují jako CSV dávky do `data/aria-out/` pro souborový import ARIA; nastavte, ať si je ARIA odtud bere a po
zpracování maže.

### Vlastní SQL Server místo kontejneru

Pokud chcete databázi na nemocničním SQL Serveru (se zálohami, které už máte):

1. Na serveru založte prázdnou databázi `RtCareFlow` a login s právem `db_owner` na ni.
2. Do `.env.prod` přidejte
   `DB_CONNECTION_STRING=Server=sql01.mou.local;Database=RtCareFlow;User Id=rtcareflow;Password=…;TrustServerCertificate=True`
   (`DB_PASSWORD` vyplňte čímkoli, compose ho vyžaduje).
3. Spouštějte jen aplikaci: `docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --no-deps app`.

Databázový kontejner používá edici **Express** (zdarma i pro produkci, limit 10 GB na databázi, to RT-CareFlow
s rezervou stačí). Máte-li licenci, nastavte `MSSQL_PID=Standard`.

## Provoz

| Co | Jak |
| --- | --- |
| Stav | `docker compose ps`, `curl http://127.0.0.1:8080/health` |
| Logy | `docker compose logs -f app` (obsahují jen ID, nikdy jména ani rodná čísla) |
| Aktualizace | `git pull && docker compose up -d --build` (migrace databáze proběhnou samy) |
| Restart | `docker compose restart app` |
| Zastavení | `docker compose down` (data zůstanou; **nikdy** `down -v`, to smaže databázi) |

(Příkazy počítají s `export COMPOSE_FILE=… COMPOSE_ENV_FILES=…` z kroku 3.)

### Zálohy

Zálohovat je potřeba **databázi** (všechno důležité je v ní: pacienti, série, historie změn) a složku `data/`
(přijaté CSV dávky, klíče přihlašovacích cookies).

```sh
docker compose exec db mkdir -p /var/opt/mssql/backup
docker compose exec db /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$DB_PASSWORD" \
  -Q "BACKUP DATABASE RtCareFlow TO DISK='/var/opt/mssql/backup/rtcareflow.bak' WITH INIT, COMPRESSION"
docker compose cp db:/var/opt/mssql/backup/rtcareflow.bak ./backup/rtcareflow-$(date +%F).bak
```

Spouštějte denně z cronu a zálohy kopírujte mimo server. Obnova: zastavit aplikaci (`docker compose stop app`),
`RESTORE DATABASE RtCareFlow FROM DISK='…' WITH REPLACE`, spustit aplikaci.

## Když něco nejde

| Příznak | Příčina a řešení |
| --- | --- |
| `required variable … is missing a value` | V `.env.prod` chybí uvedená proměnná. |
| Aplikace se pořád restartuje, v logu `Database not ready` | SQL Server ještě startuje (první start trvá až minutu), nebo nesedí `DB_PASSWORD` / `DB_CONNECTION_STRING`. Heslo `sa` se nastavuje jen při úplně prvním startu databáze; když ho pak v `.env.prod` změníte, nebude sedět. |
| SQL Server spadne hned po startu | Málo paměti (potřebuje aspoň 2 GB), nebo heslo nesplňuje pravidla složitosti. `docker compose logs db`. |
| Nejde se přihlásit adminem | Heslo z `ADMIN_PASSWORD` platí jen při prvním vytvoření účtu. Po 10 chybných pokusech je účet 5 minut zamčený. |
| Nechodí e-maily | `SMTP_*` v `.env.prod`, a e-mail u uživatele ve Správě → Uživatelé. Stav odeslání je v Odchozích zprávách. |
| Do ARIA se nic nepropíše | Údaje `ARIA_*`, ARIA ID lékaře u uživatele. Neodeslané zprávy jsou v Odchozích zprávách a jdou poslat znovu. |
| Provoz LU1–LU5 je prázdný | Ještě nepřišel žádný export z ARIA (krok 6), nebo nesedí ARIA ID ozařovačů v Číselnících. |
