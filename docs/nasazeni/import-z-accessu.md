# Import z Accessu

[← Nasazení](../NASAZENI.md)

Při **úplně prvním** spuštění umí aplikace převzít pacienty, série, kurzy a číselníky z Accessu. Potřebuje k tomu SQL
skripty ve stejném tvaru jako složka `07-rt-careflow/2. migrace do mssql` ze zadání (`Návrh databáze.txt`,
`Naplneni ciselniku.txt`, `Naplneni pacientu.txt`, `Naplneni sérií.txt`, `Naplneni kurzu.txt`).

1. Skripty z ostré Access databáze uložte do složky `import/` vedle `compose.yml` (`mkdir -p import`).
2. Do `.env` přidejte řádek `LEGACY_SCRIPTS_PATH=/import`.
3. Teprve potom poprvé spusťte aplikaci (`docker compose up -d`).

Import zakládá pomocné tabulky ve schématu `legacy` (DDL), proto se při **tomto jediném spuštění** musí aplikace připojit
jako `db_owner`. S nejmenšími právy (A1 v [Databázi](databaze.md)) buď přihlášení po dobu importu přidejte do `db_owner`
a potom ho odeberte, nebo import pusťte s přihlášením A2 a pak přepněte na A1. Při dalších startech se import přeskočí a
práva navíc nejsou potřeba. Lidé z Accessu vzniknou jako osoby bez přihlášení; žádný demo účet se na ně neváže.

Výsledek uvidíte v aplikaci ve **Správa → Datové chyby** (část Migrace z Accessu). Potom složku `import/` smažte,
jsou v ní údaje pacientů.
