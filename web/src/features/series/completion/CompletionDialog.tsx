import { Dialog, DialogContent } from '../../../components/ui/Dialog'
import type { WorkflowStep } from '../queries'
import { CompletionPanel } from './CompletionPanel'

export type CompletionRequest = { seriesId: number; step: WorkflowStep; stepId?: number }

/**
 * The completion panel in a dialog, for places that have no panel of their own: dropping a card on the kanban board and
 * „Schválit kontury“. `onDone` runs when the step is completed, `onCancel` when the person closes it instead.
 */
export function CompletionDialog({ request, onDone, onCancel }: { request: CompletionRequest | null; onDone: () => void; onCancel: () => void }) {
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        {request && (
          <CompletionPanel
            key={`${request.seriesId}:${request.step}`}
            seriesId={request.seriesId}
            step={request.step}
            stepId={request.stepId}
            scope="any"
            variant="dialog"
            onCancel={onCancel}
            onDone={onDone}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
