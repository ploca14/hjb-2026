# Řešení potíží

[← Nasazení](../NASAZENI.md)

První pomoc je vždy `docker compose logs --tail 100 app`. Chybějící povinné nastavení aplikace pojmenuje jednou větou
(česky i anglicky) a zastaví se.

| Co se děje | Co s tím |
| --- | --- |
| `Chybí povinné nastavení / Missing required setting: …` | V `.env` chybí řádek, který hláška jmenuje (`DB_CONNECTION_STRING`, `ADMIN_PASSWORD` nebo `PUBLIC_URL`). Doplňte ho a spusťte `docker compose up -d`. |
| Se SQL kontejnerem hlásí aplikace `DB_CONNECTION_STRING` | V `.env` chybí `COMPOSE_PROFILES=db` nebo `DB_PASSWORD`. |
| `curl` nevypíše `Healthy` ani po pár minutách | Podívejte se do `docker compose logs --tail 100 app`. Hláška `Database not ready` znamená, že nesedí heslo do databáze: `DB_PASSWORD` se nastavuje jen při úplně prvním spuštění, později už ho měnit nejde. |
| `Database login failed or the account lacks the rights …` v logu a aplikace se hned vypne | Heslo nebo účet z `DB_CONNECTION_STRING` nejsou správně, nebo účet nemá potřebná práva: s `DB_AUTO_MIGRATE=true` potřebuje `db_owner`, s `false` stačí `db_datareader` + `db_datawriter` + `EXECUTE`. Aplikace se kvůli tomu nezkouší znovu 30×, opravte a spusťte ji znovu. |
| `The database schema is not up to date …` | `DB_AUTO_MIGRATE=false` a DBA ještě nespustil nejnovější `rtcareflow-migrations.sql`. |
| Databáze se připojuje k `localhost` a nejde | V kontejneru je `localhost` sám kontejner. Použijte jméno nebo adresu serveru. |
| Databáze hned spadne (`docker compose logs db`) | Server má málo paměti (potřeba aspoň 4 GB), nebo `DB_PASSWORD` je moc jednoduché (potřebuje velká i malá písmena a číslice). |
| `UnauthorizedAccessException` v logu, nepřijímají se CSV / nepřežijí přihlášení restart | Datový svazek není zapisovatelný pro uid 1654. Svazek vytvořil Docker sám a správně; mount vlastní složky na `/data` musí patřit uid 1654: `sudo chown -R 1654:1654 <složka>`. |
| CT simulátor dostává 401 | Používá klíč z `docker compose exec app cat /data/api-keys.json` (nebo `INTAKE_API_KEY` z `.env`), v hlavičce `X-Api-Key`? Zabudovaný ukázkový klíč v ostré verzi nefunguje. |
| Nejde se přihlásit jako admin | Heslo z `ADMIN_PASSWORD` platí jen při prvním spuštění a po prvním přihlášení se mění. Po 10 špatných pokusech je účet 5 minut zamčený. Zapomenuté heslo jiného uživatele nastaví admin v **Správa → Uživatelé**; zapomenuté heslo admina jen DBA přes SQL. |
| Aplikace odmítá heslo „aspoň 12 znaků“ | Pravidlo platí pro všechna hesla (založení uživatele, reset i změna). |
| Nechodí e-maily | Je vyplněný `SMTP_HOST`? Bez něj se e-maily neposílají a lidé dostávají jen upozornění v aplikaci. Dál zkontrolujte ostatní `SMTP_…` v `.env` a e-mail u uživatele. Stav odeslání je v **Správa → Odchozí zprávy**. |
| Nic se nepropisuje do ARIA | Zprávy ve stavu „Čeká“ s poznámkou „ARIA není nastavena“: doplňte `ARIA_…` v `.env` a spusťte `docker compose up -d`. Jinak zkontrolujte ARIA ID u lékaře. V **Správa → Odchozí zprávy** jde neodeslané poslat znovu. |
| Odchozí zprávy končí `PartialChain` | Chybí certifikát nemocniční CA, viz [Certifikační autorita](certifikacni-autorita.md). |
| Provoz LU1–LU5 je prázdný | Ještě nepřišel export z ARIA ([ARIA a CT simulátor](aria-a-ct.md)), nebo nesedí ARIA ID ozařovačů v Číselnících. |
| Přihlašovací cookie nemá příznak `Secure` | Proxy neposílá `X-Forwarded-Proto`, nebo se připojuje z adresy, které aplikace nevěří: [HTTPS](https.md). |
| Při `docker compose pull` hlásí `denied` | Obraz je veřejný, přihlášení nepotřebuje. Zkontrolujte název (`ghcr.io/ploca14/rtcareflow`), verzi v `RTCF_VERSION` a případný starý `docker login ghcr.io` (pomůže `docker logout ghcr.io`). |

Po každé změně v `.env` aplikaci znovu spusťte: `docker compose up -d`.
