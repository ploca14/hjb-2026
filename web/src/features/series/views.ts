export const VIEWS = [
  { value: 'kanban', label: 'Kanban', path: '/kanban' },
  { value: 'overview', label: 'Přehled', path: '/' },
  { value: 'classic', label: 'Klasická tabulka', path: '/classic' },
] as const

export type ViewValue = (typeof VIEWS)[number]['value']

export const viewPath = (view: string | null | undefined) => VIEWS.find((v) => v.value === view)?.path ?? '/'

/** Navigation state marking an explicit visit to Přehled (menu, view switch), so "/" doesn't redirect to the preferred view. */
export const EXPLICIT = { explicit: true }
