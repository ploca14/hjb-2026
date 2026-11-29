import { create } from 'zustand'
import { useMe } from '../../app/auth'

// Drafts of dialogs that an interruption can cut short (the completion panel, Upravit termíny). Kept per user in
// localStorage under `rtcf:draft:{userId}:{seriesId}:{stepKey}`. Only ids, dates and user ids go in: no names, no
// birth numbers. Every storage call is guarded; without storage a draft just lives until the dialog closes.

const PREFIX = 'rtcf:draft:'
const TTL_MS = 24 * 60 * 60 * 1000

export type DraftFields = Record<string, string | null>
export type Draft = { fields: DraftFields; savedAt: number }

const keyOf = (userId: number, seriesId: number, stepKey: string) => `${PREFIX}${userId}:${seriesId}:${stepKey}`

/** Bumped on every change so components that list drafts re-read the storage. */
const useVersion = create<{ v: number; bump: () => void }>((set) => ({ v: 0, bump: () => set((s) => ({ v: s.v + 1 })) }))

function parse(raw: string | null): Draft | null {
  if (!raw) return null
  try {
    const d = JSON.parse(raw) as Draft
    return typeof d.savedAt === 'number' && d.fields && typeof d.fields === 'object' ? d : null
  } catch {
    return null
  }
}

/** The draft, or null when none, unreadable or older than 24 h (an expired one is removed). */
export function readDraft(userId: number, seriesId: number, stepKey: string, now = Date.now()): Draft | null {
  const key = keyOf(userId, seriesId, stepKey)
  try {
    const d = parse(localStorage.getItem(key))
    if (d && now - d.savedAt <= TTL_MS) return d
    if (localStorage.getItem(key) !== null) localStorage.removeItem(key)
  } catch {
    /* no storage */
  }
  return null
}

export type DraftRef = { seriesId: number; stepKey: string; savedAt: number }

/** All of this user's live drafts. */
export function listDrafts(userId: number, now = Date.now()): DraftRef[] {
  const out: DraftRef[] = []
  try {
    const mine = `${PREFIX}${userId}:`
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k?.startsWith(mine)) continue
      const [seriesId, ...rest] = k.slice(mine.length).split(':')
      const d = parse(localStorage.getItem(k))
      if (d && now - d.savedAt <= TTL_MS) out.push({ seriesId: Number(seriesId), stepKey: rest.join(':'), savedAt: d.savedAt })
    }
  } catch {
    /* no storage */
  }
  return out
}

/** Read, write and delete the draft of one dialog on one series. `draft` is what was there when the dialog opened. */
export function useDraft(seriesId: number, stepKey: string) {
  const { data: me } = useMe()
  const bump = useVersion((s) => s.bump)
  const userId = me?.id
  return {
    read: () => (userId == null ? null : readDraft(userId, seriesId, stepKey)),
    write: (fields: DraftFields) => {
      if (userId == null) return
      try {
        localStorage.setItem(keyOf(userId, seriesId, stepKey), JSON.stringify({ fields, savedAt: Date.now() } satisfies Draft))
      } catch {
        /* private mode: the draft just isn't kept */
      }
      bump()
    },
    clear: () => {
      if (userId == null) return
      try {
        localStorage.removeItem(keyOf(userId, seriesId, stepKey))
      } catch {
        /* no storage */
      }
      bump()
    },
  }
}

/** „Is there a draft for this series and a step key starting with `stepPrefix`?“, for the „rozepsáno“ chips. */
export function useHasDraft() {
  const { data: me } = useMe()
  useVersion((s) => s.v) // re-render when a draft is saved or deleted
  const drafts = me ? listDrafts(me.id) : []
  return (seriesId: number, stepPrefix: string) => drafts.some((d) => d.seriesId === seriesId && d.stepKey.startsWith(stepPrefix))
}

/** „před 3 min“, „před 2 h“ for the restore note. */
export function draftAge(savedAt: number, now = Date.now()): string {
  const min = Math.max(1, Math.round((now - savedAt) / 60_000))
  return min < 60 ? `před ${min} min` : `před ${Math.round(min / 60)} h`
}
