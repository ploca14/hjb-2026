import { ReactQueryDevtools } from '@tanstack/react-query-devtools'

/** Dev-only; loaded lazily from the root route so it never ships. */
export default function Devtools() {
  return <ReactQueryDevtools buttonPosition="bottom-left" />
}
