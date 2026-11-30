# Databáze

[← Nasazení](../NASAZENI.md)

RT-CareFlow potřebuje SQL Server. Vyberte jednu ze dvou cest.

| | A. Existující SQL Server nemocnice | B. Samostatný SQL kontejner |
| --- | --- | --- |
| Kdy | SQL Server už máte (zálohy, licence, DBA) | Chcete vše na jednom serveru |
| `.env` | `DB_CONNECTION_STRING=…` | `COMPOSE_PROFILES=db` a `DB_PASSWORD=…`, volitelně `MSSQL_PID` |
| Příkazy | `docker compose pull && docker compose up -d` | stejné |

## A. Existující SQL Server

Databázi, přihlášení a práva založí DBA. Dvě varianty:

### A1. Nejmenší práva (doporučeno)

DBA spustí skript s databází (`sa` nebo jiný správce), aplikace dostane jen práva na data a schéma se nikdy samo nemění:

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

Tabulky vytvoří skript `deploy/sql/rtcareflow-migrations.sql` z repozitáře
([ke stažení](https://raw.githubusercontent.com/ploca14/hjb-2026/main/deploy/sql/rtcareflow-migrations.sql)).
Je idempotentní: jde pustit znovu a udělá jen to, co chybí. Spouští se **jako správce databáze, s přepínačem `-I`**
(SQL Server jinak odmítne filtrované indexy):

```sh
sqlcmd -S sql01.mou.local -U sa -d RtCareFlow -I -b -i rtcareflow-migrations.sql
```

V `.env` potom:

```text
DB_CONNECTION_STRING=Server=sql01.mou.local;Database=RtCareFlow;User Id=rtcareflow;Password=dlouhé-náhodné-heslo;Encrypt=True;TrustServerCertificate=True
DB_AUTO_MIGRATE=false
```

S `DB_AUTO_MIGRATE=false` aplikace schéma nemění: při startu jen ověří, že je databáze na poslední verzi, a když není,
zapíše do logu jednu jasnou větu a nenaběhne. Dál sama doplní číselníky kroků, oprávnění role Admin a účet `admin`
(to jsou obyčejné zápisy dat). **Po každé nové verzi aplikace** DBA znovu pustí skript `rtcareflow-migrations.sql`
ve stejné verzi a teprve potom spustíte aplikaci. Skript pro konkrétní verzi stáhnete ze značky této verze, např.
`https://raw.githubusercontent.com/ploca14/hjb-2026/v1.0.1/deploy/sql/rtcareflow-migrations.sql`.

Ověřeno: s tímto přihlášením funguje zakládání pacientů a sérií, dokončování kroků, příjem z CT simulátoru, odhlašování
a ostatní běžný provoz. Bez AI klíče aplikace nezakládá žádné další schéma. **Výjimka:** zapnete-li AI asistenta s klíčem,
při startu si založí schéma `ai` a pohledy `widgets`, a to potřebuje práva DDL. Pak použijte A2. Tuto kombinaci
(A1 + AI klíč) jsme nezkoušeli.

### A2. Jednoduše

Přihlášení má `db_owner` jen na tuto jednu databázi a aplikace si schéma spravuje sama (`DB_AUTO_MIGRATE` nechte na
výchozím `true`):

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

### Šifrování spojení

`Encrypt=True` nechte vždy. `TrustServerCertificate=True` spojení zašifruje, ale neověří, že mluví opravdu s vaším
serverem; na první vyzkoušení stačí. Pro ostrý provoz dejte SQL Serveru certifikát vystavený nemocniční CA,
v connection stringu napište `TrustServerCertificate=False` (výchozí) a certifikát CA vložte do složky `certs/` podle
[Certifikační autority](certifikacni-autorita.md). Jméno serveru v connection stringu se musí shodovat s certifikátem
(jinak `HostNameInCertificate=<jméno z certifikátu>`).

Server v connection stringu musí být z kontejneru dosažitelný: použijte jméno nebo adresu serveru; `localhost` by
v kontejneru znamenalo samotný kontejner. Heslo se znaky `;` nebo `=` dejte do apostrofů: `Password='…'`.

## B. Samostatný SQL kontejner

V `.env` nastavte `COMPOSE_PROFILES=db` a `DB_PASSWORD` (aspoň 8 znaků, velká i malá písmena a číslice) a smažte řádek
`DB_CONNECTION_STRING`. Kontejner `db` si vezme edici z `MSSQL_PID`:

- **`Express`** (výchozí): zdarma i pro ostrý provoz, databáze do 10 GB, což aplikaci s rezervou stačí.
- **`Standard`**, **`Enterprise`**, **`Web`**: pokud máte licenci, kterou smíte v kontejneru použít. Zadáním edice
  prohlašujete, že licenci máte.
- nebo **produktový klíč** (25 znaků), `MSSQL_PID=XXXXX-XXXXX-XXXXX-XXXXX-XXXXX`.

Port databáze se na hostiteli nepublikuje, je dostupná jen aplikaci. SQL Server v kontejneru běží jen na x86_64.
`DB_PASSWORD` se nastavuje jen při úplně prvním spuštění; pozdější změna v `.env` heslo v databázi nezmění.
