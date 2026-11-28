import { createFileRoute, redirect } from '@tanstack/react-router'

// Old links to the new-series page open the dialog on Přehled sérií instead.
export const Route = createFileRoute('/_app/series/new')({
  beforeLoad: () => {
    throw redirect({ to: '/', search: { new: 1 }, replace: true })
  },
})
