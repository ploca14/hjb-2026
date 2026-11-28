import { generateText } from 'ai'
import { fastModel, fastProviderOptions } from '../model'
import { normalizeDictation } from './dictation-text'
import { loadVocabulary } from './live-dictation'

// One quick pass over a finished transcript, like Wispr Flow: fillers, repeats and false starts out, punctuation in.
// It never adds anything; if it is slow or fails, the transcript stays as it was (minus the plain hesitation sounds).
// Prompt ideas (draft as context, explicit self-correction cue rule, JSON-only answer) and the deterministic filler
// pass follow T3 Code (github.com/pingdotgg/t3code, MIT): TranscriptionPostProcessing.ts, speech/fillerWords.ts.

const TIMEOUT_MS = 2_500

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
- Nic nepřidávej, nedomýšlej a neodpovídej na obsah. Jasně vyslovená slova neměň. Jména pracovníků (např. „D-anonym David“), názvy kroků a „R&V“ ponech přesně, jak jsou zapsaná. Samotné křestní jméno („Petrovi“) nech přesně, jak zaznělo, i s koncovkou; nikdy k němu nepřidávej písmeno ani „-anonym“.`

function prompt(transcript: string, before: string, people: string[]) {
  return `<prepis>
${transcript}
</prepis>

Přepis se vloží za text, který už je v poli:
<text_v_poli>
${before}
</text_v_poli>
Text v poli a jména pracovníků použij jen k pochopení souvislostí a k opravě zjevně špatně rozpoznaných slov; do výsledku je nekopíruj.${people.length ? `\nJména pracovníků: ${people.join(', ')}.` : ''}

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

/** The tidied transcript. Without the model (slow, failed, or it added words) only hesitation sounds are removed. */
export async function cleanUpDictation(raw: string, before = '', signal?: AbortSignal): Promise<string> {
  const text = removeHesitations(raw)
  if (!text) return text
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  signal?.addEventListener('abort', () => abort.abort())
  try {
    const v = await Promise.race([loadVocabulary(), new Promise<null>((r) => setTimeout(() => r(null), 300))])
    const { text: out } = await generateText({
      model: fastModel,
      system: SYSTEM,
      prompt: prompt(text, before, v?.people ?? []),
      temperature: 0,
      maxOutputTokens: 600,
      abortSignal: abort.signal,
      providerOptions: fastProviderOptions,
    })
    const cleaned = normalizeDictation(parse(out) ?? '')
    // A clean-up only shortens or punctuates; anything much longer, or a staff name nobody said, is the model adding.
    const staff = (t: string) => t.match(/-anonym/g)?.length ?? 0
    if (!cleaned || cleaned.length > text.length * 1.15 + 10 || staff(cleaned) > staff(text)) return text
    return cleaned
  } catch {
    return text
  } finally {
    clearTimeout(timer)
  }
}
