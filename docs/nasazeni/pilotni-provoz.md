# Pilotní provoz vedle Accessu

Během pilotu zadává personál změny v Accessu. V RT-CareFlow si může prohlížet série, termíny, přehled přístrojů a statistiky. Správce dál spravuje účty, oprávnění a číselníky v RT-CareFlow.

## Zapnutí

1. Zazálohujte SQL databázi. Pro nový pilot doporučujeme samostatnou databázi a běžný postup z [návodu k nasazení](../NASAZENI.md).
2. Do `.env` přidejte `Pilot__Mode=mirror`. Výchozí složka je `/data/access` a kontrolní načtení probíhá každých 60 minut. Podle potřeby nastavte `Pilot__AccessFolder` a `Pilot__SyncMinutes`.
3. Spusťte `docker compose up -d`. U stávajícího datového svazku vytvořte složku příkazem `docker compose exec app mkdir -p /data/access`. Do složky vložte jediný hotový soubor `.accdb`. Například `docker compose cp ./pilot.accdb app:/data/access/pilot.accdb.tmp` a pak `docker compose exec app mv /data/access/pilot.accdb.tmp /data/access/pilot.accdb`.
4. Zkontrolujte datum v horní liště. Správce může použít **Načíst z Accessu teď** a zkontrolovat stránku **Datové chyby**.

Pro kopii na síťovém disku použijte připojení jen pro čtení, např. do `compose.override.yml`:

```yaml
services:
  app:
    volumes:
      - /mnt/access-export:/access:ro
```

V tomto případě nastavte `Pilot__AccessFolder=/access`. Uživatel kontejneru (UID 1654) potřebuje možnost složku procházet a soubor číst. Na disk ukládejte hotové snímky databáze, po dokončení kopírování je přejmenujte na `.accdb`. Nová kopie musí obsahovat celou databázi. Soubor nepřebírejte přímo z otevřené databáze ani ho nepřepisujte během čtení.

V pilotu se pozastaví příjem CT, odesílání do ARIA, e-maily i upozornění v aplikaci. Příjem údajů o provozu přístrojů z ARIA zůstává zapnutý. Dříve připravené odchozí zprávy zůstávají ve frontě. Po vypnutí pilotu se odesílání obnoví, proto frontu před přechodem zkontrolujte.

Zkušební `.accdb` je novější než SQL skripty v zadání. Obsahuje 119 sérií a 100 kurzů oproti 116 sériím a 96 kurzům ve skriptech. Načte se 116 sérií a 99 kurzů. Tři série mají neúplné rodné číslo a jeden kurz odkazuje na chybějící sérii. Tyto řádky se zobrazí v **Datových chybách**.

## Přechod na RT-CareFlow

1. Ukončete zadávání změn v Accessu. Z poslední verze vytvořte hotovou kopii a nahraďte jí soubor ve složce.
2. V RT-CareFlow použijte **Načíst z Accessu teď**. Zkontrolujte potvrzení, čas načtení a případné datové chyby. Zazálohujte SQL databázi.
3. Odstraňte `Pilot__Mode=mirror` z `.env` a spusťte `docker compose up -d app`.
4. Ověřte, že lišta pilotního provozu zmizela a oprávněný účet může upravovat série. Další změny zadávejte v RT-CareFlow.
