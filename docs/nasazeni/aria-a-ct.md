# ARIA a CT simulátor

[← Nasazení](../NASAZENI.md)

Tohle může počkat, aplikace se dá používat i bez toho.

## Klíče pro CT simulátor a ARIA

Nenastavíte-li v `.env` `INTAKE_API_KEY` (CT simulátor) a `ARIA_INGEST_API_KEY` (export z ARIA), aplikace při prvním
startu vytvoří náhodné klíče, uloží je do souboru `/data/api-keys.json` v datovém svazku (čte je jen uživatel aplikace) a
jednou je vypíše do logu:

```sh
docker compose logs app | grep "API key"
docker compose exec app cat /data/api-keys.json     # kdykoli později
```

Klíče přežijí restart i novou verzi. Chcete vlastní? Vyplňte je v `.env`; klíč z `.env` má vždy přednost a vygenerovaný se
pak nepoužije. Aplikace nemá žádné zabudované ukázkové klíče: bez klíče odpovídají tyto adresy 401.

Pošlete kolegům, kteří spravují CT simulátor a ARIA, tyto informace:

- **CT simulátor** posílá nové pacienty na `https://ADRESA/api/v1/ct-simulations` s hlavičkou `X-Api-Key: <klíč pro CT>`.
  Nebo ukládá CSV soubory do složky `intake` v datovém svazku (`/data/intake`). Nic se nezaloží samo: záznam zůstane
  na stránce **Import**, dokud ho někdo nepotvrdí.
- **ARIA** posílá každou noc export objednávek (`PatientActivity.csv`) na
  `https://ADRESA/api/v1/dashboard/patient-activities/csv` s hlavičkou `X-Api-Key: <klíč pro ARIA>`. Soubor jde také
  ručně nahrát v aplikaci v **Import → ARIA**.
- **RT-CareFlow posílá do ARIA**, kdo dělá konturaci (přes bránu ARIA, viz níže), a přiřazení fyziků ukládá jako CSV
  soubory do `/data/aria-out`, odkud si je má ARIA brát.

Technické podrobnosti pro ně jsou v [DEPLOYMENT.md](../DEPLOYMENT.md) (anglicky).

## Brána ARIA (RT-CareFlow → ARIA)

V `.env`:

```text
ARIA_BASE_URL=https://aria-gateway.mou.local:55051
ARIA_API_KEY=...
ARIA_USER=...
ARIA_PASSWORD=...
```

Chybí-li kterýkoli z těchto čtyř řádků, ARIA se považuje za nenastavenou. Aplikace se kvůli tomu nezastaví a nic
nehlásí jako chybu: zprávy pro ARIA zůstávají v **Správa → Odchozí zprávy** ve stavu „Čeká“ s poznámkou „ARIA není
nastavena …“, bez pokusů o odeslání. Po doplnění řádků a restartu (`docker compose up -d`) se odešlou. Dávkové soubory pro
fyziky (`/data/aria-out`) ARIA nastavení nepotřebují a fungují vždy.

## E-maily

```text
SMTP_HOST=smtp.mou.local
SMTP_PORT=25
SMTP_FROM=rtcareflow@mou.cz
```

Další řádky: `SMTP_SSL`, `SMTP_USER`, `SMTP_PASSWORD`. Bez `SMTP_HOST` se e-maily neposílají a nefrontují; lidé dostávají
upozornění jen v aplikaci (zvonek). Stav odeslání je v **Správa → Odchozí zprávy**.

Po změně `.env` aplikaci znovu spusťte: `docker compose up -d`.
