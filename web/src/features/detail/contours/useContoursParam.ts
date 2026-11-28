import { useNavigate, useSearch } from '@tanstack/react-router'

/** The course whose contours are open, from `?kontury=<courseId>`, so the drawer can be shared as a link. */
export function useContoursParam() {
  const courseId = useSearch({ from: '/_app/series/$id', select: (s) => s.kontury ?? null })
  const navigate = useNavigate({ from: '/series/$id' })
  const close = () => void navigate({ search: (prev) => ({ ...prev, kontury: undefined }), replace: true })
  return { courseId, close }
}
