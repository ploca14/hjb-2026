import type { LinkProps } from '@tanstack/react-router'

/** Where the person opened a series from (`?od=` on /series/$id), so the detail can lead back to that list. */
export const ORIGINS = ['ukoly', 'pacienti', 'archiv', 'import'] as const
export type Origin = (typeof ORIGINS)[number]

export const originTarget: Record<Origin, { to: NonNullable<LinkProps['to']>; label: string; roleLabels?: Record<string, string> }> = {
  ukoly: { to: '/my/tasks', label: 'Moje úkoly', roleLabels: { Physician: 'Moje konturace' } },
  pacienti: { to: '/my/patients', label: 'Moji pacienti' },
  archiv: { to: '/archive', label: 'Archiv pacientů' },
  import: { to: '/import', label: 'Import' },
}
