import { Pill } from '../../components/ui/Pill'
import { useHasDraft } from './drafts'

/** „rozepsáno“: this user left a dialog on the series half-filled; opening it again brings the input back. */
export function DraftChip({ seriesId, stepPrefix, className }: { seriesId: number; stepPrefix: string; className?: string }) {
  const has = useHasDraft()
  return has(seriesId, stepPrefix) ? (
    <Pill tone="info" className={className} hint="Máte rozepsaný dialog, po otevření se zadání vrátí.">
      rozepsáno
    </Pill>
  ) : null
}
