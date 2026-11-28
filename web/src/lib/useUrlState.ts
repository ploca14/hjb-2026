import { useNavigate, useSearch } from '@tanstack/react-router'
import { useCallback, useState } from 'react'

type Search = Record<string, unknown>

function useWriteParam(key: string, fallback: string) {
  const navigate = useNavigate()
  return useCallback(
    (next: string) =>
      void navigate({
        to: '.',
        search: ((prev: Search) => {
          const out = { ...prev }
          if (next === fallback || next === '') delete out[key]
          else out[key] = next
          return out
        }) as never,
        // A filter is not a page: Back returns to the previous page, not to the previous filter.
        replace: true,
      }),
    [navigate, key, fallback],
  )
}

/**
 * A page filter kept in the URL (?key=value), so Back from a detail and reload come back to the same list. The
 * fallback is left out of the URL; a value outside `allowed` reads as the fallback.
 */
export function useUrlState<T extends string>(key: string, fallback: T, allowed: readonly T[]): [T, (next: T) => void] {
  const raw = useSearch({ strict: false, select: (s: Search) => s[key] } as never) as unknown
  const value = raw == null ? fallback : (String(raw) as T)
  const write = useWriteParam(key, fallback)
  return [allowed.includes(value) ? value : fallback, write as (next: T) => void]
}

/**
 * Search text kept in the URL. The field reads local state (typing never waits for the router); the URL is only
 * written, and read again when the page mounts (Back, reload).
 */
export function useUrlText(key: string): [string, (next: string) => void] {
  const raw = useSearch({ strict: false, select: (s: Search) => s[key] } as never) as unknown
  const [text, setText] = useState(() => (raw == null ? '' : String(raw)))
  const write = useWriteParam(key, '')
  const set = useCallback(
    (next: string) => {
      setText(next)
      write(next.trim() ? next : '')
    },
    [write],
  )
  return [text, set]
}
