// Mirrors src/RtCareFlow.App/Domain/WorkingCalendar.cs (Mon–Fri except Czech public holidays), so the dates the
// wizard suggests match the due dates the server computes. ISO dates in, ISO dates out, no time zones.

const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`)
const toIso = (d: Date) => d.toISOString().slice(0, 10)

export const addDays = (iso: string, n: number) => {
  const d = toDate(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return toIso(d)
}

/** 0 = Sunday … 6 = Saturday. */
export const weekdayOf = (iso: string) => toDate(iso).getUTCDay()

const FIXED_HOLIDAYS = new Set(['01-01', '05-01', '05-08', '07-05', '07-06', '09-28', '10-28', '11-17', '12-24', '12-25', '12-26'])

function easterSunday(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function isPublicHoliday(iso: string) {
  if (FIXED_HOLIDAYS.has(iso.slice(5))) return true
  const easter = easterSunday(Number(iso.slice(0, 4)))
  return iso === addDays(easter, -2) || iso === addDays(easter, 1)
}

export const isWorkingDay = (iso: string) => {
  const w = weekdayOf(iso)
  return w !== 0 && w !== 6 && !isPublicHoliday(iso)
}

/** The nearest working day strictly before `iso` (the R&V / OVS rule). */
export function previousWorkingDay(iso: string) {
  let d = addDays(iso, -1)
  while (!isWorkingDay(d)) d = addDays(d, -1)
  return d
}

/** Adds n ≥ 0 working days; 0 returns the date itself. */
export function addWorkingDays(iso: string, n: number) {
  let d = iso
  while (n > 0) {
    d = addDays(d, 1)
    if (isWorkingDay(d)) n--
  }
  return d
}

/** Today in the browser's time zone, as an ISO date. */
export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Today, or the last working day before it on a weekend or holiday. */
export const lastWorkingDay = (iso = todayIso()) => (isWorkingDay(iso) ? iso : previousWorkingDay(iso))
