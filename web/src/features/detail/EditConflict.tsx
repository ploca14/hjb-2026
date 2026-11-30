import { TriangleAlert } from 'lucide-react'
import type { ApiError } from '../../app/api'
import { Button } from '../../components/ui/Button'
import { lastChangeText } from '../../ui/errors'

/**
 * Shown inside the edit dialog when the save was refused because a colleague saved the same record first: who and when,
 * and the two ways on. „Přesto uložit“ resends the person's changes with the fresh version of the record (never a force flag).
 */
export function EditConflict({
  error,
  busy,
  overwriteConfirm,
  onReload,
  onOverwrite,
}: {
  error: ApiError
  busy: boolean
  /** The `data-agent-confirm` sentence of „Přesto uložit“, built from what is being saved. */
  overwriteConfirm: string
  onReload: () => void
  onOverwrite: () => void
}) {
  const last = lastChangeText(error)
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-md border border-warn bg-warn-bg px-4 py-3 text-small text-ink">
      <p className="m-0 flex items-start gap-2">
        <TriangleAlert aria-hidden size={16} className="mt-0.5 shrink-0 text-warn" />
        <span>
          <strong className="font-semibold">Záznam mezitím upravil někdo jiný.</strong>
          {last && <> Poslední změna: {last}.</>} Vaše úpravy zatím nejsou uložené.
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onReload}>
          Načíst znovu
        </Button>
        <Button type="button" size="sm" disabled={busy} onClick={onOverwrite} data-agent-confirm={overwriteConfirm}>
          Přesto uložit
        </Button>
      </div>
    </div>
  )
}
