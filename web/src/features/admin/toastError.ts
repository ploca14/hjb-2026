import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'

export function toastError(title: string, error: unknown) {
  toast({ title, description: errorText(error), tone: 'warn' })
}
