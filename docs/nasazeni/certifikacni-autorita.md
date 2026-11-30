# Interní certifikační autorita nemocnice

[← Nasazení](../NASAZENI.md)

Brána ARIA (`https://<aria>:55051`), SMTP relay se STARTTLS a SQL Server s `Encrypt=True` často používají certifikát
od interní CA nemocnice, kterou kontejner nezná. Bez ní skončí volání chybou `The remote certificate is invalid`.

1. Vedle `compose.yml` vytvořte složku `certs/` a vložte do ní certifikát(y) CA ve formátu PEM, přípona `.crt` nebo
   `.pem` (kořenová i případná mezilehlá CA): `mkdir -p certs && cp mou-root-ca.crt certs/`.
2. Znovu spusťte aplikaci: `docker compose up -d` (kontejner se přitom vytvoří znovu). Složka se do kontejneru připojuje
   jen pro čtení jako `/certs`.

Aplikace důvěřuje certifikátům v `certs/` navíc ke standardním veřejným kořenovým CA, nic se neinstaluje a nic
nevyžaduje root. Prázdná nebo chybějící složka nic nemění.

## Co nastavit u jednotlivých spojení

- **ARIA:** `ARIA_BASE_URL=https://<jméno serveru>:<port>`. Jméno musí být v certifikátu brány (položka SAN), adresa IP
  nebo jiné jméno neprojde.
- **SMTP:** `SMTP_SSL=true` zapne **STARTTLS** (spojení začne nešifrované a po příkazu `STARTTLS` přejde na TLS). Aplikace
  používá `System.Net.Mail.SmtpClient`, který nezná implicitní TLS (SMTPS, obvykle port 465): s ním spojení nenavážete.
  Použijte relay, který nabízí STARTTLS (typicky port 587 nebo 25), a v `SMTP_PORT` jeho port. Jméno v `SMTP_HOST` musí
  odpovídat certifikátu relaye.
- **SQL Server:** v `DB_CONNECTION_STRING` nechte `Encrypt=True` a smažte `TrustServerCertificate=True` (výchozí je
  `False`). Jméno serveru v connection stringu musí odpovídat certifikátu SQL Serveru, jinak
  `HostNameInCertificate=<jméno z certifikátu>`.

## Jak poznáte, že chybí CA nebo že je špatně

- Odchozí zprávy (ARIA, e-mail) zůstanou v **Správa → Odchozí zprávy** ve stavu „Chyba – opakuje se“ (po několika pokusech
  „Neodesláno“) a text chyby končí na `The remote certificate is invalid because of errors in the certificate chain:
  PartialChain`. Po přidání CA je odešle tlačítko „Odeslat znovu“ (nebo další automatický pokus).
- SQL Server: aplikace při startu opakuje `Database not ready … error occurred during the pre-login handshake`. Zpráva
  neříká, že jde o certifikát. Zkuste stejné spojení s `TrustServerCertificate=True`: pokud projde, chybí CA nebo
  nesedí jméno serveru.

## Jak jsme to ověřili

Na jedné kopii `main` (30. 11. 2026): produkční compose se SQL kontejnerem, kontejner pod uid 1654, jednorázová CA
v `certs/`, ARIA (nginx s TLS před simulátorem), Mailpit se STARTTLS (bez něj nepřijme nic) a SQL Server s certifikátem
z té CA (`mssql-conf`, `network.tlscert` a `network.tlskey`); aplikace se k SQL připojila přes
`Encrypt=True;TrustServerCertificate=False`. Skutečné předání kroku lékaři: zpráva `UpdateDoctorAssignedToPatientRequest`
v konzoli simulátoru ARIA, e-mail v Mailpitu. Bez CA v `certs/` skončily obě zprávy chybou `PartialChain`, po přidání CA a
opakování byly `Sent`. Postup si můžete zopakovat: `tools/ca-test/` v repozitáři (`gen-certs.sh`,
`docker-compose.ca-test.yml`). Neověřeno: SMTP přes implicitní TLS (aplikace ho nepodporuje), klientský certifikát (mTLS),
ARIA a SMTP relay samotné MOÚ.
