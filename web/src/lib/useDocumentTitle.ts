import { useEffect } from 'react'

const APP = 'Fabled'

/** The browser tab and history say which page (or patient) this is: „Nagy Vlastimil · C1 – Fabled“. */
export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    if (!title) return
    document.title = `${title} – ${APP}`
    return () => {
      document.title = APP
    }
  }, [title])
}
