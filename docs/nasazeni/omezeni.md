# Známá omezení

[← Nasazení](../NASAZENI.md)

Co při předání nemáme hotové nebo ověřené. Počítejte s tím při plánování ostrého provozu.

- **Přihlášení doménovým účtem (AD/LDAP) není** implementováno, jen místní účty (viz [HTTPS](https.md)).
- **Lokální AI model je slabý a potřebuje grafiku.** Bez GPU je asistent nepoužitelný; i s ní je horší než Gemini a údaje
  je nutné ověřovat (viz [AI a diktování](ai.md)).
- **IIS jsme nezkoušeli.** Vyzkoušený je Docker na Linuxu (a na macOS pro vývoj).
- **Nemocniční CA** je ověřená na zkušební CA a simulovaných službách: ARIA přes HTTPS, SMTP se STARTTLS a SQL Server s
  `Encrypt=True;TrustServerCertificate=False`, všechno z aplikace pod uid 1654 (viz [Certifikační autorita](certifikacni-autorita.md)).
  S CA, ARIA, SMTP relayem a SQL Serverem MOÚ to vyzkoušeno není. SMTP přes implicitní TLS (port 465) aplikace
  nepodporuje, jen STARTTLS.
- **Audit čtení a doba uchování dat** (kdo si kdy prohlédl pacienta, jak dlouho se drží smazané záznamy a historie) je
  rozhodnutí pro pověřence pro ochranu osobních údajů. Aplikace zapisuje změny do neměnného logu, čtení nezaznamenává a
  nic sama nemaže (smazané série zůstávají a jdou vrátit).
- **Cesta A1 s AI klíčem** (nejmenší práva + Gemini) nebyla zkoušena, viz [Databáze](databaze.md).
- **Klíče pro CT a ARIA** se zobrazují jen v logu při prvním startu a v souboru `/data/api-keys.json`; v aplikaci
  zobrazené nejsou.
- **Profily `local-ai` a `whisper`** jsme ověřili jen přes `docker compose config`; modely jsme na serveru nespouštěli.
- **Testy e2e ve složce `tests/e2e`** jsou pro vývojáře, ne pro nasazení; specifikace v `ux/` potřebují demo se zadaným datem
  (`APP_TODAY=2026-09-11`), viz [AGENTS.md](../../AGENTS.md).
- Aplikace běží jako **jedna instance** (úlohy na pozadí jsou ve stejném procesu); vysoká dostupnost není řešena.
