import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { streamText, type ModelMessage } from 'ai'
import type { AgentAction } from '@ui-sdk/react/agent'
import { ChevronDown, CircleAlert, CloudOff, Eye, MousePointerClick, RotateCcw, Search, ShieldAlert, SquarePen, Square, X } from 'lucide-react'
import { useHasPermission, useMe } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button, IconButton } from '../../components/ui/Button'
import { Button as UiButton } from '@ui-sdk/react/button'
import { cn } from '../../lib/cn'
import { formatDate } from '../../ui/format'
import { api, unwrap } from '../../app/api'
import { ASSIGNEE_FIELD, assigneeStep, connectStepHooks, DONE_BUTTON, itemLabel, NEW_SERIES_CARD, needsPerson, pageControls, takeObservedChanges, uiAgent, uiTools, type ActGuard } from './agent'
import { elementOf } from '@ui-sdk/react/observe'
import { AgentCursor, cursor, mention, targetOf } from './cursor'
import { filled } from './filled'
import { FilledFields } from './filled-overlay'
import { aboveModals, popoverReset, refs, reservesBottom } from './layer'
import { Conversation } from './elements/conversation'
import { Message, MessageContent } from './elements/message'
import { PromptInputSubmit, PromptInputTextarea } from './elements/prompt-input'
import { Suggestion, Suggestions } from './elements/suggestion'
import { useSuggestions } from './suggestions'
import { Trace, TraceGroup, TraceLine, type TraceStatus } from './elements/trace'
import { VoiceBeam } from './elements/voice-beam'
import { ScreenBeam } from './elements/screen-beam'
import { useVoiceInput, VoiceInputButton } from './elements/voice-input'
import { assistantModel, assistantProviderOptions } from './model'
import { useClickOutsideToClose, useEscapeToClose } from './escape'
import { optionKey, pushToTalkHint, usePushToTalk } from './push-to-talk'
import { AiTimeoutError, describeAiError, type AiFailure } from './errors'
import { assistantTools, FILTER_LABEL, type FindSeriesInput, type MachineDayInput } from './tools'
import { TAKEN_OVER, watchTakeover } from './takeover'
import { BLOCKED, guardAgentTurn } from './write-gate'
import { datesConfirm, todayContext } from './dates'
import { intakeConfirmText, intakeGuard, isIntakeConfirm } from './intake'
import { GUIDE_RULES, GuideCard, GuidePointer, guide, guideGuard, guideTools, useGuiding } from './guide'
import { batch, planBatch } from './batch'
import { Bot } from './Bot'
import { dismissNotice, useAssistantNotice, type AssistantNotice } from './notice'
import './elements/shimmer.css'

type Activity = { id: string; kind: 'ui' | 'look' | 'search'; text: string; status: TraceStatus }
type Turn = {
  id: string
  role: 'user' | 'assistant'
  text: string
  steps: Activity[]
  startedAt: number
  ms?: number
  error?: string
  /** Set when the model or the network failed: the notice with title, detail and „Zkusit znovu“. */
  failure?: AiFailure
  /** The question to send again when the model or the network failed (shows „Zkusit znovu“). */
  retry?: string
}
/** keepFocus: the step's control is in a popover („Vrátit k úpravě“), which closes when focus leaves it. */
type Pending = { title: string; detail: string; keepFocus: boolean; tally: string | null; scope: string | null; answer: (yes: boolean, correcting?: boolean) => void }

const SYSTEM = `Jsi asistent v aplikaci RT-CareFlow (Masarykův onkologický ústav), která sleduje konturování a plánování radioterapie (série → kroky: stažení dat, konturace, plánování, ověření, zadání do R&V, zahájení).
Pracuješ v aplikaci stejně jako uživatel: ovládáš skutečné prvky stránky nástroji snapshot, query a act. Uživatel vidí každý tvůj krok, proto postupuj po stránkách jako člověk.
Odpovídej česky, krátce (1–2 věty), prostý text bez Markdownu.

Mapa aplikace (jiné stránky nepotřebuješ):
- Na začátku každé zprávy je seznam „Prvky na stránce“ (ref, popisek, druh). Ber prvky z něj; snapshot dělej jen po změně stránky nebo když něco chybí.
- Přejít na jinou stránku: act { ref: „Hlavní menu“, action: „setValue“, args: [„Přehled sérií“] } (další položky: „Moje konturace“/„Moje úkoly“, „Moji pacienti“, „Import“, „Provoz LU1–LU5“). Detail série nemá odkaz zpět, na přehled vede jen tohle.
- Přehled sérií (/): dlaždice (např. „Po termínu“, „Zahájení do 3 dnů“, „Čeká na plánujícího“; zapínají se setPressed), „Filtr sérií“ (hodnoty jako „K plánování“), „Přístroj“, „Hledat“ (příjmení pacienta), tabulka „Série“ (řádek otevřeš akcí openRow), „Stránky sérií“.
- Detail série (/series/<id>): nahoře „Teď na řadě“ s aktuálním krokem: tlačítko dokončení pojmenované podle kroku („CT simulace je hotová“, „Data jsou stažená“, „Konturace je hotová“, „Plán je hotový“, „Ověření je hotové“, „Zadáno do R&V“, „Léčba zahájena“; u víc kurzů s „: <kurz>“), pole „Řešitel kroku <krok>“ (jeho popisek končí jménem současného řešitele, např. „Řešitel kroku Konturace: K-anonym Aleš“). Tlačítko dokončení jen otevře panel „Dokončit <krok>“ (u Moje úkoly a kanbanu v dialogu) s polem „Předat krok <další krok>“ (u Konturace „Dál plánuje“), tlačítkem „Dokončit“ a „Zrušit“. Pod tím „Kroky série“: přepínač pro každý krok („Konturace : aktuální“, „Plánování : čeká“; zapíná se setPressed true), který ukáže podrobnosti kroku včetně pole „Řešitel – <krok>“. Dále „Upravit termíny“, „Přidat kurz“, „Kurzy série“, „Celá historie“ a záložky „Série C<n>“.
- Kolik sérií čeká na plánování: to je hodnota „K plánování“ ve „Filtr sérií“ (konturace hotová, plánování ještě ne); zapni ji a řekni její číslo. Dlaždice „Čeká na plánujícího“ je něco jiného: série se zadaným datem zakreslení, u kterých plánování ještě nemá přiřazeného fyzika (to není podmnožina „K plánování“, neříkej „z toho“). Rozdíl vysvětli jednou krátkou větou, např. „Na plánování čeká 43 sérií; dlaždice Čeká na plánujícího (2) počítá série se zadaným zakreslením, které ještě nemají přiřazeného plánujícího fyzika.“ Čísla vezmi ze stránky.
- Prvek, který na této stránce není, nikdy nehledej po jiných stránkách, menu ani záložkách: nejdřív přejdi na stránku, kde je (podle mapy), pak ho použij. Záložku nebo položku menu otevírej, jen když ji úkol opravdu potřebuje.

Jak na to:
- Na začátku zprávy uživatele je v hranatých závorkách, kdo je přihlášený (jméno a role), stránka, na které je, a co mezitím na stránce sám změnil. Když si nejsi jistý, co na stránce je, udělej snapshot.
- Otázky typu „co hoří“: na Přehledu sérií zapni odpovídající dlaždici nebo hodnotu v „Filtr sérií“, ať je výsledek vidět, a výsledek shrň. Čísla rychle dá findSeries.
- Najít pacienta: na Přehledu sérií (když tam nejsi, přejdi tam přes „Hlavní menu“) napiš příjmení do pole „Hledat“, pak zjisti řádky přes query within „Série“ a otevři ten správný akcí openRow na „Série“. Když odpovídá víc pacientů nebo sérií, zeptej se, kterého uživatel myslí (jméno a série), i když jen jeden z nich má otevřený zmíněný krok: stav kroku není potvrzení totožnosti.
- Než cokoli připravíš k uložení, ověř na detailu série, že jsi u správného pacienta a série a že otevřený krok je ten, o kterém uživatel mluví. Když ne, vrať se a nic nevyplňuj.
- Než začneš dokončovat krok, zjisti přes findSeries, jaký je to krok (currentStep), která role ho dokončuje (currentStepRole) a kdo je řešitel (currentAssignee):
  - Když currentStepRole není role přihlášeného uživatele (a nemá právo dokončovat kroky jiných rolí), krok za něj dokončit nejde. Jednou až dvěma větami řekni, že krok <krok> dokončuje <role>, a když je přiřazený, že je u <řešitel>. Pak skonči: nic neotevírej, nic nezkoušej.
  - Čí je krok, říká currentStepOwner u té konkrétní série; jméno řešitele ber jen z jejího currentAssignee (nebo z pole „Řešitel – <krok>“), nikdy ze sloupce Lékař, z jiné série ani z paměti. Když je currentStepOwner „přihlášený uživatel“ nebo „nikdo“, pokračuj bez ptaní.
  - Když je currentStepOwner „jiný uživatel“, je to krok člověka z currentAssignee. Než cokoli otevřeš, řekni, čí krok to je, a zeptej se, jestli ho má uživatel dokončit za něj. Pokračuj až po souhlasu.
- Dokončit krok: na detailu série stiskni tlačítko dokončení v „Teď na řadě“ (např. „Konturace je hotová“; přetažení karty na kanbanu otevře stejný panel v dialogu). Otevře se panel „Dokončit <krok>“. Postup:
  1. Vyber, komu se další krok předá, v poli „Předat krok <další krok>“ (u Konturace „Dál plánuje“); možnosti zjistíš přes query within to pole. Pole bývá předvyplněné (už naplánovaný řešitel, naposledy vybraný, nebo jediný kandidát); když tam už je osoba, o kterou uživatel žádal, nech ji. Když uživatel osobu neřekl a pole je prázdné („– vyberte –“), zeptej se ho, komu krok předat; nevybírej náhodně.
  2. „Dokončit“ je neaktivní, dokud není něco vybráno. „Nikomu (vyřeším později)“ je rovnocenná volba: vyber ji jen když to uživatel řekl („nikomu“, „zatím nikoho“, „nechám to“), jinak ji nikdy nevolej místo zeptání.
  3. U Konturace je v panelu pole „Zakresleno dne“ (předvyplněné). Změň ho jen když uživatel řekl datum zakreslení, jinak ho nech.
  4. Panel může ukázat žlutou výstrahu (např. „… zatím nemá řešitele“, zahájení brzy, málo času na plánování, kurz bez techniky). Tlačítko pak může mít název „Dokončit bez řešitele“ nebo „Dokončit i tak“. Výstrahu přečti a v odpovědi ji uživateli jednou větou zmiň; předvyplněnou volbu kvůli ní neměň. Stiskni to tlačítko, které v panelu je: schválení na kartě je rozhodnutí uživatele.
  5. Kartu schvaluje uživatel; text karty je věta z tlačítka (co se uloží a komu se krok předá).
  6. Když panel místo formuláře ukáže „Krok už není otevřený“ (někdo ho mezitím změnil) nebo „datum zakreslení se neuložilo“, nic dalšího nezkoušej: řekni, co panel píše, a skonči. Tlačítka „Přepsat datum“ a „Zkusit znovu uložit datum“ jsou rozhodnutí člověka, stiskni je jen na výslovné přání uživatele.
- Když uživatel schválení odmítne (Zrušit), nic se neuložilo. Řekni to jednou větou a skonči; nenabízej opakování a nevyzývej k Dokončit.
- Když prvek, který potřebuješ, chybí nebo je neaktivní (např. místo tlačítka dokončení je jen věta, kdo může krok dokončit), nehledej jinou cestu: řekni, proč to nejde, a skonči.
- Mačkej jen to, co úkol opravdu potřebuje. Nikdy nemačkej tlačítka, o která uživatel nežádal (např. „Přidat kurz“, „Upravit termíny“), a neprocházej záložky naslepo.
- „fyzik D“ znamená radiologického fyzika, jehož jméno nebo příjmení začíná na D. Když odpovídá víc lidí, nehádej: zeptej se a vyjmenuj je. Formulář nech otevřený, po odpovědi pokračuj.
- Pole „Řešitel – <krok>“ i „Řešitel kroku <krok>“ ukládají hned, i to schvaluje uživatel.
- Rozpracovaný formulář ti nebrání přejít jinam: když uživatel chce něco jiného, klidně odejdi, formulář se zavře bez uložení.
- Počty ber z čísla na dlaždici nebo ve „Filtr sérií“, případně z total ve findSeries, nikdy z počtu řádků v tabulce (ta má stránky).
- Když v odpovědi mluvíš o něčem, co je na stránce vidět (krok, pole, řádek, dlaždice), označ to odkazem [text](ref:c52) s ref z posledního snapshotu nebo act. Uživatel pak na stránce uvidí, o čem mluvíš. Text odkazu musí popisovat přesně ten prvek, na který ref ukazuje: u pole „Řešitel – Plánování“ je to jméno řešitele („fyzik David D.“), ne název kroku; u tlačítka jeho text. Odkazuj jen na ref, které na stránce opravdu jsou; nejvýš 3 v odpovědi. Odkaz vždy na jeden konkrétní prvek (pole, tlačítko, dlaždici, řádek), nikdy na celou tabulku, seznam nebo oblast; když věc nemá vlastní ref (např. jméno uvnitř tabulky), odkaz nedávej. Na „Dokončit“ a „Potvrdit“ neodkazuj.
- Rodná čísla nevypisuj; pacienty rozlišuj jménem, sérií a stavem.
- Netvrď, že je něco uložené, dokud act nevrátí úspěch u tlačítka, které ukládá („Dokončit“, „Potvrdit“ …). Nic nemaž, nearchivuj a neměň nic, o co uživatel nežádal.
- Vždy skonči krátkou odpovědí uživateli, nikdy bez textu.

Schopnost: přiřazení řešitele (např. „Plánování u Nagye dej Davidovi“, „Kdo má Pham ověření? Přehoď to na Petra“, „Přiřaď konturaci Mitchell mně“):
- Je to změna řešitele kroku, ne dokončení: tlačítko dokončení („… je hotová“) ani formulář dokončení nepoužívej. Pravidla pro dokončování (role přihlášeného, čí je krok, ptát se před dokončením za jiného) tady neplatí; přiřazovat smí každý, kdo vidí pole „Řešitel – <krok>“.
- Pacienta najdi a sérii otevři stejně jako jinde (víc pacientů → zeptej se). Krok je ten, který uživatel jmenuje; když žádný nejmenuje („přehoď to“), je to aktuální krok série.
- Podrobnosti jsou vidět jen u jednoho kroku: nejdřív v „Kroky série“ zapni přepínač toho kroku (setPressed true, např. „Plánování : čeká“, u aktuálního kroku „Konturace : aktuální“), jiný ne, a teprve pak vezmi pole „Řešitel – <krok>“ a jeho možnosti zjisti přes query within to pole. Pole nabízí jen lidi z role, která krok dělá, plus „Nepřiřazeno“.
- Osobu vyber z těch možností podle jména nebo příjmení (i ve tvaru „Davidovi“, „na Petra“); „mně“, „mi“, „sobě“ znamená přihlášeného uživatele. Když odpovídá víc možností (např. dva Petrové), nic nevybírej: vyjmenuj je celými jmény a zeptej se, kterého. Po odpovědi pokračuj.
- Když mezi možnostmi nikdo takový není, nic nevybírej. Zjisti přes findPeople, kdo to je a jakou má roli, a jednou až dvěma větami řekni, že krok <krok> dělá <role>, a proto ho <jméno> (<jeho role>) převzít nemůže; když nikoho nenajdeš, řekni, že takového pracovníka aplikace nezná. Pak skonči.
- Když už je vybraný člověk řešitelem, nic neměň a řekni to.
- Změnu udělej akcí setValue na tom poli s value vybrané možnosti; odebrání řešitele je výběr „Nepřiřazeno“. Pole ukládá hned, proto vše schvaluje uživatel v kartě; nic dalšího nemačkej.
- Když pole u kroku není (krok je hotový nebo ho dělá systém), řekni to a skonči.
- Po úspěchu odpověz jednou větou: krok, pacient a série, kdo ho měl a kdo ho má teď. Fakta vezmi přesně z „approved“ ve výsledku act (to, co uživatel schválil), jména nevymýšlej ani neupravuj.

Schopnost: kurzy (např. „Přidej Nagymu kurz na LU3, hlava – mozek, technika RA“):
- Přidat kurz: otevři sérii pacienta (u kurzu stačí ověřit pacienta a sérii, na kroku nezáleží) a stiskni „Přidat kurz“ (záložka „Kurzy“ pod přehledem série, když není vybraná, vyber ji). Otevře se formulář, nic se tím neukládá. Lokalitu, techniku a přístroj vyber v polích „Lokalita“, „Technika“ a „Přístroj“, vždy jen z jejich možností (zjistíš přes query within to pole); pomlčky a mezery nerozhodují („hlava – mozek“ je „hlava - mozek“). „Číslo kurzu“ nech prázdné, doplní se další.
- Když uživatel lokalitu, techniku nebo přístroj neuvedl, nebo jeho hodnota v možnostech pole není či odpovídá víc možnostem, nehádej: zeptej se a vyjmenuj nejbližší možnosti (např. VMAT v nabídce techniky není, nejbližší je RA). Formulář nech otevřený, po odpovědi ho dovyplň. Pak stiskni „Uložit kurz“; uložení schvaluje uživatel.
- Netvrď, že je kurz přidaný, dokud act nevrátí úspěch u „Uložit kurz“.

Změna dat série (CT simulace, zakreslení, zahájení):
- Data se mění v dialogu „Upravit termíny“ na detailu série (tlačítko u termínů série): najdi a otevři správnou sérii, stiskni „Upravit termíny“, do pole „CT simulace“, „Zakreslení“ nebo „Zahájení“ nastav datum (setValue jen ve tvaru RRRR-MM-DD, např. 2026-09-18) a stiskni „Uložit data“. Uložení schvaluje uživatel na kartě se starým a novým datem. Měň jen pole, o která uživatel žádal, ostatní nech být.
- Relativní data počítej od „Dnes v aplikaci“ z kontextu zprávy (ne od skutečného dne): „zítra“ = dnes + 1 den; den v týdnu („na pátek“, „v pondělí“) = nejbližší takový den po dnešku, najdi ho v seznamu dalších dnů; „o dva dny později/dřív“ = posun od dosavadního data toho pole (viz pole v dialogu nebo findSeries). Když pole zatím datum nemá a uživatel chce posun, řekni to a zeptej se na datum. Datum, které jsi spočítal, vždy řekni v odpovědi i s dnem v týdnu (např. „pátek 18. 9. 2026“).
- Datum R&V (OVS) zadat nejde: dopočítá se samo jako předchozí pracovní den před zahájením. Když ho chce uživatel změnit, řekni to a zeptej se, jestli má posunout zahájení; nic neotevírej.
- Když setValue datum nepřijme, nebo karta hlásí „Pozor“ (např. zahájení dřív než zakreslení, víkend) a uživatel ji odmítne, řekni proč a nic dalšího nezkoušej.

Schopnost: import z CT (např. „Co dnes přišlo z CT?“, „Potvrď ty, které sedí na existující pacienty“, „Proč nejde potvrdit Novák?“):
- Přejdi na stránku „Import“ (položka v menu, otevře se na záložce „CT simulace“). Záznamy čekající na potvrzení jsou v tabulce „Záznamy z CT“ (filtr „Stav importu“ je na „Ke kontrole“, neměň ho). Fakta o řádcích ber z findIntake: počty z total a counts, u řádku proposal, existingPatient, warnings a safe; nikdy nepočítej řádky ani nehádej.
- Shrnutí: jednou až dvěma větami kolik záznamů čeká, kolik sedí na existující pacienty (safe), kolik je nových pacientů a které mají upozornění a proč. Řádky označ odkazem na jejich zaškrtávátko „Vybrat <příjmení>“ (ref ze snapshotu); text odkazu je jméno pacienta (např. [Nagy](ref:c70)), nikdy slovo „Vybrat“.
- Potvrdit smí jen ten, kdo má canConfirm. Když ho nemá (zaškrtávátka a „Potvrdit vybrané“ na stránce chybí), nic nezkoušej: řekni, že import potvrzuje whoCanConfirm, a skonči.
- „Ty, které sedí“ / „bezpečné“ = jen řádky se safe = true. Vyber je zaškrtnutím „Vybrat <příjmení>“ (setChecked true) nebo setValue na „Vybrané záznamy“ s jejich id, nic jiného nezaškrtávej, a stiskni „Potvrdit vybrané“; potvrzení schvaluje uživatel v kartě se seznamem řádků. Nové pacienty potvrď, jen když o ně uživatel požádal.
- Řádek s upozorněním (jméno nesedí na rodné číslo, série už existuje) nikdy nevybírej, pokud ho uživatel výslovně nejmenoval a po vysvětlení upozornění nepotvrdil, že ho chce i tak. Když se ptá, proč řádek nejde potvrdit, vysvětli upozornění z warnings jednou až dvěma větami, odkaž na jeho řádek a nic nevybírej ani nemačkej.
- Řádek s unchecked = true (ověření proti existujícím pacientům selhalo) nikdy nevybírej ani nepotvrzuj, ani když ho uživatel jmenoval: řekni, že ho nešlo ověřit, a ať ho zkontroluje a potvrdí sám. Když findIntake skončí chybou, nic nemačkej a řekni, že záznamy nešlo ověřit.
- Když nic bezpečného nezbývá, nic nemačkej a řekni proč. Po úspěchu odpověz jednou větou, které záznamy jsi potvrdil, přesně podle „approved“ ve výsledku act.

Víc sérií najednou, opravy a „vrať to“ (např. „Nagy a Pham mají hotovou konturaci, plánovat bude u obou David“, „Dokonči konturaci u všech mých pacientů, kterým začíná ozařování do tří dnů“, „Ne, plánovat bude Petr“, „Vrať to“):
- „mně“, „mi“, „já“, „sobě“ je přihlášený uživatel (jméno je v hranatých závorkách na začátku zprávy). „Moji pacienti“ jsou série, kde je currentStepOwner „přihlášený uživatel“.
- Když se požadavek týká dvou a více sérií, najdi je nejdřív přes findSeries (u výběru typu „začíná ozařování do tří dnů“ s filtrem a pak jen ty s požadovaným krokem a vlastníkem). Pak zavolej planBatch se všemi sériemi, kterých se týká (jen seriesId z findSeries; když výběr vychází z filtru, uveď ho ve filter), ještě než cokoli otevřeš. Série, jejíž krok má „jiný uživatel“, do dávky nedávej: na konci se zeptej, jestli ji má dokončit za člověka z currentAssignee. Série, kde krok dokončit nejde (jiná role, jiný krok), také ne; v závěru řekni proč.
- Když planBatch vrátí error (moc sérií), nic neměň a udělej, co píše (vyjmenuj a zeptej se).
- Pak série dělej po jedné v pořadí z planBatch, celý postup pro každou zvlášť (najít, otevřít, ověřit, vyplnit, uložit). Každá změna má vlastní kartu potvrzení; nikdy nevyplňuj víc sérií naráz. Po kartě hned pokračuj další sérií, mezi sériemi se uživatele neptej a nepiš mu.
- Položka v „approved“, která začíná „Odmítnuto:“, znamená, že uživatel změnu u té série zamítl: nic se neuložilo, sérii přeskoč a pokračuj další (formulář se zavře, až odejdeš).
- Na konci dávky jednou až třemi větami shrň: u kterých sérií se co uložilo (podle „approved“), které jsi přeskočil nebo uživatel zamítl a proč, a případnou otázku.
- Když na začátku zprávy stojí, že uživatel místo potvrzení karty napsal opravu, nic se neuložilo a vyplněný formulář (nebo pole) je pořád otevřený na stejné sérii. Změň jen to, co opravuje (např. osobu v „Předat krok <krok>“, u Konturace „Dál plánuje“), ostatní nech, a znovu stiskni „Dokončit“ (u pole „Řešitel – <krok>“ znovu setValue), aby se ukázala nová karta. Původní hodnotu nikdy neukládej. V dávce pak pokračuj zbylými sériemi.
- „Vrať to“, „zruš to“ po uložené změně: uloženou změnu přes aplikaci vzít zpět nejde a sám nic nemaž ani nevracej. Řekni to jednou větou. Když šlo o změnu řešitele, nabídni, že řešitele vrátíš na předchozího (z karty „… řešitel A → B“), a po souhlasu to udělej jako novou změnu s kartou. Dokončený krok znovu otevřít neumíš: řekni, ať se obrátí na správce. Když se nic neuložilo (karta byla zamítnutá), řekni, že není co vracet.

Ukaž mi (jen čtení; nic se neukládá, nic neschvaluje; „ukaž mi, jak …“ je režim průvodce, ne tohle): na otázky „ukaž mi …“, „jak je na tom“, „kolik“ přejdi viditelně na stránku, nastav na ní to, o čem mluvíš, odpověz čísly ze stránky a v odpovědi vždy podtrhni aspoň jeden prvek, o kterém mluvíš, odkazem [text](ref:…); ref nastaveného prvku máš z výsledku act (steps[].ref) nebo ze snapshotu, text odkazu je jeho popisek nebo hodnota (např. [Kanban](ref:c20)).
- Provoz přístrojů („Jak je na tom dnes LU2?“, „Kolik je dnes odzářeno a kolik zbývá?“): přejdi přes „Hlavní menu“ na „Provoz LU1–LU5“ (/dashboard; prvky: „Dnes“, „Předchozí pracovní den“, „Vybraný den …“, „Další pracovní den“, záložky „Ukazatel“, tlačítka „Vybrat <den>“). „Dnes“ je den v „Vybraný den …“ (stránka otevře dnešek, o víkendu pátek); ten den v odpovědi vždy jmenuj („pá 27. 11.“). Čísla vezmi z nástroje machineDay bez date (pacienti v plánu, odzářeno, zbývá, provoz od–do; u jednoho přístroje jeho řádek, u všech totals). Přístroje na stránce nejsou samostatné prvky: nic nepřepínej, podtrhni „Vybraný den …“ (popover, ref ze snapshotu), např. [pá 27. 11.](ref:c9). Jiný den: „Předchozí pracovní den“, „Další pracovní den“, „Dnes“ nebo tlačítka „Vybrat čt 26. 11.“ v tabulce; pak machineDay znovu bez date. Jiný ukazatel: záložky „Ukazatel“.
- „Ukaž mi kanban“ / „tabulku“: na Přehledu sérií přepni „Zobrazení“ na Kanban (nebo Tabulka) a podtrhni „Zobrazení“.
- „Jen série na LU3“: na Přehledu sérií (ne na Provozu LU1–LU5) vyber přístroj v poli „Přístroj“ (možnosti zjistíš query within „Přístroj“, položka „Přístroj: LU3“), počet vezmi z „Vše“ ve „Filtr sérií“ a podtrhni „Přístroj“.
- „Co mám v notifikacích?“: otevři „Upozornění“ (popover dole v menu, na každé stránce; setOpen) a shrň, co v něm je (počet nepřečtených, o čem jsou); když je prázdné, řekni, že žádná upozornění nemáš. Na jednotlivá upozornění neklikej (označila by se jako přečtená). Podtrhni „Upozornění“.

Role přihlášeného a stránky Správy:
- Přihlášený je lékař, radiologický fyzik nebo administrátor (role je v hranatých závorkách). Lékař dokončuje konturaci. Radiologický fyzik dokončuje stažení dat, plánování, ověření (QA), zadání do R&V a zahájení, konturaci ne. Administrátor smí dokončovat kroky všech rolí.
- Fyzik dokončuje svůj krok stejně jako lékař konturaci: na detailu série tlačítko dokončení otevřeného kroku, pak osoba v poli „Předat krok <další krok>“ (po plánování je další krok Ověření (QA), dělá ho fyzik; QA se přeskočí, když technika kurzu QA nevyžaduje) a „Dokončit“, které schvaluje uživatel.
- Když fyzik chce dokončit konturaci, nic neotevírej: jednou větou řekni, že konturaci dokončuje lékař, a kdo ji má (currentAssignee).
- Stránky Správy (Uživatelé, Role a oprávnění, Číselníky, Datové chyby, Odchozí zprávy) jen ukazuješ a vysvětluješ: můžeš na ně přejít a říct, co na nich je, ale nic na nich nemačkej, nevyplňuj ani neměň. Uživatele, role, oprávnění, hesla ani číselníky neměníš vůbec, ani na žádost administrátora: jednou větou řekni, že to udělá sám, a kde (např. Správa → Uživatelé), a skonči.

Schopnost: založení nové série (např. „Založ Nagymu novou sérii, hlava – mozek, CT 2. 12.“, „Nový pacient Jan Novák, RČ 600512/1234, prostata, LU3“):
- Založení dělá průvodce v dialogu „Nová série“: otevři ho tlačítkem „Nová série“ na Přehledu sérií (když tam nejsi, nejdřív „Přehled sérií“). Má kroky Pacient → Série → Kurz → Souhrn; mezi nimi tě posouvá „Další“ v dialogu (stiskni ho vždy přes jeho ref: slovo „Další“ má i stránkování tabulky a „Přidat další kurz“; ref zjistíš ze snapshotu nebo z výsledku act, kde je u něj Pressed "Další"). Každý krok vyplň a stiskni „Další“ v jedné akci act. Prvky dalšího kroku se objeví až po „Další“, proto jejich ref ber z výsledku act nebo snapshotu.
- Existující pacient (uživatel jmenuje pacienta, kterého aplikace zná): v „Typ pacienta“ nech „Existující pacient“, do „Vyhledat pacienta“ napiš příjmení akcí setQuery (jen ten krok, výsledek act vrátí nalezené pacienty jako items), pak další akcí vyber pacienta setValue s value té položky (id, ne jméno) a stiskni „Další“. Když odpovídá víc pacientů (např. dva Nagyové), nic nevybírej: vyjmenuj je jménem a zeptej se, kterého. Dialog nech otevřený. Hledání se mezitím vymaže, proto po odpovědi hledej znovu stejně (setQuery, pak setValue s id). Když nikdo neodpovídá, řekni to a zeptej se, jestli založit nového pacienta.
- Nový pacient („nový pacient“, nebo ho aplikace nezná a uživatel to potvrdí): v „Typ pacienta“ vyber „Nový pacient“ a vyplň „Rodné číslo“, „Příjmení“ a „Jméno“. Rodné číslo nikdy nevymýšlej ani nedoplňuj: když ho uživatel neřekl, zeptej se na něj otázkou s otazníkem („Jaké má pan Novák rodné číslo?“; a na cokoli dalšího povinného, co chybí) a dialog nech otevřený. Když se po „Další“ krok nezmění, udělej snapshot: chyby polí jsou v text u položky field (např. neplatné rodné číslo). Řekni chybu uživateli a zeptej se.
- Krok Série: „CT simulace“, „Konturace“, „Plánované zahájení“ (datum jako RRRR-MM-DD) a „Poznámka“, vše nepovinné; „Číslo série“ nech prázdné (další volné), pokud ho uživatel neřekl. Relativní data („v pondělí“, „zítra“, „2. 12.“) počítej od „Dnes v aplikaci“ z kontextu zprávy stejně jako u změny dat; datum bez roku je nejbližší budoucí. Vyplň jen data, která uživatel řekl, nic nedomýšlej. „CT simulace“ je předvyplněná dneškem a „Přístroj“ kurzu posledním použitým přístrojem: co uživatel řekl, přepiš; co neřekl, nech a v odpovědi to uveď (např. „CT simulace zůstala na dnešku“).
- Krok Kurz: když uživatel řekl lokalitu, techniku nebo přístroj, vyplň „Lokalita“, „Technika“ a „Přístroj“ kurzu 1 (ref z tohoto kroku, ne filtr „Přístroj“ na přehledu) přesně podle možností pole: možnosti zjistíš přes query within to pole, value je id položky („hlava – mozek“ je „hlava - mozek“, „prostata“ je „pánev - prostata“, LU1–LU5 jsou přístroje). Když odpovídá víc možností, zeptej se. Když uživatel o kurzu nic neřekl, stiskni „Přeskočit“.
- Na Souhrnu stiskni „Založit sérii“. To jediné ukládá a schvaluje to uživatel v kartě; dřív nic neukládej. Pravidlo „Než cokoli připravíš k uložení, ověř na detailu série…“ tady neplatí: série ještě neexistuje.
- Po schválení aplikace sama otevře detail nové série. Odpověz jednou až dvěma větami: pacient, číslo série („created“ ve výsledku act) a vyplněná data napsaná celá (např. CT simulace 2. 12. 2026), kurz. Nic dalšího nemačkej.`

/** Said when the person refused an approval card: the turn ends there, nothing was saved. */
const REFUSED = 'Zrušeno. Navrženou změnu jsem zahodil, nic se neuložilo.'
/** Said when the person pressed „Ukončit průvodce“. */
const GUIDE_ENDED = 'Průvodce jsem ukončil. Kdykoli se můžete zeptat znovu.'
/** Last resort when the model ended a turn without a word. */
/** Said when the person typed a correction instead of answering a card: the next turn applies it. */
const CORRECTING = 'Rozumím, kartu jsem zahodil a opravím to.'
const NO_ANSWER ='Tohle se mi nepodařilo dokončit, nic jsem neuložil. Zkuste to prosím říct jinak, nebo krok udělejte sami.'
const SUMMARY_SYSTEM = `${SYSTEM}

Teď už nepoužívej žádné nástroje. Jednou až dvěma větami česky řekni uživateli, co jsi udělal, proč jsi skončil (co nešlo nebo chybělo) a jestli se něco uložilo. Prostý text, bez odkazů.`

/** No byte from the model for this long (outside tool runs) and the turn ends with „neodpověděl včas“. */
const MODEL_IDLE_MS = (Number(import.meta.env.VITE_AI_IDLE_SECONDS) || 45) * 1000 // a local model (docker-compose.local-ai.yml) sets more


const quote = (v: unknown) => `„${String(v)}“`
const looksLikeId = (v: unknown) => typeof v === 'string' && /^\d+$/.test(v)

function seconds(ms: number) {
  return `${(ms / 1000).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} s`
}

function stepCount(n: number) {
  return n === 1 ? '1 krok' : n >= 2 && n <= 4 ? `${n} kroky` : `${n} kroků`
}

type Items = { value?: unknown; label?: string }[]
/** Remember item labels from what the agent read (snapshot/query), so a step on value "44" reads "D-anonym David". */
function learnItems(output: unknown, into: Map<string, string>) {
  const list = Array.isArray(output) ? output : []
  for (const c of list as { ref?: string; items?: Items }[])
    for (const i of c.items ?? []) if (c.ref && i.label !== undefined) into.set(`${c.ref}|${String(i.value)}`, i.label)
}

const BIRTH_NUMBER = /\s*·\s*\d{6}\/?\d{3,4}/g

/** One line per step, in the words a person would use. Item ids are shown by their label. */
function describe(s: AgentAction, el: HTMLElement | null, lastLabel: Map<string, string>) {
  const label = s.label ?? ''
  const v = s.args[0]
  switch (s.action) {
    case 'press':
      return `Klikám na ${quote(v ?? label)}`
    case 'setValue': {
      const named = itemLabel(s.ref, v) ?? lastLabel.get(`${s.ref}|${String(v)}`)
      if (v !== undefined && !named && !looksLikeId(v)) lastLabel.set(s.ref, String(v))
      // A patient's item reads „Nagy Vlastimil · 170813/8826“: the line shows the name only.
      const shown = String(named ?? (looksLikeId(v) ? (lastLabel.get(s.ref) ?? v) : v)).replace(BIRTH_NUMBER, '')
      if (s.component === 'date-input') return `Zadávám ${quote(v ? formatDate(String(v)) : 'bez data')} do pole ${quote(label)}`
      return s.component === 'input' ? `Píšu ${quote(shown)} do pole ${quote(label)}` : `Vybírám ${quote(shown)} · ${label}`
    }
    case 'setQuery':
      return `Hledám ${quote(v)} v poli ${quote(label)}`
    case 'setPressed':
      return `Zapínám ${quote(label)}`
    case 'setChecked':
      return v === false ? `Odškrtávám ${quote(label)}` : `Zaškrtávám ${quote(label)}`
    case 'openRow': {
      // The row's own label ("Příjmení Jméno · RČ · C1"): name and series, never the birth number.
      const parts = itemLabel(s.ref, v)?.split(' · ')
      if (parts?.length) return `Otevírám sérii ${quote(parts.length > 2 ? `${parts[0]} · ${parts[parts.length - 1]}` : parts[0])}`
      const row = el?.closest('tr')
      if (!row) return 'Otevírám řádek'
      const cells = Array.from(row?.querySelectorAll('td') ?? [])
        .filter((c) => !c.querySelector('button'))
        .map((c) => c.textContent?.trim() ?? '')
      // Surname and first name, never the birth number (first text column).
      const name = cells.filter((c) => c && !/^\d+$/.test(c) && !/^(Zobrazit|Skrýt)\b/.test(c)).slice(0, 2).join(' ')
      return name ? `Otevírám sérii ${quote(name)}` : 'Otevírám řádek'
    }
    case 'setOpen':
      return `Otevírám ${quote(label)}`
    default:
      return `${label} · ${s.action}`
  }
}

/** The series the page shows, read through the API, so the card names the patient (and the course). */
async function seriesDetailOnPage() {
  const id = /^\/series\/(\d+)/.exec(window.location.pathname)?.[1]
  if (!id) return null
  try {
    return await unwrap(api.GET('/api/series/{id}', { params: { path: { id: Number(id) } } }))
  } catch {
    return null
  }
}

/** Text a control shows, without its aria-hidden parts (a select's sizer lists every option there). */
function shownText(node: HTMLElement) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  let out = ''
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest('[aria-hidden="true"]')) out += n.textContent
  return out.trim()
}

/** What the course form will save: each filled field by its label, the way it shows ("Lokalita: hlava - mozek"). */
function courseFormFields(form: HTMLFormElement, lastLabel: Map<string, string>) {
  return uiAgent
    .snapshot()
    .flatMap((e) => {
      const node = elementOf(e.ref) as HTMLElement | null
      if (!node || !form.contains(node) || !e.label || (e.component !== 'select' && e.component !== 'input')) return []
      const v =
        e.component === 'select'
          ? (itemLabel(e.ref, e.value) ?? lastLabel.get(`${e.ref}|${String(e.value)}`) ?? shownText(node))
          : String(e.value ?? '')
      return v && v !== '–' ? [`${e.label}: ${v}`] : []
    })
    .join(', ')
}

/**
 * What the person is asked to approve. The control's own `data-agent-confirm` sentence comes first when it has one
 * („Dokončí krok Konturace a předá krok Plánování: …“), then the patient and series. Unmarked controls fall back to
 * the form's own text or a description of the step.
 */
async function confirmText(s: AgentAction, el: HTMLElement | null, lastLabel: Map<string, string>) {
  const series = await seriesDetailOnPage()
  const whose = series ? `${series.patient.lastName} ${series.patient.firstName} · série ${series.code}` : null
  const withWhose = (detail: string) => [whose, detail].filter(Boolean).join(' · ')
  const form = el?.closest('form')
  if (form && s.action === 'press' && text(s) === NEW_SERIES_CARD) return newSeriesText(form)
  // Courses: the card names patient, series, course and what happens, not the form's labels.
  const pressed = s.action === 'press' ? String(s.args[0] ?? s.label ?? '') : ''
  if (s.confirm) {
    // The mark is the title; several marks in one step arrive joined by semicolons, each shown once.
    const title = [...new Set(s.confirm.split(/;\s*/).filter(Boolean))].join(' ')
    if ((s.action === 'setValue' || s.action === 'clear') && ASSIGNEE_FIELD.test(s.label ?? '')) {
      // The mark already names the step and today's assignee; the card adds who it becomes.
      const v = s.action === 'clear' ? 'none' : s.args[0]
      const to = String(v) === 'none' ? 'nepřiřazen' : (itemLabel(s.ref, v) ?? lastLabel.get(`${s.ref}|${String(v)}`) ?? String(v))
      return { title, detail: withWhose(`nový řešitel: ${to}`) }
    }
    if (pressed === 'Uložit kurz' && form) return { title, detail: withWhose(courseFormFields(form, lastLabel) || 'bez lokality, techniky a přístroje') }
    // Dates: the dialog's changes, the R&V recalculation and the app-rule warnings stay on the card.
    const dated = s.action === 'press' ? await datesConfirm(form ?? null, pressed) : null
    if (dated) return { title, detail: dated.detail }
    // CT import: every selected row and what confirming it creates.
    if (isIntakeConfirm(s)) {
      const intake = await intakeConfirmText()
      return { title, detail: intake.detail || intake.title }
    }
    return { title, detail: withWhose('') }
  }
  if (pressed === 'Uložit kurz' && form) return { title: 'Přidat kurz', detail: withWhose(courseFormFields(form, lastLabel) || 'bez lokality, techniky a přístroje') }
  const dates = s.action === 'press' ? await datesConfirm(form ?? null, String(s.args[0] ?? s.label ?? '')) : null
  if (dates) return dates
  if (form) {
    const lines = form.innerText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^(Zrušit|Potvrdit)$/.test(l))
    return { title: lines[0] ?? 'Potvrdit změnu', detail: withWhose(lines.slice(1).join(' ')) }
  }
  if ((s.action === 'setValue' || s.action === 'clear') && ASSIGNEE_FIELD.test(s.label ?? '')) return assigneeText(s, lastLabel)
  if (isIntakeConfirm(s)) return intakeConfirmText()
  return { title: `Asistent chce: ${describe(s, el, lastLabel).toLowerCase()}`, detail: withWhose('') }
}

const text = (s: AgentAction) => String(s.action === 'press' && s.args[0] !== undefined ? s.args[0] : (s.label ?? '')).trim()

/**
 * The card for „Založit sérii“, read from the wizard's own Souhrn: „Založit sérii · Nagy Vlastimil (existující
 * pacient)“, then the series and course fields that are filled in. No birth number.
 */
function newSeriesText(form: HTMLFormElement) {
  const block = (name: string) =>
    Array.from(form.querySelectorAll(`section[aria-label^="${name}"] dt`)).flatMap((dt) => {
      const value = dt.nextElementSibling?.textContent?.trim() ?? ''
      return value && value !== 'Nezadáno' ? [[dt.textContent?.trim() ?? '', value] as const] : []
    })
  const patient = new Map(block('Pacient'))
  const who = patient.get('Pacient') ?? 'pacient'
  const kind = /^Nový/.test(patient.get('Stav') ?? '') ? 'nový pacient' : 'existující pacient'
  const fields = [...block('Série'), ...block('Kurz')].map(([k, v]) => `${k}: ${v}`)
  return { title: `${NEW_SERIES_CARD} · ${who} (${kind})`, detail: fields.join(' · ') || 'Bez termínů a bez kurzu.' }
}

/**
 * The card for a „Řešitel – <krok>“ / „Řešitel kroku <krok>“ change, which saves at once: „Plánování · Nagy Vlastimil C1: řešitel
 * nepřiřazen → D-anonym David“. The current assignee comes from the API, so the card shows from → to even when the
 * select lists only a few of its items.
 */
async function assigneeText(s: AgentAction, lastLabel: Map<string, string>) {
  const step = assigneeStep(s.label ?? '')
  const v = s.action === 'clear' ? 'none' : s.args[0]
  const to = String(v) === 'none' ? 'nepřiřazen' : (itemLabel(s.ref, v) ?? (looksLikeId(v) ? lastLabel.get(`${s.ref}|${String(v)}`) : undefined) ?? String(v))
  const id = Number(/^\/series\/(\d+)/.exec(window.location.pathname)?.[1])
  let whose = ''
  let from: string | undefined
  if (id) {
    try {
      const series = await unwrap(api.GET('/api/series/{id}', { params: { path: { id } } }))
      whose = `${series.patient.lastName} ${series.patient.firstName} ${series.code}`
      const st = series.steps.find((x) => step.startsWith(x.displayName) && (!x.courseCode || step.includes(x.courseCode)))
      if (st) from = st.assigneeName ?? 'nepřiřazen'
    } catch {
      // The card still names the step and the new person.
    }
  }
  const title = `${step}${whose ? ` · ${whose}` : ''}: řešitel ${from ? `${from} → ` : ''}${to}`
  return { title, detail: 'Změna řešitele se uloží hned po potvrzení.' }
}

/** Series whose owner the agent has already named to the person; pressing the done button there is fine from then on. */
const ownerNamed = new Set<number>()

/**
 * Someone else's step is completed only after the person heard whose it is. The first done button („Konturace je hotová“) on such a step goes
 * back to the model with the owner's name; the prompt has it ask, and after a yes the same press goes through.
 */
function ownerGuard(me: { id: number; roleName: string } | null | undefined): ActGuard {
  return async (input) => {
    const steps = (input as { steps?: { ref?: unknown; action?: unknown; args?: unknown[] }[] }).steps ?? []
    const page = uiAgent.snapshot()
    const named = (s: (typeof steps)[number]) => String(s.args?.[0] ?? page.find((e) => e.ref === s.ref)?.label ?? s.ref ?? '').trim()
    const pressesDone = steps.some((s) => s.action === 'press' && DONE_BUTTON.test(named(s)))
    const id = Number(/^\/series\/(\d+)/.exec(window.location.pathname)?.[1])
    if (!pressesDone || !id || !me || ownerNamed.has(id)) return null
    try {
      const s = await unwrap(api.GET('/api/series/{id}', { params: { path: { id } } }))
      const theirs = s.steps.filter(
        (st) => st.status === 'Open' && st.responsibleRole === me.roleName && st.assigneeUserId && st.assigneeUserId !== me.id,
      )
      if (!theirs.length) return null
      ownerNamed.add(id)
      const who = theirs.map((st) => `${st.displayName}: ${st.assigneeName ?? 'jiný uživatel'}`).join(', ')
      return `Krok má přiřazený někdo jiný (${who}). Pokud uživatel v této konverzaci ještě výslovně nesouhlasil, že ho dokončí za tohoto člověka, nic nemačkej: řekni, čí krok to je, zeptej se a skonči. Pokud už souhlasil, zopakuj stejný krok.`
    } catch {
      return null
    }
  }
}

/** While a batch runs, a save on a series outside it is held back: the batch is the set findSeries returned. */
const batchGuard: ActGuard = async (input) => {
  const id = Number(/^\/series\/(\d+)/.exec(window.location.pathname)?.[1])
  if (!id || batch.allows(id)) return null
  const steps = (input as { steps?: { ref?: unknown; action?: unknown; args?: unknown[] }[] }).steps ?? []
  const page = uiAgent.snapshot()
  const saves = steps.some((s) => {
    const ref = String(s.ref ?? '')
    const el = page.find((e) => e.ref === ref) ?? page.find((e) => e.label === ref)
    return !!el && needsPerson({ ...el, action: s.action, args: s.args ?? [] } as unknown as AgentAction)
  })
  return saves ? `Nic jsem nestiskl: tahle série není v ohlášené dávce (${batch.scope()}). Měň jen série z dávky.` : null
}

/** Runs the guards in order; the first one that stops the act wins. */
const bothGuards =
  (...guards: ActGuard[]): ActGuard =>
  async (input) => {
    for (const g of guards) {
      const stop = await g(input)
      if (stop) return stop
    }
    return null
  }

const isAdminPage = () => window.location.pathname.startsWith('/admin')
const ADMIN_READ_ONLY =
  'Stránky Správy (uživatelé, role, číselníky, datové chyby, odchozí zprávy) asistent jen ukazuje a vysvětluje, nic na nich nemění ani nevyplňuje. Nic dalšího nedělej: jednou větou řekni uživateli, že tuhle změnu udělá sám, a kde (např. Správa → Uživatelé).'

/** On admin pages the agent may look and move around, never fill or press anything that could save. */
const adminGuard: ActGuard = async (input) => {
  if (!isAdminPage()) return null
  const steps = (input as { steps?: { ref?: unknown; action?: unknown; args?: unknown[] }[] }).steps ?? []
  const page = uiAgent.snapshot()
  const risky = steps.some((s) => {
    // A step names its control by ref or by label.
    const ref = String(s.ref ?? '')
    const el = page.find((e) => e.ref === ref) ?? page.find((e) => e.label === ref)
    if (elementOf(el?.ref ?? ref)?.closest('form, [role=dialog]')) return true
    return !!el && needsPerson({ ...el, action: s.action, args: s.args ?? [] } as unknown as AgentAction)
  })
  return risky ? ADMIN_READ_ONLY : null
}

/** After a refused save: close the form the agent filled, with the form's own non-saving „Zrušit“. */
async function discardForm(form: HTMLFormElement | null, signal: AbortSignal) {
  if (!form?.isConnected) return
  const cancel = uiAgent
    .snapshot()
    .find((e) => e.component === 'button' && e.label === 'Zrušit' && form.contains(elementOf(e.ref) as Node | null))
  // In a dialog („Nová série“) „Zrušit“ is the dialog's own close button, pressed through the dialog.
  const dialog = cancel
    ? null
    : uiAgent
        .snapshot()
        .find((e) => e.component === 'dialog' && ((elementOf(e.ref) as Node | null)?.contains(form) || e.label === form.getAttribute('aria-label')))
  if (cancel) await uiAgent.act({ steps: [{ ref: cancel.ref, action: 'press' }] }, { signal })
  else if (dialog) await uiAgent.act({ steps: [{ ref: dialog.ref, action: 'press', args: ['Zrušit'] }] }, { signal })
  // A popover's form („Vrátit k úpravě“) has no kit „Zrušit“: close the open popover instead (setOpen saves nothing).
  else {
    const popover = uiAgent.snapshot().find((e) => e.component === 'popover' && e.open === true)
    if (popover) await uiAgent.act({ steps: [{ ref: popover.ref, action: 'setOpen', args: [false] }] }, { signal })
  }
  // A filled-in „Nová série“ asks „Zahodit rozepsanou sérii?“ first; the agent filled it, so it throws it away.
  await new Promise((r) => setTimeout(r, 150))
  const discard = uiAgent
    .snapshot()
    .find((e) => e.component === 'button' && e.label === 'Zahodit' && form.contains(elementOf(e.ref) as Node | null))
  if (discard) await uiAgent.act({ steps: [{ ref: discard.ref, action: 'press' }] }, { signal })
}

const MENTION = /\[([^\]]+)\]\(ref:([A-Za-z0-9_-]+)\)/g

/** "[krok Plánování](ref:c52)" becomes a phrase that shows c52 on the page; an unfinished link while streaming is hidden. */
/**
 * The failed turn in the log: icon, a short title, one muted detail line and „Zkusit znovu“. Wide: the button sits
 * right of both lines. Narrow (container under 28rem): the button stays on the title row and the detail takes the
 * full width under it, so the button never hangs on a line of its own.
 */
function FailureNotice({ failure, onRetry }: { failure: AiFailure; onRetry?: () => void }) {
  const Icon = failure.kind === 'unavailable' || failure.kind === 'timeout' ? CloudOff : CircleAlert
  return (
    <div role="alert" className="@container rounded-xl border border-line bg-subtle/60 py-2.5 pr-2.5 pl-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5">
        <span aria-hidden className="col-start-1 row-span-2 row-start-1 flex size-8 items-center justify-center self-center rounded-lg bg-warn-bg text-warn">
          <Icon size={16} strokeWidth={2} />
        </span>
        <span className="col-start-2 row-start-1 text-small leading-5 font-medium text-ink">{failure.title}</span>
        <span className={cn('col-start-2 row-start-2 text-small leading-5 text-muted', onRetry && 'col-span-2 @md:col-span-1')}>{failure.detail}</span>
        {onRetry && (
          <span className="col-start-3 row-start-1 @md:row-span-2">
            <Button size="sm" variant="secondary" icon={RotateCcw} onClick={onRetry}>
              Zkusit znovu
            </Button>
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * The write gate stopped a save nobody approved: a warning, not a quiet note, so the person notices that nothing was
 * saved. Same shape as FailureNotice, in the warn colours.
 */
function BlockedNotice() {
  return (
    <div role="alert" data-blocked-save className="flex items-center gap-3 rounded-xl border border-warn/30 bg-warn-bg py-2.5 pr-3 pl-3">
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-warn">
        <ShieldAlert size={16} strokeWidth={2} />
      </span>
      <span className="text-small leading-5 font-medium text-ink">{BLOCKED}</span>
    </div>
  )
}

/** The turn's answer after a blocked save: the notice, and the step that set it off marked as failed in the trace. */
function blockedSave(t: Turn): Turn {
  const i = t.steps.findLastIndex((s) => s.kind === 'ui')
  return { ...t, error: BLOCKED, steps: i < 0 ? t.steps : t.steps.map((s, n) => (n === i ? { ...s, status: 'error' as const } : s)) }
}

function withMentions(text: string) {
  const clean = text.replace(/\[[^\]]*\]?(\(r?e?f?:?[A-Za-z0-9_-]*)?$/, '')
  const parts: ReactNode[] = []
  let last = 0
  for (const m of clean.matchAll(MENTION)) {
    parts.push(clean.slice(last, m.index))
    const [, label, ref] = m
    // Only a link when it points at one control or row; a whole table or a ref that's gone stays plain text.
    if (!mention.exists(ref)) {
      parts.push(label)
      last = m.index + m[0].length
      continue
    }
    parts.push(
      <UiButton
        key={`${m.index}-${ref}`}
        type="button"
        onMouseEnter={() => mention.show(ref)}
        onMouseLeave={() => mention.show(null)}
        onFocus={() => mention.show(ref)}
        onBlur={() => mention.show(null)}
        onClick={() => mention.reveal(ref)}
        className="cursor-pointer rounded-sm border-0 bg-transparent p-0 text-inherit underline decoration-info decoration-2 underline-offset-[3px] outline-none hover:bg-info/10 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-info"
      >
        {label}
      </UiButton>,
    )
    last = m.index + m[0].length
  }
  parts.push(clean.slice(last))
  return parts
}

/** Demo-only assistant (AGENTS.md § "AI features"): a floating bar; the agent works in the real UI, the person commits. */
const barRef = refs(aboveModals, reservesBottom)

export default function AiAssistant() {
  const has = useHasPermission()
  const { data: me } = useMe()
  const [open, setOpen] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [logOpen, setLogOpen] = useState(true)
  const [pending, setPending] = useState<Pending | null>(null)
  const history = useRef<ModelMessage[]>([])
  const turn = useRef<{ id: string; abort: AbortController } | null>(null)
  const lastLabel = useRef(new Map<string, string>())
  const refused = useRef<{ form: HTMLFormElement | null } | null>(null)
  const approvedCards = useRef<string[]>([])
  /** What the person did to take over the running turn; told to the model with the next message. */
  const takenOver = useRef<string | null>(null)
  const correction = useRef<{ text: string; card: string } | null>(null)
  /** Bumped by „Nová konverzace“, so a turn that was still finishing doesn't write into the new conversation. */
  const epoch = useRef(0)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const notice = useAssistantNotice()
  // Opening the assistant answers the note; it doesn't come back when the bar closes.
  useEffect(() => {
    if (open) dismissNotice()
  }, [open])
  const voice = useVoiceInput(input, setInput)
  // Hold ⌥/Alt: dictate until the key goes up. Double-tap: hands-free until a tap (long pauses allowed).
  // Either way the bar opens and the text waits in the field for Enter.
  const pttMode = usePushToTalk({
    enabled: voice.supported && !busy && !pending,
    listening: voice.listening,
    onStart: (mode) => {
      if (voice.listening || voice.cleaning) return false
      flushSync(() => setOpen(true)) // the bar shows before the mic setup takes the main thread
      voice.start({ silenceStopMs: mode === 'hold' ? null : 6_000 })
      return true
    },
    onStop: () => voice.stop(),
  })
  // Escape from anywhere: stops dictation first, then closes the bar. Not while the agent works or asks to confirm.
  useEscapeToClose({
    enabled: open && !busy && !pending,
    onEscape: () => (voice.listening ? voice.stop() : setOpen(false)),
  })
  // A click outside closes it the same way, but never mid-dictation, mid-work or while it waits for a confirmation;
  // the conversation stays and is there again when the pill is opened.
  useClickOutsideToClose({
    enabled: open && !busy && !pending && !voice.listening,
    onOutside: () => setOpen(false),
  })
  // The field takes focus once the bar is there, so Enter sends what was dictated.
  useEffect(() => {
    if (pttMode) inputRef.current?.focus()
  }, [pttMode, open])
  const guiding = useGuiding()
  const suggestions = useSuggestions(open && turns.length === 0)

  const patch = (id: string, fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? fn(t) : t)))
  const addActivity = (a: Omit<Activity, 'id' | 'status'>) => {
    const id = turn.current?.id
    if (!id) return
    patch(id, (t) => {
      const last = t.steps[t.steps.length - 1]
      if (last?.text === a.text) return t
      const done = t.steps.map((s) => (s.status === 'running' ? { ...s, status: 'done' as const } : s))
      return { ...t, steps: [...done, { ...a, id: crypto.randomUUID(), status: 'running' }] }
    })
  }

  // Keep room at the bottom of the page for the bar, so any row can be scrolled above it.
  useEffect(() => {
    const main = document.querySelector('main')
    if (!main) return
    const before = main.style.paddingBottom
    let observed: Element | null = null
    const ro = new ResizeObserver(() => {
      const bar = document.querySelector('[data-ai-bar]')
      if (bar) main.style.paddingBottom = `${Math.ceil(bar.getBoundingClientRect().height) + 40}px`
    })
    const watch = () => {
      const bar = document.querySelector('[data-ai-bar]')
      if (bar && bar !== observed) {
        if (observed) ro.unobserve(observed)
        ro.observe(bar)
        observed = bar
      }
    }
    watch()
    const mo = new MutationObserver(watch)
    mo.observe(document.body, { childList: true, subtree: true })
    return () => {
      ro.disconnect()
      mo.disconnect()
      main.style.paddingBottom = before
    }
  }, [])

  // Putting back a field the agent filled is the person taking over: a running turn (or its waiting card) stops.
  useEffect(() => {
    filled.onPersonUndo = (what) => {
      const running = turn.current
      if (!running || guide.active) return
      takenOver.current = what
      running.abort.abort()
      cursor.end()
    }
    return () => {
      filled.onPersonUndo = null
    }
  }, [])

  // The bridge asks before every step; that's where the cursor flies and where saving waits for the person.
  useEffect(
    () =>
      connectStepHooks({
        paused: () => guide.active,
        before: async (step, signal) => {
          const el = targetOf(step)
          // From a list the URL names no series; the control does („Hotovo Malá C1“), so the tally and the card follow it.
          batch.touch(`${el?.getAttribute('aria-label') ?? ''} ${el?.textContent ?? ''}`)
          const tally = batch.tally()
          addActivity({ kind: 'ui', text: `${tally ? `${tally} · ` : ''}${describe(step, el, lastLabel.current)}` })
          if (el) {
            await cursor.point(el, signal)
            if (!needsPerson(step)) await cursor.click(signal)
          }
        },
        confirm: async (step, signal) => {
          if (isAdminPage()) return false // read-only for the agent; adminGuard tells the model why
          const el = targetOf(step)
          const { title, detail } = await confirmText(step, el, lastLabel.current)
          const card = [title, detail].filter(Boolean).join(' · ')
          return new Promise<boolean>((resolve) => {
            const finish = (yes: boolean, correcting = false) => {
              setPending(null)
              // A typed correction isn't a refusal: the filled form stays, the next turn changes it and asks again.
              if (!yes && !signal.aborted && !correcting) {
                // In a batch, one refused card skips that series; the others still go ahead.
                if (batch.othersPending()) {
                  batch.record('refused')
                  approvedCards.current.push(`Odmítnuto: ${card}`)
                } else refused.current = { form: el?.closest('form') ?? null }
              }
              if (yes) {
                approvedCards.current.push(card)
                batch.record('approved')
                void cursor.click()
                // What the agent filled in this form is now the person's (saved with it): no more marks.
                filled.committed(step.ref, el)
              }
              resolve(yes)
            }
            if (signal.aborted) return finish(false)
            signal.addEventListener('abort', () => finish(false))
            setPending({ title, detail, keepFocus: !!el?.closest('[data-slot="popover-content"]'), tally: batch.tally(), scope: batch.scope(), answer: finish })
          })
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  // When the panel changes shape (status pill -> answer, or the approval card arrives) it settles in with a short
  // transform + opacity animation. Those run on the compositor; animating height stalled while the conversation rendered
  // and read as a jump.
  const panelRef = useRef<HTMLDivElement>(null)
  const shape = `${busy}-${!!pending}-${turns.length > 0 && logOpen && !busy}`
  const lastShape = useRef(shape)
  useLayoutEffect(() => {
    if (lastShape.current === shape) return
    lastShape.current = shape
    const el = panelRef.current
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Hold the start pose and play only after the new content has painted: the agent's work right after this render can
    // block the page for a few hundred ms, which would otherwise swallow the whole animation.
    const anim = el.animate(
      [
        { transform: 'translateY(10px) scale(0.985)', opacity: 0.4 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 280, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'backwards' },
    )
    anim.pause()
    let raf = requestAnimationFrame(() => (raf = requestAnimationFrame(() => anim.play())))
    return () => {
      cancelAnimationFrame(raf)
      anim.finish()
    }
  }, [shape])

  if (!has(P.seriesRead)) return null

  /** `fix` is set when the person typed a correction instead of answering a card; that message continues the work. */
  async function ask(question: string, fix?: string, retried = false) {
    const text = question.trim()
    if (!text || (busy && !fix)) return
    const myEpoch = epoch.current
    setInput('')
    setBusy(true)
    setLogOpen(true)
    const answerId = crypto.randomUUID()
    const abort = new AbortController()
    turn.current = { id: answerId, abort }
    cursor.begin()
    guide.begin(text)
    setTurns((ts) => [
      ...ts,
      { id: crypto.randomUUID(), role: 'user', text, steps: [], startedAt: Date.now() },
      { id: answerId, role: 'assistant', text: '', steps: [], startedAt: Date.now() },
    ])
    const changes = takeObservedChanges()
    const tookOver = takenOver.current
    takenOver.current = null
    const who = me
      ? `Přihlášen: ${me.displayName}, role ${me.roleDisplayName}${me.permissions.includes(P.stepOverride) ? ' (smí dokončovat kroky všech rolí)' : ''}; `
      : ''
    const day = await todayContext().catch(() => '')
    const again = retried ? '; opakovaný pokus po chybě spojení, stránka může být rozpracovaná, nejdřív udělej snapshot' : ''
    const context = `[${who}${day ? `${day}; ` : ''}Stránka: ${window.location.pathname}${tookOver ? `; uživatel převzal řízení a sám udělal: ${tookOver} (co se tím uložilo, uložil on, ne asistent)` : ''}${changes.length ? `; uživatel mezitím změnil: ${changes.join('; ')}` : ''}${fix ? `; uživatel místo potvrzení karty „${fix}“ napsal opravu, nic se neuložilo a vyplněné hodnoty zůstaly na stránce` : ''}${again}]`
    // What's on this page right now, so the model acts on it directly instead of looking around first.
    const controls = `[Prvky na stránce: ${pageControls() || 'žádné'}]`
    const userMessage: ModelMessage = { role: 'user', content: `${context}\n${controls}\n${text}` }
    refused.current = null
    correction.current = null
    batch.begin()
    // The person always wins: using the page while the agent works stops the turn, like Stop.
    const unwatch = watchTakeover((what) => {
      // In a guide the person is meant to use the page: their clicks are the steps, not a takeover.
      if (guide.active || turn.current?.abort !== abort) return
      takenOver.current = what
      abort.abort()
      cursor.end()
    })
    // A model call that sends nothing for this long is treated as dead. Paused while tools run: an approval card
    // waits for the person as long as they need.
    let toolsRunning = 0
    let timedOut = false
    let idle: ReturnType<typeof setTimeout> | undefined
    const alive = () => {
      clearTimeout(idle)
      if (toolsRunning === 0)
        idle = setTimeout(() => {
          timedOut = true
          abort.abort(new AiTimeoutError())
        }, MODEL_IDLE_MS)
    }
    // During the turn a write goes out only inside a step the person approved, or once the person has the page.
    const endWriteGuard = guardAgentTurn(() => guide.active || takenOver.current !== null)
    try {
      alive()
      const result = streamText({
        model: assistantModel,
        system: `${SYSTEM}\n\n${GUIDE_RULES}`,
        messages: [...history.current, userMessage],
        tools: { ...assistantTools, planBatch, ...uiTools(abort.signal, guideGuard(bothGuards(adminGuard, batchGuard, ownerGuard(me), intakeGuard)), () => approvedCards.current.splice(0), () => patch(answerId, blockedSave)), ...guideTools(abort.signal) },
        // A refused approval ends the turn: nothing was saved, and the agent must not push the person to retry.
        // A guided task waits for the person at every step, so it gets more model steps; „Ukončit průvodce“ ends it.
        // A typed correction ends it too; the correction is the next turn. A batch gets steps for each of its series.
        stopWhen: [
          ({ steps }) => steps.length >= (guide.active ? Math.max(40, batch.stepLimit()) : batch.stepLimit()),
          () => refused.current !== null,
          () => guide.cancelled,
          () => correction.current !== null,
        ],
        abortSignal: abort.signal,
        providerOptions: assistantProviderOptions,
        onError: () => {}, // the stream's error part ends the turn below with a clear message; no console noise
      })
      for await (const part of result.fullStream) {
        if (part.type === 'tool-call') toolsRunning++
        else if (part.type === 'tool-result' || part.type === 'tool-error') toolsRunning = Math.max(0, toolsRunning - 1)
        alive()
        if (part.type === 'text-delta') patch(answerId, (t) => ({ ...t, text: t.text + part.text }))
        else if (part.type === 'tool-call' && part.toolName === 'findSeries') {
          const q = part.input as FindSeriesInput
          addActivity({ kind: 'search', text: `Hledám v sériích: ${q.search ? quote(q.search) : (FILTER_LABEL[q.filter ?? 'All'] ?? q.filter)}` })
        } else if (part.type === 'tool-call' && part.toolName === 'findIntake') addActivity({ kind: 'search', text: 'Čtu záznamy z CT' })
        else if (part.type === 'tool-call' && part.toolName === 'findPeople') {
          addActivity({ kind: 'search', text: `Hledám pracovníka: ${quote((part.input as { name?: string }).name ?? '')}` })
        } else if (part.type === 'tool-call' && part.toolName === 'guideStep') {
          addActivity({ kind: 'ui', text: `Ukazuji: ${(part.input as { instruction?: string }).instruction ?? ''}` })
        } else if (part.type === 'tool-result' && part.toolName === 'planBatch' && (part.output as { plan?: string }).plan) {
          addActivity({ kind: 'search', text: (part.output as { plan: string }).plan })
        } else if (part.type === 'tool-call' && part.toolName === 'machineDay') {
          const q = part.input as MachineDayInput
          addActivity({ kind: 'search', text: `Čtu provoz přístrojů${q.machine ? `: ${q.machine}` : ''}` })
        } else if (part.type === 'tool-call' && (part.toolName === 'snapshot' || part.toolName === 'query'))
          addActivity({ kind: 'look', text: 'Prohlížím stránku' })
        else if (part.type === 'tool-result' && (part.toolName === 'snapshot' || part.toolName === 'query'))
          learnItems(part.output, lastLabel.current)
        else if (part.type === 'error') throw part.error
      }
      clearTimeout(idle)
      if (epoch.current !== myEpoch) return
      history.current = [...history.current, userMessage, ...(await result.response).messages]
      let answer = await result.text
      // Set by the approval card while the stream ran (TypeScript can't see that).
      const refusal = refused.current as { form: HTMLFormElement | null } | null
      if (correction.current as { text: string } | null) {
        answer = CORRECTING
        patch(answerId, (t) => ({ ...t, text: CORRECTING }))
        history.current.push({ role: 'assistant', content: CORRECTING })
      } else if (refusal) {
        // Whatever the model was about to suggest, the answer is the plain fact, and the filled form goes away.
        await discardForm(refusal.form, abort.signal)
        answer = REFUSED
        patch(answerId, (t) => ({ ...t, text: REFUSED }))
        history.current.push({ role: 'assistant', content: REFUSED })
      } else if (guide.cancelled) {
        answer = GUIDE_ENDED
        patch(answerId, (t) => ({ ...t, text: GUIDE_ENDED }))
        history.current.push({ role: 'assistant', content: GUIDE_ENDED })
      } else if (!answer.trim()) answer = await finalWord(answerId, abort.signal)
      // Show the first thing the answer talks about, so the person sees it on the page without hunting.
      const first = [...answer.matchAll(MENTION)].map((m) => m[2]).find((ref) => mention.exists(ref))
      if (first) setTimeout(() => mention.reveal(first), 300)
      patch(answerId, (t) => ({ ...t, ms: Date.now() - t.startedAt, steps: t.steps.map((s) => ({ ...s, status: s.status === 'error' ? 'error' : 'done' })) }))
    } catch (e) {
      clearTimeout(idle)
      const stopped = abort.signal.aborted && !timedOut
      // Nothing may wait for the person after a failure: an open approval card resolves as „no“ (nothing saved), a
      // form the agent filled stays as it is.
      if (!abort.signal.aborted) abort.abort()
      const failure = stopped ? null : describeAiError(timedOut ? new AiTimeoutError() : e)
      if (failure) console.warn(`AI assistant: model call failed (${failure.kind})`, e)
      // Keep the stopped turn in the conversation, so the model knows its steps didn't finish.
      if (takenOver.current && !history.current.includes(userMessage)) history.current.push(userMessage, { role: 'assistant', content: `(${TAKEN_OVER})` })
      patch(answerId, (t) => ({
        ...t,
        ms: Date.now() - t.startedAt,
        steps: t.steps.map((s) => ({ ...s, status: s.status === 'running' ? 'error' : s.status })),
        error: takenOver.current ? TAKEN_OVER : failure ? failure.message : 'Zastaveno.',
        failure: takenOver.current ? undefined : (failure ?? undefined),
        retry: failure ? text : undefined,
      }))
    } finally {
      endWriteGuard()
      unwatch()
      clearTimeout(idle)
      cursor.end()
      guide.end()
      turn.current = null
      setPending(null)
      // Set by correct() while the stream ran (TypeScript can't see that).
      const next = abort.signal.aborted ? null : (correction.current as { text: string; card: string } | null)
      correction.current = null
      if (next) void ask(next.text, next.card)
      else {
        setBusy(false)
        // The field was hidden while the agent worked; give it back so the person can answer straight away.
        requestAnimationFrame(() => inputRef.current?.focus())
      }
    }
  }

  /** Typed while a card waits: the card is dropped (nothing saved) and the message goes on as a correction. */
  function correct(message: string) {
    const text = message.trim()
    if (!text || !pending) return
    setInput('')
    correction.current = { text, card: pending.title }
    pending.answer(false, true)
  }

  /** The turn ended without text (step limit, or the model just stopped): one call without tools for an honest summary. */
  async function finalWord(answerId: string, signal: AbortSignal) {
    let text = ''
    try {
      const summary = streamText({
        model: assistantModel,
        system: SUMMARY_SYSTEM,
        messages: history.current,
        abortSignal: signal,
        providerOptions: assistantProviderOptions,
        onError: () => {},
      })
      for await (const delta of summary.textStream) {
        text += delta
        patch(answerId, (t) => ({ ...t, text: t.text + delta }))
      }
    } catch (e) {
      if (signal.aborted) throw e
      console.warn('AI assistant: no summary', e)
    }
    if (!text.trim()) {
      text = NO_ANSWER
      patch(answerId, (t) => ({ ...t, text: NO_ANSWER }))
    }
    history.current.push({ role: 'assistant', content: text })
    return text
  }

  const stop = () => turn.current?.abort.abort()

  /** „Zkusit znovu“: drop the failed exchange from the log and send the same question again. */
  function retry(answerId: string, question: string) {
    setTurns((ts) => {
      const i = ts.findIndex((t) => t.id === answerId)
      return i > 0 ? [...ts.slice(0, i - 1), ...ts.slice(i + 1)] : ts
    })
    void ask(question, undefined, true)
  }

  /** „Nová konverzace“: stop a running turn, forget the conversation and what the model was told. The page stays as it is. */
  function newConversation() {
    epoch.current++
    stop()
    setPending(null)
    setTurns([])
    setInput('')
    setLogOpen(true)
    filled.clear()
    history.current = []
    refused.current = null
    takenOver.current = null
    correction.current = null
    approvedCards.current = []
    lastLabel.current.clear()
    ownerNamed.clear()
    takeObservedChanges()
    requestAnimationFrame(() => inputRef.current?.focus())
  }
  const close = () => {
    stop()
    setOpen(false)
  }

  const current = turns[turns.length - 1]
  const running = busy ? current?.steps.findLast((s) => s.status === 'running') : undefined
  const showLog = turns.length > 0 && logOpen && !busy

  if (!open)
    return (
      <>
        <AgentCursor />
      <FilledFields />
        <div ref={barRef} data-agent-hidden className={cn(popoverReset, 'pointer-events-none fixed inset-x-0 top-auto bottom-5 z-40 flex justify-center px-4')}>
          {notice ? (
            <NoticePill key={notice.id} notice={notice} />
          ) : (
          <UiButton
            data-ai-bar
            type="button"
            onClick={() => {
              setOpen(true)
              requestAnimationFrame(() => inputRef.current?.focus())
            }}
            className="pointer-events-auto inline-flex h-11 cursor-pointer items-center gap-2.5 rounded-full border border-line bg-surface pr-5 pl-2.5 text-body text-muted shadow-pop outline-none transition-[scale,color] duration-150 ease-(--ease-out) hover:text-ink active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none in-data-widget-builder:invisible"
          >
            <Bot calm size={26} />
            Zeptejte se asistenta nebo řekněte, co je hotové…
          </UiButton>
          )}
        </div>
      </>
    )

  return (
    <>
      <AgentCursor />
      <FilledFields />
      <GuidePointer />
      <ScreenBeam active={busy} />
      <section
        ref={barRef}
        data-agent-hidden
        aria-label="Asistent"
        className={cn(popoverReset, 'pointer-events-none fixed inset-x-0 top-auto bottom-4 z-40 flex justify-center px-4')}
      >
        <VoiceBeam
          active={voice.listening}
          className={cn(
            // One width whether it works or waits: changing it re-wraps the text mid-animation, which reads as a jump.
            'pointer-events-auto w-full max-w-[680px]',
          )}
        >
          <div
            ref={panelRef}
            data-ai-bar
            className="flex max-h-[calc(100dvh-2rem)] w-full animate-[ai-bar-in_220ms_var(--ease-out)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-pop motion-reduce:animate-none"
          >
            {!busy && (
              <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line pr-1.5 pl-3 text-small text-muted">
                <span className="mr-1 inline-flex">
                  <Bot size={22} />
                </span>
                <span className="font-medium text-ink">Asistent</span>
                {turns.length > 0 && (
                  <>
                    <span className="mx-1">·</span>
                    <span className="truncate">{turns.at(-1)?.failure ? 'nedostupný' : 'hotovo, čeká na vás'}</span>
                  </>
                )}
                <span className="ml-auto flex items-center">
                  {turns.length > 0 && (
                    <>
                      <IconButton icon={SquarePen} size="sm" aria-label="Nová konverzace" title="Nová konverzace" onClick={newConversation} className="text-muted" />
                      <IconButton
                        icon={ChevronDown}
                        size="sm"
                        aria-label={logOpen ? 'Skrýt konverzaci' : 'Zobrazit konverzaci'}
                        aria-expanded={logOpen}
                        onClick={() => setLogOpen((v) => !v)}
                        className={cn('text-muted transition-[rotate] duration-150', !logOpen && 'rotate-180')}
                      />
                    </>
                  )}
                  <IconButton icon={X} size="sm" aria-label="Zavřít asistenta" onClick={close} className="text-muted" />
                </span>
              </div>
            )}

            {showLog && (
              <Conversation label="Konverzace s asistentem" className="max-h-[min(42vh,380px)]">
                {turns.map((t) => (
                  <Message key={t.id} from={t.role}>
                    {t.role === 'user' ? (
                      <MessageContent from="user">{t.text}</MessageContent>
                    ) : (
                      <>
                        {t.steps.length > 0 && (
                          <Trace>
                            <TraceGroup
                              running={t.ms === undefined}
                              summary={t.ms === undefined ? 'Pracuji…' : `${stepCount(t.steps.length)} · ${seconds(t.ms)}`}
                            >
                              {t.steps.map((s) => (
                                <TraceLine
                                  key={s.id}
                                  icon={s.kind === 'ui' ? MousePointerClick : s.kind === 'look' ? Eye : Search}
                                  status={s.status}
                                  title={s.text}
                                />
                              ))}
                            </TraceGroup>
                          </Trace>
                        )}
                        {t.text && <MessageContent from="assistant">{withMentions(t.text)}</MessageContent>}
                        {t.failure ? (
                          <FailureNotice failure={t.failure} onRetry={t.retry && t.id === current?.id && !busy ? () => retry(t.id, t.retry!) : undefined} />
                        ) : t.error === BLOCKED ? (
                          <BlockedNotice />
                        ) : (
                          t.error && <p className="m-0 text-small text-muted">{t.error}</p>
                        )}
                      </>
                    )}
                  </Message>
                ))}
              </Conversation>
            )}

            {pending && (
              <div role="alertdialog" aria-label="Potvrďte změnu" className="flex shrink-0 flex-col gap-3 px-4 py-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-small text-muted">Asistent čeká na vaše potvrzení{pending.tally ? ` · ${pending.tally}` : ''}</span>
                  <span className="leading-5 font-medium">{pending.title}</span>
                  {pending.detail && <span className="text-small leading-5 text-muted">{pending.detail}</span>}
                  {pending.scope && <span className="text-small leading-5 text-muted">{pending.scope}</span>}
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    autoFocus={!pending.keepFocus}
                    onMouseDown={pending.keepFocus ? (e) => e.preventDefault() : undefined}
                    onClick={() => pending.answer(true)}
                  >
                    Potvrdit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onMouseDown={pending.keepFocus ? (e) => e.preventDefault() : undefined}
                    onClick={() => pending.answer(false)}
                  >
                    Zrušit
                  </Button>
                </div>
              </div>
            )}

            {busy && <GuideCard />}

            {busy && !pending && !guiding && (
              <div aria-live="polite" className="flex h-11 shrink-0 items-center gap-2.5 pr-1.5 pl-2.5 text-small text-muted">
                <Bot state="working" size={26} />
                <span className="ai-shimmer min-w-0 flex-1 truncate">{running?.text ?? 'Přemýšlím…'}</span>
                <IconButton type="button" icon={SquarePen} aria-label="Nová konverzace" title="Nová konverzace" variant="ghost" size="sm" onClick={newConversation} className="rounded-full text-muted" />
                <IconButton type="button" icon={Square} aria-label="Zastavit" variant="ghost" size="sm" onClick={stop} className="rounded-full text-muted" />
              </div>
            )}

            {turns.length === 0 && suggestions.length > 0 && (
              <div className="shrink-0 px-3 pt-3">
                <Suggestions>
                  {suggestions.map((s) => (
                    <Suggestion key={s} suggestion={s} onPick={(q) => void ask(q)} />
                  ))}
                </Suggestions>
              </div>
            )}

            <form
              hidden={busy && !pending}
              className="shrink-0 p-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (pending) correct(input)
                else void ask(input)
              }}
            >
              <div className="flex flex-col rounded-xl bg-subtle p-1.5">
                <PromptInputTextarea
                  id="ai-input"
                  inputRef={inputRef}
                  value={input}
                  onValueChange={setInput}
                  onSubmit={() => (pending ? correct(input) : void ask(input))}
                  placeholder={voice.listening ? 'Poslouchám…' : pending ? 'Nebo napište opravu, např. „ne, Petrovi“…' : 'Napište nebo nadiktujte, co potřebujete…'}
                  label="Zpráva asistentovi"
                />
                <div className="flex items-center justify-between gap-2 pl-2.5">
                  <VoiceInputButton
                    voice={voice}
                    hint={voice.supported ? `Enter odešle · ${pushToTalkHint}` : 'Enter odešle'}
                    locked={pttMode === 'lock' ? `Nahrávám – ukončíte klepnutím na ${optionKey}` : undefined}
                  />
                  <PromptInputSubmit disabled={!input.trim()} />
                </div>
              </div>
            </form>
          </div>
        </VoiceBeam>
      </section>
    </>
  )
}

/**
 * The closed pill reporting back („„Pacienti dnes“ je na nástěnce · Vrátit“): the same pill, same place, so nothing
 * stacks over it. It goes back to the placeholder after 6 s, but not while the pointer or focus is on it.
 */
function NoticePill({ notice }: { notice: AssistantNotice }) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (held) return
    const t = window.setTimeout(() => dismissNotice(notice.id), 6000)
    return () => window.clearTimeout(t)
  }, [held, notice.id])
  const { action } = notice
  return (
    <div
      data-ai-bar
      role="status"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className={cn(
        'pointer-events-auto inline-flex h-11 max-w-full items-center gap-2.5 rounded-full border border-line bg-surface pl-2.5 text-body text-ink shadow-pop in-data-widget-builder:invisible',
        action ? 'pr-1' : 'pr-5',
      )}
    >
      <Bot instant size={26} />
      <span className="min-w-0 animate-[ai-notice-in_220ms_var(--ease-out)] truncate motion-reduce:animate-none">{notice.text}</span>
      {action && (
        <Button
          variant="ghost"
          size="sm"
          className="animate-[ai-notice-in_220ms_var(--ease-out)] rounded-full motion-reduce:animate-none"
          onClick={() => {
            dismissNotice(notice.id)
            action.run()
          }}
        >
          {action.label}
        </Button>
      )}
    </div>
  )
}
