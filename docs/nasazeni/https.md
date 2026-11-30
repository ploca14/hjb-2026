# HTTPS (reverse proxy)

[← Nasazení](../NASAZENI.md)

Aplikace poslouchá jen na `127.0.0.1:8080` (`APP_PORT`) a HTTPS neřeší. Postavte před ni reverse proxy s certifikátem
(nahrávání souborů až 60 MB). Příklad pro nginx:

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

`PUBLIC_URL` v `.env` je adresa, na které lidé aplikaci otevírají (použije se v odkazech v e-mailech).

Proxy musí posílat `X-Forwarded-Proto` a `X-Forwarded-For`: podle nich aplikace pozná HTTPS a označí přihlašovací cookie
jako `Secure`. Důvěřuje jim jen od proxy na stejném stroji a z docker sítě (172.16.0.0/12). Připojuje-li se proxy
z jiné adresy, zapište ji do `.env` jako `PROXY_IP=<adresa>` (nebo `ForwardedHeaders__KnownNetworks__0=10.1.0.0/16` pro
celou síť). Bez správné adresy proxy dostane přihlašovací cookie bez příznaku `Secure`.

Aplikace posílá `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` a `Referrer-Policy`. Hlavičku
`Content-Security-Policy` neposílá: nebyla ověřena proti všem obrazovkám a AI asistentu; chcete-li ji, přidejte ji na
proxy a vyzkoušejte aplikaci.

## Dokumentace API

Ostrá verze nemá veřejný `/api/docs` ani `/openapi/v1.json` (vrací 404). Potřebujete-li je, přidejte do `.env`
`DOCS_ENABLED=true`: pak jsou dostupné jen přihlášenému uživateli. Stav `/fhir/r4/metadata` se nemění (FHIR ho očekává
bez přihlášení).

## Přihlašování doménovým účtem

**Zatím jen místní účty** (vytváří je admin v aplikaci). Přihlášení přes Active Directory zatím není hotové: když zapnete
`Auth__Ldap__Enabled=true`, aplikace se vypne se zprávou „LDAP login is not implemented yet“, aby nikdo nemyslel, že AD
funguje.
