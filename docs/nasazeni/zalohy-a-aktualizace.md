# Zálohy a aktualizace

[← Nasazení](../NASAZENI.md)

Všechny příkazy se spouštějí ve složce s `compose.yml`.

| Co chcete | Příkaz |
| --- | --- |
| Zjistit, jestli běží | `docker compose ps` |
| Vidět, co aplikace hlásí | `docker compose logs --tail 100 app` |
| Použít novou verzi | změňte `RTCF_VERSION` v `.env` (nebo nechte výchozí z nového `compose.yml`), pak `docker compose pull && docker compose up -d` |
| Restartovat | `docker compose restart app` |
| Po změně `.env` | `docker compose up -d` |
| Zastavit | `docker compose down` |

Kontejnery mají `restart: unless-stopped`, po restartu serveru naběhnou samy. Databázové migrace proběhnou při každém
startu (kromě cesty A1, kde je pouští DBA, viz [Databáze](databaze.md)). Logy se točí samy (5 souborů po 20 MB na
službu). Hotovo je, když `curl http://127.0.0.1:8080/health/ready` vrátí `Healthy` (`/health` říká jen, že proces žije;
`/health/ready` ověří i spojení s databází). Totéž hlídá healthcheck kontejneru `app` (`docker compose ps` ukáže
`healthy`).

Co se v jednotlivých verzích změnilo, najdete v souborech `CHANGELOG-<rok>.md` v kořeni repozitáře
a v [přehledu vydání na GitHubu](https://github.com/ploca14/hjb-2026/releases). Číslo verze nastavíte
v `.env` hodnotou `RTCF_VERSION`. Pokud ji vynecháte, použije se výchozí verze ze souboru `compose.yml`.

První vydání roku má číslo například `2026.0.0`. U běžného vydání se zvýší prostřední číslo.
Opravné vydání, například `2026.0.1`, vychází ze stejné řady a zvyšuje jen poslední číslo.
Před aktualizací si přečtěte poznámky k vydání a zálohujte data. Na cestě A1 použije správce databáze
soubor `rtcareflow-migrations.sql` ze stejného vydání.

**Pozor:** nikdy nespouštějte `docker compose down -v`, to smaže databázi (se SQL kontejnerem) i datový svazek.

## Zálohy

Všechno důležité je v databázi. Na cestě A ji zálohuje DBA vašimi běžnými nástroji. Se SQL kontejnerem (cesta B) ji
zazálohujete do složky `backup`:

```sh
mkdir -p backup
docker compose exec db mkdir -p /var/opt/mssql/backup
docker compose exec db sh -c '/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -Q "BACKUP DATABASE RtCareFlow TO DISK=N'"'"'/var/opt/mssql/backup/rtcareflow.bak'"'"' WITH INIT"'
docker compose cp db:/var/opt/mssql/backup/rtcareflow.bak ./backup/rtcareflow-$(date +%F).bak
```

Pouštějte to denně z cronu a zálohy kopírujte mimo server. Obnova: `RESTORE DATABASE RtCareFlow FROM DISK=… WITH REPLACE`
při zastavené aplikaci.

Zálohujte i datový svazek `rtcareflow-prod_data` (přijaté CSV dávky, klíče přihlašovacích cookies, vygenerované klíče
pro CT a ARIA):

```sh
mkdir -p backup
docker run --rm -v rtcareflow-prod_data:/data:ro -v "$PWD/backup":/backup alpine \
  tar czf /backup/data-$(date +%F).tgz -C /data .
```

## Šifrování klíčů přihlašovacích cookies

Klíče, kterými se podepisují přihlašovací cookies, jsou obyčejné soubory v datovém svazku (na Windows je šifruje DPAPI).
Nejsou to klíče k datům pacientů, takže jde o ochranu navíc. Chcete je šifrovat i na Linuxu? Vytvořte soubor
`keys.pfx` (PKCS#12 s privátním klíčem) a nahrajte ho do datového svazku, např.:

```sh
openssl req -x509 -newkey rsa:2048 -nodes -keyout k.pem -out k.crt -days 3650 -subj /CN=rtcareflow
openssl pkcs12 -export -inkey k.pem -in k.crt -out keys.pfx
docker run --rm -v rtcareflow-prod_data:/data -v "$PWD":/src:ro alpine sh -c 'cp /src/keys.pfx /data/ && chown 1654:1654 /data/keys.pfx'
```

a do `.env` přidejte `KEYS_CERT_PATH=/data/keys.pfx` a `KEYS_CERT_PASSWORD=…`. V logu při startu pak zmizí upozornění
`No XML encryptor configured`.
