import { Dialog, DialogContent } from '../../components/ui/Dialog'
import { CompletionPanel } from '../series/completion/CompletionPanel'
import type { Task } from './myWork'

/** „Hotovo“ from a task row: the same completion panel as on the series detail, in a dialog. */
export function CompleteTaskDialog({ task, onClose }: { task: Task | null; onClose: () => void }) {
  return (
    <Dialog open={task !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {task && <CompletionPanel key={task.key} seriesId={task.series.id} step={task.step.step} scope="mine" variant="dialog" onCancel={onClose} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
