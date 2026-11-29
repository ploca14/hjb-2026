import { generateText } from 'ai'
import { cleanupModel, cleanupProviderOptions, fastModel, fastProviderOptions } from '../model'
import { loadDirectory, pageContext, type Directory } from './dictation-context'
import { acceptCleanup } from './dictation-guards'
import { normalizeDictation } from './dictation-text'

// One quick pass over a finished transcript, like Wispr Flow: fillers, repeats and false starts out, punctuation in.
// It never adds anything; if it is slow or fails, the transcript stays as it was (minus the plain hesitation sounds).
// It knows what the person is looking at (dictation-context.ts), so a misheard name becomes the one on the page.
// gemini-3.8-flash does it; flash-lite runs alongside and answers when flash is not back within TIMEOUT_MS.
// Prompt ideas (draft as context, explicit self-correction cue rule, JSON-only answer) and the deterministic filler
// pass follow T3 Code (github.com/pingdotgg/t3code, MIT): TranscriptionPostProcessing.ts, speech/fillerWords.ts.

/** How long flash gets before the flash-lite answer is used. */
const TIMEOUT_MS = 2_500
/** After that, how much longer flash-lite may take before the transcript stays as it was. */
const FALLBACK_MS = 1_500

/** Hesitation sounds only; words that can be fillers ("no", "jako", "prostě") are left to the model. */
const HESITATIONS = ['ehm', 'ehh', 'eh', 'em', 'emm', 'hm', 'hmm', 'mhm', 'mmm', 'ééé', 'éé', 'eee', 'uh', 'uhm', 'ahm']
const HESITATION = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${HESITATIONS.join('|')})(?![\\p{L}\\p{N}_])[,.…]*`, 'giu')

/** Deterministic: drops hesitation sounds and tidies the spaces and the first letter they leave behind. */
export function removeHesitations(text: string): string {
  const out = text
    .replace(HESITATION, '')
    .replace(/\s+([,.?!])/g, '$1')
    .replace(/^[\s,.]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return out && /^\p{Ll}/u.test(out) && /^\p{Lu}/u.test(text.trim()) ? out[0].toLocaleUpperCase('cs') + out.slice(1) : out
}

const SYSTEM = `Upravuješ český diktovaný text pro aplikaci, která sleduje plánování radioterapie (série, kroky: stažení dat, konturace, plánování, ověření, zadání do R&V, zahájení).
- Odstraň vycpávková slova (ehm, no, jako, prostě, vlastně, teda), jen když jsou výplň. Když nesou význam („no dobře“, „jako obvykle“), nech je.
- Odstraň zopakovaná slova a začátky vět, které mluvčí opustil.
- Opravy: jen když „ne“, „teda“, „vlastně“, „pardon“ nebo „nebo spíš“ jasně označují, že se mluvčí opravuje, použij opravenou verzi a opravovací slovo vynech („dej to Davidovi, ne, Petrovi“ → „dej to Petrovi“). Jinak text nech.
- Doplň interpunkci a velké písmeno na začátku vět.
- Špatně rozpoznané jméno pacienta, kód série, jméno pracovníka nebo název kroku oprav na známý údaj jen tehdy, když mu slovo zvukem opravdu odpovídá („nadži“ → „Nagy“, „u nagije“ → „u Nagye“). Pacienta skloňuj podle věty. Přednost mají údaje ze stránky, kterou má uživatel otevřenou; ostatní seznamy jen když nic na stránce nezní podobně.
- Slovo, které žádnému známému údaji zvukem neodpovídá, nech přesně, jak zaznělo, i když na stránce je jiné jméno.
- Nic nepřidávej, nedomýšlej a neodpovídej na obsah: žádná jména, údaje ani slova, která nezazněla. Význam zachovej. Jasně vyslovená slova neměň. Jména pracovníků (např. „D-anonym David“) a „R&V“ ponech přesně, jak jsou zapsaná; názvy kroků uprostřed věty piš malými písmeny („posuň zahájení“). Samotné křestní jméno („Petrovi“) nech přesně, jak zaznělo, i s koncovkou; nikdy k němu nepřidávej písmeno ani „-anonym“.`

const list = (title: string, items: string[]) => (items.length ? `${title}: ${items.join(', ')}.` : '')

function prompt(transcript: string, before: string, page: string, d: Directory) {
  return `<prepis>
${transcript}
</prepis>

Přepis se vloží za text, který už je v poli:
<text_v_poli>
${before}
</text_v_poli>

Co má uživatel právě otevřené:
<stranka>
${page}
</stranka>

<zname_udaje>
${[list('Pacienti', d.patients), list('Kódy sérií', d.series), list('Pracovníci', d.people), list('Kroky', d.steps)].filter(Boolean).join('\n')}
</zname_udaje>
Text v poli, stránku a známé údaje použij jen k pochopení souvislostí a k opravě zjevně špatně rozpoznaných slov; do výsledku je nekopíruj.

Vrať jen JSON objekt {"transcription": "<upravený přepis>"}, bez Markdownu a komentářů.`
}

function parse(out: string): string | null {
  try {
    const json = JSON.parse(out.replace(/^```(?:json)?\s*|\s*```$/g, '')) as { transcription?: unknown }
    return typeof json.transcription === 'string' ? json.transcription : null
  } catch {
    return null
  }
}

const within = <T>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))])

/** Which model gave the text the field got: for the timing marks only. */
export type CleanupSource = 'flash' | 'flash-lite' | 'raw'

/** The tidied transcript. Without the model (slow, failed, or it added words) only hesitation sounds are removed. */
export async function cleanUpDictation(raw: string, before = '', signal?: AbortSignal): Promise<string> {
  return (await cleanUpDictationTimed(raw, before, signal)).text
}

/** Same, with which model answered; marks `dictation-cleanup:<source>` with performance.measure (timing only). */
export async function cleanUpDictationTimed(
  raw: string,
  before = '',
  signal?: AbortSignal,
): Promise<{ text: string; source: CleanupSource; ms: number }> {
  const t0 = performance.now()
  // Normalized first ("dé anonym david" → "D-anonym David"), so the guards compare like with like.
  const text = normalizeDictation(removeHesitations(raw))
  const done = (out: string, source: CleanupSource) => {
    performance.measure(`dictation-cleanup:${source}`, { start: t0 }) // timing only, never the text
    return { text: out, source, ms: Math.round(performance.now() - t0) }
  }
  if (!text) return done(text, 'raw')
  const abort = new AbortController()
  const stop = () => abort.abort()
  signal?.addEventListener('abort', stop)
  try {
    const [d, page] = await within(
      Promise.all([loadDirectory(), pageContext()]),
      400,
      [{ patients: [], series: [], people: [], steps: [] }, `Stránka: ${window.location.pathname}`] as [Directory, string],
    )
    const ask = (model: typeof fastModel, providerOptions: typeof fastProviderOptions) =>
      generateText({
        model,
        system: SYSTEM,
        prompt: prompt(text, before, page, d),
        temperature: 0,
        maxOutputTokens: 600,
        abortSignal: abort.signal,
        providerOptions,
      })
        .then(({ text: out }) => normalizeDictation(parse(out) ?? ''))
        .then((cleaned) => (acceptCleanup(cleaned, text, page, d.patients) ? cleaned : null))
        .catch(() => null)
    // Both start now: flash-lite is ready by the time flash is late, so the fallback costs no extra wait.
    const flash = ask(cleanupModel, cleanupProviderOptions)
    const lite = ask(fastModel, fastProviderOptions)
    const best = await within(flash, TIMEOUT_MS, undefined)
    if (best) return done(best, 'flash')
    // flash failed, was rejected or is late: whichever of flash-lite and a late flash comes back first and passes.
    const passed = (p: Promise<string | null>, source: CleanupSource) =>
      p.then((r) => (r ? { r, source } : Promise.reject(new Error('no answer'))))
    const racers = [passed(lite, 'flash-lite'), ...(best === undefined ? [passed(flash, 'flash')] : [])]
    const next = await within(Promise.any(racers).catch(() => null), FALLBACK_MS, null)
    if (next) return done(next.r, next.source)
    return done(text, 'raw')
  } catch {
    return done(text, 'raw')
  } finally {
    abort.abort()
    signal?.removeEventListener('abort', stop)
  }
}

// Dev only: lets a check call the clean-up on typed text without a microphone.
if (import.meta.env.DEV) (window as unknown as { __dictationCleanup: typeof cleanUpDictationTimed }).__dictationCleanup = cleanUpDictationTimed
