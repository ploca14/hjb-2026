# Jak spustit RT-CareFlow na serveru

Tento návod vás provede instalací RT-CareFlow na server MOÚ. Stačí kopírovat příkazy do terminálu serveru jeden po
druhém. Celé to zabere asi hodinu, většinu času se jen čeká.

RT-CareFlow běží v Dockeru: jedna aplikace a jedna databáze (SQL Server). Docker si všechno stáhne a sestaví sám.

> **Když si nebudete vědět rady**, zeptejte se ChatGPT. Zkopírujte do něj celý tento návod, napište, ve kterém kroku
> jste, a vložte chybovou hlášku z terminálu. Třeba takhle:
>
> ```text
> Instaluji aplikaci podle tohoto návodu na Linux server. Jsem v kroku 4 a příkaz skončil touto chybou:
> <sem vložte chybu>
> Co mám udělat? Odpovídej česky a po krocích, nejsem zkušený linuxový administrátor.
>
> Návod:
> <sem vložte celý tento návod>
> ```
>
> **Nikdy do ChatGPT nevkládejte** obsah souboru `.env.prod` (jsou v něm hesla) ani nic s údaji pacientů. Hlášky
> z `docker compose logs` vkládat můžete, aplikace do nich jména ani rodná čísla nepíše.

## Co budete potřebovat

- **Server s Linuxem** (např. Ubuntu 24.04) na běžném procesoru Intel/AMD (ne ARM), aspoň **4 GB paměti** a 20 GB
  volného místa.
- Na serveru **Docker** a **git**. Jestli tam jsou, zjistíte příkazy `docker compose version` (má vypsat verzi 2 nebo
  vyšší) a `git --version`. Když chybí, instalace Dockeru je popsaná na
  https://docs.docker.com/engine/install/ubuntu/ (nebo se zeptejte ChatGPT „jak nainstalovat Docker na Ubuntu“).
- Server musí při instalaci smět na internet (stahuje se software).
- Pro ostrý provoz ještě od kolegů z IT: **adresu pro aplikaci** s certifikátem HTTPS (např.
  `rtcareflow.mou.cz`), **SMTP server** pro odesílání e-mailů a **přístup k bráně ARIA**. Nemáte je hned? Nevadí,
  aplikace poběží i bez nich a doplníte je později.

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

Ostrá verze začíná s prázdnou databází, bez ukázkových dat a bez AI asistenta. Nastavení se píše do souboru
`.env.prod`. Vytvořte ho ze vzoru a otevřete v editoru:

```sh
cp .env.prod.example .env.prod
chmod 600 .env.prod
nano .env.prod
```

(V editoru `nano` se ukládá klávesami **Ctrl+O** a **Enter**, zavírá **Ctrl+X**.)

Vyplňte hodnoty za rovnítkem. Pro hesla a klíče si nechte vygenerovat náhodný řetězec příkazem
`openssl rand -base64 24` (spusťte ho pro každé heslo znovu a výsledek zkopírujte).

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

```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Poprvé to trvá 5–10 minut. Hotovo je, když tenhle příkaz vypíše `Healthy`:

```sh
curl http://127.0.0.1:8080/health
```

Když vypíše chybu, počkejte minutu a zkuste to znovu (databáze se poprvé chvíli rozbíhá). Když to nepomůže,
podívejte se do části [Když něco nejde](#když-něco-nejde).

Aplikace se po restartu serveru spustí sama.

## Krok 5: Zpřístupnit aplikaci lidem (HTTPS)

Aplikace je zatím schválně vidět jen ze samotného serveru. Ven ji vystaví **reverse proxy** s HTTPS certifikátem;
to obvykle nastavuje správce sítě. Řekněte mu, že aplikace běží na `http://127.0.0.1:8080` a že potřebuje povolit
nahrávání souborů do 60 MB. Pokud používá nginx, může použít tohle:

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

## Každodenní provoz

Aby se příkazy nemusely psát dlouze, spusťte nejdřív ve složce `rtcareflow` tento řádek (platí do odhlášení
z terminálu):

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

Nechte si to spouštět každý den (ChatGPT vám poradí „jak spouštět skript každý den přes cron“) a zálohy kopírujte
mimo server. Zálohujte i složku `data/`.

## Když něco nejde

| Co se děje | Co s tím |
| --- | --- |
| `required variable … is missing a value` | V `.env.prod` chybí vyplnit řádek, který hláška jmenuje. |
| `curl` nevypíše `Healthy` ani po pár minutách | Podívejte se do `docker compose logs --tail 100 app`. Hláška `Database not ready` znamená, že nesedí heslo do databáze: `DB_PASSWORD` se nastavuje jen při úplně prvním spuštění, později už ho měnit nejde. |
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

V ostré verzi AI asistent není a v aplikaci ho vůbec neuvidíte, protože by posílal data z obrazovky do Googlu
(Gemini). Kdyby ho nemocnice přesto chtěla, stačí do `.env.prod` přidat `AI_API_KEY=<klíč ke Gemini>` a spustit
krok 4 znovu.
