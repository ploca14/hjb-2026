import { createFileRoute, redirect } from '@tanstack/react-router'
import { seriesSearchSchema } from '../../features/series/search'

/** Old address of the classic table: Přehled sérií in the table view (explicit, whatever the preference), keeping the filters. */
export const Route = createFileRoute('/_app/classic')({
  validateSearch: seriesSearchSchema,
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/', search: { ...search, v: 'table' }, replace: true })
  },
})
