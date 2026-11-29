// The app's clinical „today“: the server's IAppClock (App:Today in config pins it for the demo data), sent as
// `today` on GET /api/auth/me. The browser's date is only the fallback before the first /me answer.

let current: string | null = null

/** Called whenever /me (or the login) answers. */
export function setAppToday(iso: string | null | undefined) {
  if (iso) current = iso.slice(0, 10)
}

export const browserToday = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Today as an ISO date (yyyy-MM-dd). */
export const appToday = () => current ?? browserToday()

/** Today as a local Date at midnight, for date arithmetic that needs a Date. */
export function appTodayDate() {
  const [y, m, d] = appToday().split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}
