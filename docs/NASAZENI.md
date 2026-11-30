# Nasazení RT-CareFlow na server

Návod pro IT MOÚ: jak RT-CareFlow rozběhnout na vlastním serveru. Podrobný seznam všech nastavení je v
[DEPLOYMENT.md](DEPLOYMENT.md) (anglicky); tady je nejkratší cesta a odkazy na podrobnosti.

RT-CareFlow je jeden Docker kontejner (webová aplikace, API a úlohy na pozadí) a databáze SQL Server (vaše, nebo
samostatný kontejner). Nic dalšího nepotřebuje: žádnou frontu, žádný další server. Hotový obraz se stahuje z GitHub
Container Registry, nic se nesestavuje a nepotřebujete git.

> **Když si nebudete vědět rady**, zeptejte se ChatGPT. Zkopírujte do něj celý tento návod, napište, ve kterém kroku
> jste, a vložte chybovou hlášku z terminálu. Třeba takhle:
>
> ```text
> Instaluji aplikaci podle tohoto návodu na Linux server. Jsem v kroku 3 a příkaz skončil touto chybou:
> <sem vložte chybu>
> Co mám udělat?
>
> Návod:
> <sem vložte celý tento návod>
> ```

## Rychlý start

Potřebujete Linux server (x86_64 nebo arm64) s Dockerem a Compose v2, 2 GB RAM (se SQL kontejnerem 4 GB) a přístup na
`ghcr.io`. SQL kontejner běží jen na x86_64.

```sh
# 1. Stáhněte dva soubory
mkdir rtcareflow && cd rtcareflow
curl -fLO https://raw.githubusercontent.com/ploca14/hjb-2026/main/compose.yml
curl -fL https://raw.githubusercontent.com/ploca14/hjb-2026/main/.env.example -o .env
# 2. Vyplňte v .env tři řádky nahoře: databáze, ADMIN_PASSWORD (aspoň 12 znaků), PUBLIC_URL
nano .env
# 3. Spusťte
docker compose pull && docker compose up -d
curl http://127.0.0.1:8080/health/ready    # vypíše Healthy, poprvé do minuty
```

Tři povinné řádky v `.env`:

```text
DB_CONNECTION_STRING=Server=sql01.mou.local;Database=RtCareFlow;User Id=rtcareflow;Password=...;Encrypt=True;TrustServerCertificate=True
ADMIN_PASSWORD=...
PUBLIC_URL=https://rtcareflow.mou.cz
```

Nemáte vlastní SQL Server? Řádek `DB_CONNECTION_STRING` smažte a přidejte `COMPOSE_PROFILES=db` a `DB_PASSWORD=...`
(SQL Server v kontejneru). Něco chybí nebo je špatně? Aplikace napíše do logu jednu větu s názvem chybějícího řádku
(`docker compose logs app`). Všechno ostatní (ARIA, e-maily, AI asistent) je nepovinné a doplníte ho později.

Aplikace poslouchá jen na `127.0.0.1:8080`; před ni patří váš HTTPS proxy server, viz [HTTPS](nasazeni/https.md).

## První přihlášení

1. Otevřete adresu aplikace a přihlaste se jako `admin` s heslem z `ADMIN_PASSWORD`. Aplikace vás hned pošle na stránku
   **Změna hesla**; do té doby nejde nic jiného. Zvolte si vlastní heslo (aspoň 12 znaků).
2. V menu **Správa → Uživatelé** založte skutečné lékaře a fyziky. U každého vyplňte **e-mail** (jinak mu nepřijdou
   upozornění) a u lékařů **ARIA ID**, aby se jejich úkoly propsaly do ARIA. Heslo, které zadáte, si člověk při prvním
   přihlášení změní. Totéž platí, když někomu heslo nastavíte znovu (zapomenuté heslo).
3. V **Správa → Číselníky** zkontrolujte ozařovače a jejich ARIA ID (např. `TrueBeam_LU1`).
4. Role a oprávnění jsou v **Správa → Role a oprávnění**. Smazat sérii nebo pacienta smí jen role s oprávněním `series.delete`
   (ve výchozím stavu Admin); smazané jdou vrátit v **Správa → Smazané série**.
5. Klíče pro CT simulátor a ARIA si aplikace při prvním startu vytvořila sama, jejich předání kolegům je v
   [ARIA a CT simulátor](nasazeni/aria-a-ct.md).

Účty `lekar` a `fyzik` v ostré verzi nevznikají, jsou jen v demu. Kdokoli si může heslo změnit sám v menu vlevo dole
(**Změnit heslo**); ostatní jeho přihlášení se tím odhlásí. Deaktivovaný uživatel je odhlášen okamžitě. Bez práce se
uživatel po 30 minutách odhlásí (`IDLE_TIMEOUT_MINUTES`).

## Podrobnosti

- [Pilotní provoz vedle Accessu a přechod na RT-CareFlow](nasazeni/pilotni-provoz.md)

| Téma | Stránka |
| --- | --- |
| Vlastní SQL Server, nejmenší práva, skript pro DBA, SQL kontejner a jeho edice | [Databáze](nasazeni/databaze.md) |
| Reverse proxy s HTTPS (nginx), důvěryhodná adresa proxy | [HTTPS](nasazeni/https.md) |
| CT simulátor, export z ARIA, brána ARIA, e-maily, vlastní klíče | [ARIA a CT simulátor](nasazeni/aria-a-ct.md) |
| Interní certifikační autorita nemocnice (ARIA, SMTP, SQL přes TLS) | [Certifikační autorita](nasazeni/certifikacni-autorita.md) |
| Převzetí dat ze staré Access aplikace | [Import z Accessu](nasazeni/import-z-accessu.md) |
| AI asistent, lokální model, lokální diktování | [AI a diktování](nasazeni/ai.md) |
| Každodenní provoz, nové verze, zálohy | [Zálohy a aktualizace](nasazeni/zalohy-a-aktualizace.md) |
| Když něco nejde | [Řešení potíží](nasazeni/reseni-potizi.md) |
| Co není hotové nebo ověřené | [Známá omezení](nasazeni/omezeni.md) |

Chcete si aplikaci nejdřív jen proklikat s vymyšlenými pacienty? V repozitáři je demo verze
(`docker compose -f docker-compose.yml up --build`, viz [README](../README.md)); skuteční pacienti do ní nepatří.
