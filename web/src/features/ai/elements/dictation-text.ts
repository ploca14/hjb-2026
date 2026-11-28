// Fixes the app's own terms in a dictated transcript (pure, no browser APIs).

let knownPeople: string[] = []

/** Staff display names ("D-anonym David"), set once the lookups arrive. */
export function setKnownPeople(people: string[]) {
  knownPeople = people
}

const lower = (s: string) => s.toLocaleLowerCase('cs')

/** "Dé anonym Davidovi" → "D-anonym Davidovi": the letter is picked from the staff with that first name. */
function fixPerson(token: string, firstName: string, people: string[]): string {
  const stem = lower(firstName).slice(0, 3) // survives declension: Pavel/Pavlovi, David/Davidovi
  const letters = [...new Set(people.filter((p) => lower(p.slice(p.indexOf(' ') + 1)).startsWith(stem)).map((p) => p[0]))]
  const heard = token.toLocaleUpperCase('cs')
  const letter = letters.includes(heard[0])
    ? heard[0]
    : (letters.find((l) => heard.includes(l) && letters.filter((x) => heard.includes(x)).length === 1) ??
      (letters.length === 1 ? letters[0] : heard.length === 1 ? heard : null))
  return letter ? `${letter}-anonym ${firstName}` : `${token} anonym ${firstName}`
}

/**
 * The transcription model ignores vocabulary hints, so the app's own terms are fixed here against the staff list:
 * "D anonym David" → "D-anonym David", "Dášo anonym Pavel" → "Š-anonym Pavel", "R a V" → "R&V".
 */
export function normalizeDictation(text: string, people: string[] = knownPeople): string {
  return text
    .replace(/(?<!\p{L})(\p{L}{1,5})\s*[-–]?\s*anonym\p{L}*\s+(\p{L}+)/gu, (_, token: string, first: string) => fixPerson(token, first, people))
    .replace(/(?<!\p{L})(?:R|er)\s*(?:a|&|and|end)\s*(?:V|B|vé|ve|bé)(?!\p{L})/giu, 'R&V')
    .replace(/\s+/g, ' ')
    .trim()
}
