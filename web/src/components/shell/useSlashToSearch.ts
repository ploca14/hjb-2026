import { useEffect } from 'react'

const POPUP = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || !!el.closest('input, textarea, select, [contenteditable="true"]'))

/** „/“ jumps to the page's search field (Přehled sérií, Moje úkoly, Uživatelé…), as in Gmail or GitHub. */
export function useSlashToSearch() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return
      if (Array.from(document.querySelectorAll<HTMLElement>(POPUP)).some((el) => el.getClientRects().length > 0)) return
      const field = Array.from(document.querySelectorAll<HTMLInputElement>('main input[type="search"]')).find(
        (el) => el.getClientRects().length > 0 && !el.disabled,
      )
      if (!field) return
      e.preventDefault()
      field.focus()
      field.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
