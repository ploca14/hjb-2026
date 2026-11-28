import type { ReactNode } from 'react'
import { Field, FieldDescription, FieldError, FieldLabel } from '../../components/ui/Field'
import { InfoHint } from '../../components/ui/InfoHint'

export function FormField({
  label,
  description,
  hint,
  error,
  className,
  children,
}: {
  label: string
  description?: ReactNode
  /** Longer explanation behind a „?“ next to the label (kept out of the label, so it doesn't join the field's name). */
  hint?: string
  error?: string
  className?: string
  children: ReactNode
}) {
  return (
    <Field invalid={!!error} className={className}>
      {hint ? (
        <span className="flex items-center gap-1">
          <FieldLabel>{label}</FieldLabel>
          <InfoHint label={label}>{hint}</InfoHint>
        </span>
      ) : (
        <FieldLabel>{label}</FieldLabel>
      )}
      {children}
      {description && !error && <FieldDescription>{description}</FieldDescription>}
      {error && <FieldError match>{error}</FieldError>}
    </Field>
  )
}
