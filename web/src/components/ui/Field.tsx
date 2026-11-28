import { DateInput as UiDateInput, DateInputSegment } from '@ui-sdk/react/date-input'
import {
  Field as UiField,
  FieldDescription as UiFieldDescription,
  FieldError as UiFieldError,
  FieldLabel as UiFieldLabel,
} from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn'

/*
 * Form field primitives. With TanStack Form:
 *   <Field invalid={errors.length > 0}>
 *     <FieldLabel>Příjmení</FieldLabel>
 *     <TextInput value={field.state.value} onValueChange={field.handleChange} onBlur={field.handleBlur} />
 *     <FieldError>{errors[0]}</FieldError>
 *   </Field>
 */

type WithClass<P> = Omit<P, 'className'> & { className?: string }

export function Field({ className, ...props }: WithClass<ComponentProps<typeof UiField>>) {
  return <UiField {...props} className={cn('flex min-w-0 flex-col gap-1.5', className)} />
}

export function FieldLabel({ className, ...props }: WithClass<ComponentProps<typeof UiFieldLabel>>) {
  return (
    <UiFieldLabel
      {...props}
      className={cn('text-small font-medium text-ink data-disabled:text-muted', "data-required:after:ml-0.5 data-required:after:text-muted data-required:after:content-['*']", className)}
    />
  )
}

export function FieldDescription({ className, ...props }: WithClass<ComponentProps<typeof UiFieldDescription>>) {
  return <UiFieldDescription {...props} className={cn('m-0 text-caption text-muted', className)} />
}

export function FieldError({ className, ...props }: WithClass<ComponentProps<typeof UiFieldError>>) {
  return <UiFieldError {...props} className={cn('m-0 text-caption font-medium text-warn', className)} />
}

const control = cn(
  'w-full min-w-0 rounded-md border border-line-strong bg-surface px-3 text-body text-ink outline-none placeholder:text-muted',
  'transition-[border-color,box-shadow] duration-150 ease-out hover:border-muted',
  'focus-visible:border-ink focus-visible:ring-1 focus-visible:ring-ink',
  'aria-invalid:border-warn aria-invalid:focus-visible:ring-warn data-invalid:border-warn',
  'data-disabled:cursor-not-allowed data-disabled:bg-subtle data-disabled:text-muted data-readonly:bg-subtle',
)

export function TextInput({ className, ...props }: WithClass<ComponentProps<typeof Input>>) {
  return <Input {...props} className={cn(control, 'h-10', className)} />
}

export function TextArea({ className, ...props }: WithClass<ComponentProps<typeof Textarea>>) {
  return <Textarea {...props} className={cn(control, 'min-h-20 py-2 [field-sizing:content]', className)} />
}

/** Date in the Czech order (dd. mm. rrrr). Value is an ISO date string or null. */
export function DateField({ className, locale = 'cs-CZ', ...props }: WithClass<Omit<ComponentProps<typeof UiDateInput>, 'children'>>) {
  return (
    <UiDateInput
      {...props}
      locale={locale}
      className={cn(
        control,
        'inline-flex h-10 cursor-text items-center gap-px',
        'has-[input:focus-visible]:border-ink has-[input:focus-visible]:ring-1 has-[input:focus-visible]:ring-ink',
        className,
      )}
    >
      {({ segments }) =>
        segments.map((segment) => (
          <DateInputSegment
            key={segment.key}
            segment={segment}
            className={
              segment.editable
                ? 'rounded-sm bg-transparent px-0.5 text-center tabular-nums outline-none [field-sizing:content] focus:bg-subtle data-empty:text-muted'
                : 'text-muted'
            }
          />
        ))
      }
    </UiDateInput>
  )
}
