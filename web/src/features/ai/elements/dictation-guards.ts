// Checks on the tidied transcript (pure, no browser APIs): a correction pass may shorten, punctuate and fix a
// misheard name, but it must never add people or facts. Checked by `node dictation-guards.check.ts`.

/** Lower case without diacritics, so "Nagyovi" and "nagyovi", "Šťastná" and "stastna" compare. */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs')

const words = (s: string) => fold(s).match(/\p{L}+/gu) ?? []

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const next = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = row[j]
      row[j] = next
    }
  }
  return row[b.length]
}

/** The word is this name, declined or not: "Nagy", "Nagyovi", "Nagyho"; "Novák", "Nováka", "Novákovi". */
function isName(word: string, name: string): boolean {
  if (word === name) return true
  const stem = name.length > 4 ? name.slice(0, name.length - 1) : name // Dana → Dan(a|ě|ou)… only for longer names
  return word.startsWith(stem) && word.length - name.length <= 4
}

/** Something the person said sounds like this word: misheard "nadži" for "Nagy", "nagije" for "Nagyovi". */
function heardAs(word: string, transcript: string[]): boolean {
  const limit = Math.max(1, Math.floor(word.length / 2))
  return transcript.some((t) => t[0] === word[0] && distance(t.slice(0, word.length + 2), word) <= limit)
}

/**
 * A patient name the model wrote that neither the page nor the transcript has in any form: the model put a person
 * in that nobody said. Returns that name (for timing logs nothing is logged; it only decides), or null.
 */
export function addedPatientName(output: string, transcript: string, page: string, patientNames: string[]): string | null {
  const said = words(transcript)
  const shown = words(page)
  const names = [...new Set(patientNames.flatMap(words).filter((n) => n.length >= 3))]
  for (const word of words(output)) {
    for (const name of names) {
      if (!isName(word, name)) continue
      if (said.some((w) => isName(w, name)) || shown.some((w) => isName(w, name)) || heardAs(word, said)) continue
      return name
    }
  }
  return null
}

const staff = (t: string) => t.match(/-anonym/g)?.length ?? 0

/**
 * Whether the tidied text is safe to put in the field instead of the transcript. A clean-up only shortens,
 * punctuates or fixes a misheard name: anything much longer, a staff name nobody said or a patient that is neither
 * on the page nor in the transcript is the model adding.
 */
export function acceptCleanup(cleaned: string, transcript: string, page: string, patientNames: string[]): boolean {
  if (!cleaned) return false
  if (cleaned.length > transcript.length * 1.15 + 10) return false
  if (staff(cleaned) > staff(transcript)) return false
  return addedPatientName(cleaned, transcript, page, patientNames) === null
}
