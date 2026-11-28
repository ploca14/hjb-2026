import { appTodayDate } from '../../lib/appToday'

export type BirthNumberCheck = { ok: true; digits: string; birthDate: string } | { ok: false; message: string }

export const birthNumberDigits = (value: string) => value.replace(/[\s/]/g, '')

/** "8611156312" → "861115/6312" */
export const formatBirthNumber = (digits: string) => (digits.length > 6 ? `${digits.slice(0, 6)}/${digits.slice(6)}` : digits)

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * Czech birth number: YYMMDD + 3–4 digits. Women have month +50, numbers issued since 2004 may add +20.
 * 10-digit numbers are divisible by 11; before 1986 a remainder of 10 was written as check digit 0.
 * 9-digit numbers (no check digit) exist only for people born before 1954.
 */
export function checkBirthNumber(value: string, today = appTodayDate()): BirthNumberCheck {
  const digits = birthNumberDigits(value)
  if (!/^\d{9,10}$/.test(digits)) return { ok: false, message: 'Rodné číslo má 9 nebo 10 číslic, např. 861115/6312.' }

  const yy = Number(digits.slice(0, 2))
  let month = Number(digits.slice(2, 4))
  const day = Number(digits.slice(4, 6))
  if (month > 70) month -= 70
  else if (month > 50) month -= 50
  else if (month > 20) month -= 20

  let year: number
  if (digits.length === 9) {
    if (yy >= 54) return { ok: false, message: 'Devítimístné rodné číslo mají jen lidé narození před rokem 1954.' }
    year = 1900 + yy
  } else {
    year = yy < 54 ? 2000 + yy : 1900 + yy
  }

  const date = new Date(Date.UTC(year, month - 1, day))
  if (month < 1 || month > 12 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return { ok: false, message: 'Rodné číslo neobsahuje platné datum narození.' }
  if (date.getTime() > today.getTime()) return { ok: false, message: 'Datum narození z rodného čísla je v budoucnosti.' }

  if (digits.length === 10) {
    const rest = Number(digits.slice(0, 9)) % 11
    const check = Number(digits[9])
    const valid = Number(digits) % 11 === 0 || (rest === 10 && check === 0 && year < 1986)
    if (!valid) return { ok: false, message: 'Rodné číslo není platné (nesedí kontrolní číslice).' }
  }

  return { ok: true, digits, birthDate: `${year}-${pad(month)}-${pad(day)}` }
}

export type BirthFacts = { birthDate: Date | null; sex: 'female' | 'male' | null }

/**
 * Birth date and sex read from the digits alone (no check digit), so it works for legacy and anonymized numbers too.
 * Month +50 for women, +20 or +70 for numbers issued since 2004. A 9-digit number is before 1954 (19yy); a 10-digit
 * one is 20yy below 54, else 19yy, but never after `today`: an older or anonymized number can break the rule, and a
 * birth in the future would show a negative age.
 */
export function birthFacts(value: string, today = appTodayDate()): BirthFacts {
  const digits = birthNumberDigits(value)
  if (!/^\d{9,10}$/.test(digits)) return { birthDate: null, sex: null }
  const yy = Number(digits.slice(0, 2))
  const rawMonth = Number(digits.slice(2, 4))
  const day = Number(digits.slice(4, 6))
  const sex = rawMonth > 50 ? 'female' : 'male'
  const month = rawMonth > 70 ? rawMonth - 70 : rawMonth > 50 ? rawMonth - 50 : rawMonth > 20 ? rawMonth - 20 : rawMonth
  let year = digits.length === 9 || yy >= 54 ? 1900 + yy : 2000 + yy
  if (new Date(year, month - 1, day).getTime() > today.getTime()) year -= 100
  const date = new Date(year, month - 1, day)
  const valid = month >= 1 && month <= 12 && date.getMonth() === month - 1 && date.getDate() === day
  return { birthDate: valid ? date : null, sex }
}

export function ageOn(birthDate: Date, today = appTodayDate()) {
  const beforeBirthday =
    today.getMonth() < birthDate.getMonth() || (today.getMonth() === birthDate.getMonth() && today.getDate() < birthDate.getDate())
  return today.getFullYear() - birthDate.getFullYear() - (beforeBirthday ? 1 : 0)
}
