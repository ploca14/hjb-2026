using Microsoft.OpenApi;

namespace RtCareFlow.App;

/// <summary>
/// Czech texts for the API reference at /api/docs, for the hospital's IT staff. Only the human-readable parts change
/// (intro, group names, summaries, descriptions, parameter hints); paths, field names and enums stay English.
/// Endpoints missing from the tables below keep their English texts.
/// </summary>
public static class CzechApiDocs
{
    public static void Apply(OpenApiDocument doc)
    {
        doc.Info.Title = "RT-CareFlow API";
        doc.Info.Description = Intro;

        foreach (var (path, item) in doc.Paths)
        {
            if (item.Operations is null) continue;
            foreach (var (method, op) in item.Operations)
            {
                if (Operations.TryGetValue($"{method.Method.ToUpperInvariant()} {path}", out var text))
                {
                    op.Summary = text.Summary;
                    op.Description = text.Description;
                }

                if (op.Parameters is not null)
                    foreach (var p in op.Parameters)
                        if (p is OpenApiParameter param && p.Name is not null && Parameters.TryGetValue(p.Name, out var hint)
                            && string.IsNullOrEmpty(param.Description))
                            param.Description = hint;

                if (op.Tags is { Count: > 0 })
                    op.Tags = new HashSet<OpenApiTagReference>(
                        op.Tags.Select(t => new OpenApiTagReference(TagName(t.Name), doc)));
            }
        }

        if (doc.Tags is not null)
            doc.Tags = new HashSet<OpenApiTag>(doc.Tags
                .Select(t => new OpenApiTag
                {
                    Name = TagName(t.Name),
                    Description = t.Name is not null && Tags.TryGetValue(t.Name, out var tag) ? tag.Description : t.Description,
                })
                .OrderBy(t => TagOrder(t.Name)));
    }

    private static string? TagName(string? name) =>
        name is not null && Tags.TryGetValue(name, out var tag) ? tag.Name : name;

    private static int TagOrder(string? czechName)
    {
        var i = 0;
        foreach (var tag in Tags.Values)
        {
            if (tag.Name == czechName) return i;
            i++;
        }
        return int.MaxValue;
    }

    private const string Intro = """
        Rozhraní aplikace RT-CareFlow pro řízení konturování a plánování radioterapie (MOÚ).

        ## Kdo rozhraní používá

        | Klient | Ověření | Cesty |
        | --- | --- | --- |
        | **Webová aplikace** (fyzici, lékaři, správci) | přihlášení jménem a heslem (`POST /api/auth/login`) nastaví cookie; každé volání se kontroluje proti oprávněním role | `/api/…` |
        | **Externí systémy** (CT simulace, ARIA) | hlavička `X-Api-Key`, každý systém má vlastní klíč v konfiguraci, bez uživatelského účtu | `/api/v1/…` |
        | **Další nemocniční systémy** | jako webová aplikace, jen čtení | `/fhir/r4/…` |

        Do ARIA naopak volá aplikace sama: při přiřazení pracovníka ke kroku Stažení dat, Konturace nebo Plánování
        zapíše zprávu do fronty (skupina **Odchozí zprávy**) a odešle ji přes ARIA Access REST nebo dávkovým CSV souborem.

        ## Jak vyzkoušet

        1. Otevřete `POST /api/auth/login`, klikněte na **Test Request** a pošlete například
           `{"userName": "fyzik", "password": "Demo123!"}` (další účty: `lekar`, `admin`).
        2. Prohlížeč si cookie zapamatuje, takže další požadavky na této stránce už proběhnou přihlášeně.
        3. Endpointy pro externí systémy potřebují místo přihlášení hlavičku `X-Api-Key`.

        ## Konvence

        - JSON, názvy polí anglicky v camelCase (`birthNumber`, `ctSimulationDate`). Výčtové hodnoty se posílají
          textem (`"Open"`, ne `1`).
        - Datum `2026-09-17`, čas v UTC `2026-09-17T08:15:00Z`.
        - Série a kurzy mají číslo; kód `C2` / `C2.1` se z něj skládá. Bez zadání čísla dostane nová série
          nebo kurz další volné číslo.
        - Každá změna zapíše záznam do neměnného auditního logu ve stejné transakci (historie série:
          `GET /api/series/{id}/history`).

        ## Chybové kódy

        Chyby mají tvar RFC 7807 (`application/problem+json`).

        | Kód | Význam |
        | --- | --- |
        | `400` | chybná data; odpověď jmenuje pole a důvod |
        | `401` | nepřihlášen nebo neplatný `X-Api-Key` |
        | `403` | přihlášen, ale chybí oprávnění |
        | `404` | záznam neexistuje |
        | `409` | porušené pracovní pravidlo; odpověď nese kód (`NumberTaken`, `RoleMismatch`, `StepNotOpen` …) a českou hlášku |

        ## Převod z původní databáze Access

        | Access / dbo | Nové schéma |
        | --- | --- |
        | `Pacient` (`RodneCislo`, `Prijmeni`, `Jmeno`) | `Patients` (`BirthNumber`, `LastName`, `FirstName`) |
        | `Serie` (`Nazev`, `CtSimDatum`, `ZakresleniDatum`, `OVSDatum`, `ZahajeniDatum`, `Archivovano`) | `Series` (`Number`, `CtSimulationDate`, `ContouringDate`, `RecordAndVerifyDate`, `StartDate`, `IsArchived`) |
        | `Kurz` (`Nazev`, `LokalitaID`, `TechnikaID`, `UrychlovacID`, `Naplanovano`, `Overeno`) | `Courses` (`Number`, `SiteId`, `TechniqueId`, `MachineId`, `IsPlanned`, `IsVerified`) |
        | `Fyzik` + `Lekar` → `Uzivatel` | `Users` (role s oprávněními, původ v `LegacyKey`) |
        | `Serie.StazeniUzivatelID`, `KonturaceUzivatelID`, `PlanovaniUzivatelID` | `WorkflowStepStates` (řádek pro každý krok: přiřazený, termín, stav) |
        | `Lokalita`, `Technika`, `Urychlovac` | `Sites`, `Techniques`, `Machines` (včetně `ExternalId`) |

        Původní ID zůstávají ve sloupci `LegacyId`.
        """;

    private sealed record Tag(string Name, string Description);

    private sealed record Text(string Summary, string? Description = null);

    // Insertion order = order of the groups in /api/docs.
    private static readonly Dictionary<string, Tag> Tags = new()
    {
        ["CT intake"] = new("Příjem z CT simulace",
            "Externí systém CT simulace posílá nové pacienty a série. Ověření hlavičkou `X-Api-Key`. Nic se nezaloží bez potvrzení obsluhou (skupina Fronta z CT)."),
        ["Intake"] = new("Fronta z CT",
            "Přijaté záznamy z API, sdílené složky a ručně nahraných CSV souborů: kontrola, potvrzení, odmítnutí a historie dávek."),
        ["Patients"] = new("Pacienti", "Hledání, založení a úprava pacientů a založení nové série."),
        ["Series"] = new("Série a kurzy",
            "Přehled sérií (filtry jako v Accessu), detail, změny dat, archivace, historie změn a kurzy."),
        ["Steps"] = new("Pracovní kroky",
            "Přiřazení pracovníka, dokončení a vrácení kroku. Kroky: CT simulace → Stažení dat → Konturace → Plánování → Ověření → Zadání do R&V → Zahájení."),
        ["Outbox"] = new("Odchozí zprávy",
            "Zprávy do ARIA (REST a dávkové CSV) a e-maily: stav doručení, opakování, záznam pro sérii."),
        ["Notifications"] = new("Upozornění", "Upozornění v aplikaci pro přihlášeného uživatele a volba kanálu (aplikace, e-mail)."),
        ["Dashboard"] = new("Přehled přístrojů",
            "Vytížení ozařovacích přístrojů LU1–LU5 z exportu objednávek ARIA, předpověď, doporučení přístroje a přesuny kurzů. Příjem dat z ARIA s `X-Api-Key`."),
        ["Statistics"] = new("Statistiky", "Počty sérií a kurzů podle přístroje, lokality, techniky, lékaře nebo fyzika."),
        ["Lookups"] = new("Číselníky", "Hodnoty pro výběrová pole: lokality, techniky, přístroje, lidé a definice kroků."),
        ["Lookups admin"] = new("Správa číselníků",
            "Lokality, techniky a přístroje včetně ID z externího systému. Nemažou se, vyřazují se nastavením neaktivní."),
        ["Auth"] = new("Přihlášení", "Přihlášení, odhlášení, údaje o přihlášeném uživateli."),
        ["Users"] = new("Uživatelé", "Uživatelé včetně lékařů a fyziků převedených z Accessu bez přihlašovacího účtu."),
        ["Roles"] = new("Role a oprávnění",
            "Role jsou pojmenované sady oprávnění; endpointy kontrolují oprávnění, nikdy název role. Změna platí okamžitě."),
        ["Data issues"] = new("Migrace a datové chyby",
            "Výsledek převodu z Accessu a záznamy, které neprošly kontrolou (k ručnímu vyřešení)."),
        ["Jobs"] = new("Úlohy na pozadí", "Ruční spuštění plánovaných úloh."),
        ["FHIR R4"] = new("FHIR R4",
            "Jen čtení: pacienti (`Patient`), série (`EpisodeOfCare`) a pracovní kroky (`Task`) ve formátu HL7 FHIR R4."),
    };

    private const string LookupRule =
        "Dva aktivní záznamy stejného druhu nesmějí mít stejný název (409 `LookupNameTaken`), neaktivní duplicity nevadí. "
        + "`isActive = false` záznam skryje z výběrových polí, existující kurzy si ho ponechají.";

    private static readonly Dictionary<string, Text> Operations = new()
    {
        // Příjem z CT simulace
        ["POST /api/v1/ct-simulations"] = new("Přijmout pacienta ze systému CT simulace",
            """
            Formát odpovídá `pacient.json` z podkladů. Záznam se zařadí do fronty ke kontrole, pacient ani série
            se nezaloží, dokud je obsluha nepotvrdí (`POST /api/intake/confirm`).

            Návrh (`proposal`): `NewPatientAndSeries` (pacient neexistuje), `ExistingPatientNewSeries` (pacient
            existuje, série ne), `SeriesExists` (série už je; potvrzení nic nezaloží).

            Opakované odeslání stejného rodného čísla, kódu kurzu a data CT vrátí původní záznam s
            `replayed: true` a nic nového nevytvoří. Volitelná hlavička `X-Request-Id` se uloží pro dohledání.
            """),

        // Fronta z CT
        ["GET /api/intake"] = new("Přijaté záznamy ke kontrole"),
        ["POST /api/intake/confirm"] = new("Potvrdit vybrané záznamy",
            "Založí pacienta (pokud neexistuje), sérii a kurz. Návrh se znovu ověří, takže mezitím ručně založená série duplicitu nezpůsobí (stav `Skipped`)."),
        ["POST /api/intake/reject"] = new("Odmítnout vybrané záznamy s důvodem"),
        ["GET /api/intake/batches"] = new("Historie dávek",
            "Soubory ze sdílené složky i ručně nahrané: čas přijetí, počet řádků, výsledek a chyba."),
        ["POST /api/intake/batches/{id}/retry"] = new("Znovu zpracovat chybnou dávku ze složky",
            "Vrátí soubor ze složky `failed/` ke zpracování. Ručně nahranou dávku nelze opakovat (409), nahrajte opravený soubor."),
        ["POST /api/intake/upload"] = new("Ručně nahrát CSV",
            "Stejný formát jako sdílená složka: hlavička `PatientId;LastName;FirstName;CourseId;CtSimDate`, datum `dd.MM.yyyy`, oddělovač `;` nebo `,`, UTF-8, nejvýš 10 MB. Řádky, které už ve frontě jsou, se označí jako duplicitní."),

        // Pacienti
        ["GET /api/patients"] = new("Hledat pacienty", "Podle rodného čísla, příjmení nebo jména, nejvýš 200 výsledků."),
        ["POST /api/patients"] = new("Založit pacienta", "409, pokud pacient s tímto rodným číslem už existuje."),
        ["GET /api/patients/{id}"] = new("Detail pacienta se sériemi"),
        ["PUT /api/patients/{id}"] = new("Upravit pacienta"),
        ["POST /api/patients/{id}/series"] = new("Založit sérii",
            "Bez čísla dostane série další volné číslo. Obsazené číslo vrátí 409 `NumberTaken`."),

        // Série a kurzy
        ["GET /api/series"] = new("Přehled sérií",
            """
            Filtry (`filter`) odpovídají tlačítkům v Accessu: `All` (výchozí), `Mine` (moje otevřené kroky),
            `StartingWithin3Days` (zahájení do 3 dnů), `ReadyForPlanning` (zakresleno, nenaplánováno),
            `IncompleteRecords` (chybí datum zakreslení, plánující fyzik nebo kurz), `ContouringOverdue`
            (nezakresleno včas), `Archived` (archiv). Kromě `Archived` filtry archivované série skrývají.

            Odpověď obsahuje řádky s příznaky zvýraznění, celkový počet a souhrnná čísla.
            """),
        ["GET /api/series/export.csv"] = new("Export přehledu do Excelu",
            "Stejné filtry jako přehled. CSV v UTF-8 s BOM, oddělovač `;`, sloupce jako klasická tabulka, jeden řádek na kurz."),
        ["GET /api/series/{id}"] = new("Detail série s kroky, kurzy a datovými chybami"),
        ["PUT /api/series/{id}"] = new("Upravit data a poznámku série",
            "Prázdná hodnota pole vymaže. Datum OVS (předchozí pracovní den před zahájením, se svátky) a termíny kroků se přepočítají."),
        ["POST /api/series/{id}/archive"] = new("Archivovat nebo vrátit z archivu"),
        ["GET /api/series/{id}/history"] = new("Historie změn série",
            "Záznamy z auditního logu od nejnovějšího, s českým popisem změny."),
        ["POST /api/series/{id}/courses"] = new("Přidat kurz",
            "Bez čísla dostane kurz další volné číslo. Obsazené číslo vrátí 409 `NumberTaken`."),
        ["PUT /api/courses/{id}"] = new("Upravit kurz",
            "Lokalita, technika, přístroj a příznaky. Změna přístroje upozorní plánujícího fyzika (aplikace nebo e-mail); do ARIA se nic neposílá. Vrací detail série."),
        ["GET /api/series/{id}/integration-log"] = new("Co se k sérii odeslalo",
            "Zprávy do ARIA a e-maily navázané na sérii, se stavem doručení."),

        // Pracovní kroky
        ["POST /api/steps/{id}/assign"] = new("Přiřadit pracovníka ke kroku",
            "Role pracovníka musí odpovídat kroku (jinak 409 `RoleMismatch`). U kroků Stažení dat, Konturace a Plánování odešle zprávu do ARIA, při prvním přiřazení i při každé změně. Novému řešiteli přijde upozornění."),
        ["POST /api/steps/{id}/complete"] = new("Dokončit krok",
            "Jen otevřený krok (jinak 409 `StepNotOpen`) a jen uživatel s rolí kroku, pokud nemá oprávnění `step.override` (jinak 403). Volitelně rovnou přiřadí pracovníka na další krok (`nextAssigneeUserId`)."),
        ["POST /api/steps/{id}/reopen"] = new("Vrátit omylem dokončený krok",
            "Jen poslední dokončený krok série (jinak 409 `StepNotLastDone`) a jen s důvodem (jinak 400). Důvod se zapíše do historie. Do ARIA se nic neposílá."),

        // Odchozí zprávy
        ["GET /api/outbox"] = new("Zprávy do ARIA a e-maily",
            "Od nejnovější. Stavy: `Pending` (čeká), `Sent` (doručeno), `Failed` (opakuje se s rostoucí prodlevou), `Dead` (po 10 pokusech, čeká na ruční zásah)."),
        ["POST /api/outbox/{id}/retry"] = new("Znovu odeslat zprávu"),

        // Upozornění
        ["GET /api/notifications"] = new("Moje upozornění"),
        ["POST /api/notifications/{id}/read"] = new("Označit upozornění jako přečtené"),
        ["POST /api/notifications/read-all"] = new("Označit všechna upozornění jako přečtená"),
        ["GET /api/notifications/settings"] = new("Kam chci dostávat upozornění"),
        ["PUT /api/notifications/settings"] = new("Změnit kanál upozornění", "`Both` (výchozí), `InApp` nebo `Email`."),

        // Přehled přístrojů
        ["GET /api/dashboard/machines"] = new("Vytížení přístrojů LU1–LU5",
            "Dny kolem zvoleného data (výchozí je dnešek aplikace)."),
        ["GET /api/dashboard/machines/forecast"] = new("Předpověď vytížení",
            "Očekávané minuty, vytížení a noví pacienti po přístrojích a pracovních dnech (objednávky z ARIA + odhad)."),
        ["GET /api/dashboard/machines/suggestion"] = new("Doporučit přístroj pro nový kurz",
            "Přístroje po skupinách seřazené podle očekávaného vytížení ve dnech kurzu; nejméně vytížený ve skupině je doporučený."),
        ["GET /api/dashboard/machines/rebalance-preview"] = new("Náhled přesunů kurzů ve skupině přístrojů",
            "Navrhne přesuny budoucích nenaplánovaných kurzů mezi přístroji jedné skupiny. Nic neuloží."),
        ["POST /api/dashboard/machines/rebalance-apply"] = new("Provést zkontrolované přesuny",
            "Návrh se přepočítá a uloží v jedné transakci; pokud se mezitím změnil, vrátí 409."),
        ["POST /api/v1/dashboard/patient-activities"] = new("Přijmout událost z ARIA",
            "Jeden řádek exportu `PatientActivity.csv` jako JSON. Ověření hlavičkou `X-Api-Key`."),
        ["POST /api/v1/dashboard/patient-activities/csv"] = new("Přijmout celý export objednávek z ARIA",
            "Tělo `text/csv` ve formátu `PatientActivity.csv`; nahradí předchozí export. Ověření hlavičkou `X-Api-Key`."),
        ["GET /api/dashboard/patient-activity"] = new("Zdroj dat přehledu",
            "Odkud přehled čerpá (výchozí soubor nebo nahraný export), počet řádků, rozsah dnů a posledních 20 nahrání."),
        ["POST /api/dashboard/patient-activity"] = new("Nahrát export objednávek z ARIA", "CSV soubor, nejvýš 50 MB."),
        ["DELETE /api/dashboard/patient-activity"] = new("Vrátit přehled na výchozí data",
            "409, pokud žádný export nebyl nahrán."),

        // Statistiky, číselníky
        ["GET /api/statistics"] = new("Statistiky sérií a kurzů",
            "`groupBy`: `Machine`, `Site`, `Technique`, `Physician` nebo `Physicist`."),
        ["GET /api/lookups"] = new("Hodnoty pro výběrová pole",
            "Lokality, techniky, přístroje (i neaktivní s příznakem), lidé, které lze přiřadit, a definice kroků."),
        ["GET /api/admin/sites"] = new("Lokality", "Včetně neaktivních, s počtem kurzů, které je používají."),
        ["POST /api/admin/sites"] = new("Přidat lokalitu", LookupRule),
        ["PUT /api/admin/sites/{id}"] = new("Upravit nebo deaktivovat lokalitu", LookupRule),
        ["GET /api/admin/techniques"] = new("Techniky", "Včetně neaktivních, s počtem kurzů, které je používají."),
        ["POST /api/admin/techniques"] = new("Přidat techniku",
            "Počet dnů plánování 0–30 nebo prázdný, příznak vyžaduje ověření. " + LookupRule),
        ["PUT /api/admin/techniques/{id}"] = new("Upravit nebo deaktivovat techniku",
            LookupRule + " Změna počtu dnů plánování a ověření se projeví při příštím přepočtu termínů série."),
        ["GET /api/admin/machines"] = new("Přístroje", "Včetně neaktivních, s počtem kurzů, které je používají."),
        ["POST /api/admin/machines"] = new("Přidat přístroj", "`externalId` je ID přístroje v ARIA (např. `TrueBeam_LU1`). " + LookupRule),
        ["PUT /api/admin/machines/{id}"] = new("Upravit nebo deaktivovat přístroj", LookupRule),

        // Přihlášení, uživatelé, role
        ["POST /api/auth/login"] = new("Přihlásit se",
            "Nastaví cookie `rtcf.auth`. Odpověď obsahuje oprávnění uživatele a `today`, dnešní datum aplikace (pro ukázková data ze září 2026 ho lze v konfiguraci posunout)."),
        ["POST /api/auth/logout"] = new("Odhlásit se"),
        ["GET /api/auth/me"] = new("Přihlášený uživatel a jeho oprávnění"),
        ["PUT /api/auth/me/preferences"] = new("Uložit oblíbené zobrazení", "Tabulka nebo kanban."),
        ["GET /api/users"] = new("Všichni lidé",
            "Uživatelé aplikace i lékaři a fyzici převedení z Accessu bez přihlašovacího účtu."),
        ["POST /api/users"] = new("Založit uživatele",
            "Bez přihlašovacího jména a hesla vznikne osoba bez přihlášení (lze ji přiřazovat ke krokům)."),
        ["PUT /api/users/{id}"] = new("Upravit nebo deaktivovat uživatele", "Prázdné heslo = beze změny."),
        ["GET /api/roles"] = new("Role"),
        ["POST /api/roles"] = new("Založit roli se sadou oprávnění"),
        ["PUT /api/roles/{id}"] = new("Upravit roli",
            "Seznam oprávnění nahradí původní. Platí okamžitě, uživatel se nemusí znovu přihlásit."),
        ["DELETE /api/roles/{id}"] = new("Smazat vlastní roli",
            "Systémovou roli nelze smazat (409 `SystemRole`), stejně jako roli, kterou má některý uživatel nebo za kterou odpovídá pracovní krok (409 `RoleInUse`)."),
        ["GET /api/permissions"] = new("Všechna oprávnění", "Seznam oprávnění, ze kterých se skládají role."),

        // Migrace, úlohy
        ["GET /api/admin/migration-report"] = new("Výsledek převodu z Accessu",
            "Počty převedených záznamů, nalezené chyby a povolené odchylky z posledního běhu."),
        ["GET /api/data-issues"] = new("Datové chyby",
            "Záznamy, které při převodu neprošly kontrolou (duplicitní číslo kurzu, kurz u cizí série …). Převedly se a čekají na ruční vyřešení."),
        ["POST /api/data-issues/{id}/resolve"] = new("Označit datovou chybu jako vyřešenou",
            "S poznámkou. Pokud záznam pořád koliduje s jiným, vrátí 409."),
        ["POST /api/admin/jobs/deadline-check"] = new("Spustit kontrolu termínů hned",
            "Jinak běží denně v 7:00: upozornění na kroky po termínu a jeden denní e-mailový souhrn pro každého uživatele."),

        // FHIR
        ["GET /fhir/r4/metadata"] = new("Popis schopností FHIR serveru (CapabilityStatement)"),
        ["GET /fhir/r4/Patient"] = new("Hledat pacienty", "`identifier` = rodné číslo, `name` = jméno."),
        ["GET /fhir/r4/Patient/{id}"] = new("Pacient"),
        ["GET /fhir/r4/EpisodeOfCare"] = new("Hledat série ozařování"),
        ["GET /fhir/r4/EpisodeOfCare/{id}"] = new("Série ozařování"),
        ["GET /fhir/r4/Task"] = new("Hledat pracovní kroky"),
        ["GET /fhir/r4/Task/{id}"] = new("Pracovní krok"),
    };

    private static readonly Dictionary<string, string> Parameters = new()
    {
        ["id"] = "ID záznamu",
        ["search"] = "rodné číslo, příjmení nebo jméno",
        ["filter"] = "`All`, `Mine`, `StartingWithin3Days`, `ReadyForPlanning`, `IncompleteRecords`, `ContouringOverdue`, `Archived`",
        ["machineId"] = "jen série s kurzem na tomto přístroji",
        ["sort"] = "řazení, výchozí podle data zahájení",
        ["page"] = "stránka od 1",
        ["pageSize"] = "počet řádků na stránku",
        ["groupBy"] = "`Machine`, `Site`, `Technique`, `Physician` nebo `Physicist`",
        ["date"] = "den uprostřed přehledu, výchozí je dnešek aplikace",
        ["from"] = "první den",
        ["days"] = "počet pracovních dnů",
        ["group"] = "skupina přístrojů",
        ["startDate"] = "datum zahájení nového kurzu",
        ["ctSimulationDate"] = "datum CT simulace",
        ["techniqueId"] = "technika nového kurzu",
        ["status"] = "filtr podle stavu",
        ["rule"] = "filtr podle pravidla kontroly",
        ["channel"] = "`AriaApi`, `AriaBatchFile` nebo `Email`",
        ["take"] = "nejvýš tolik záznamů",
        ["unreadOnly"] = "jen nepřečtená",
        ["X-Api-Key"] = "klíč externího systému",
        ["identifier"] = "rodné číslo",
        ["name"] = "jméno nebo příjmení",
        ["patient"] = "ID pacienta",
        ["_count"] = "počet výsledků, nejvýš 200",
        ["offset"] = "posun pro stránkování",
    };
}
