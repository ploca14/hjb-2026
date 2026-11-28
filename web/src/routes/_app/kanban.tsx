import { createFileRoute, redirect } from '@tanstack/react-router'
import { seriesSearchSchema } from '../../features/series/search'

/** Old address of the board: Přehled sérií in the kanban view, keeping the filters. */
export const Route = createFileRoute('/_app/kanban')({
  validateSearch: seriesSearchSchema,
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/', search: { ...search, v: 'kanban' }, replace: true })
  },
})
