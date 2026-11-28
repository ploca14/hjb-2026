import {
  Calendar,
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from '@ui-sdk/react/calendar'
import { DateInput } from '@ui-sdk/react/date-input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { isWorkingDay } from '../../lib/workingDays'
import { focusRing } from './Button'
import { DateSegments } from './Field'

const navButton = cn(
  'grid size-8 cursor-pointer place-items-center rounded-md text-ink hover:bg-subtle data-disabled:cursor-not-allowed data-disabled:opacity-40',
  focusRing,
)

const calendarPopover = cn(
  'z-50 m-0 w-[18rem] rounded-lg border border-line bg-surface p-3 text-ink shadow-pop',
  // Scales from where it opened; under reduced motion only the fade stays.
  'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
  'data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-100',
  'motion-safe:data-starting-style:scale-[0.97] motion-safe:data-ending-style:scale-[0.97] motion-reduce:transition-opacity',
)

/** The popup a month calendar sits in, for DatePickerField and the Dashboard's day control. */
export function CalendarPopoverContent({ className, ...props }: Omit<ComponentProps<typeof PopoverContent>, 'className'> & { className?: string }) {
  return <PopoverContent {...props} className={cn(calendarPopover, className)} />
}

/**
 * One month in Czech, weeks from Monday, as in the Dashboard's day picker. `offDay` greys out days the clinic doesn't
 * work (they stay selectable); `unavailable` days can't be picked at all.
 */
export function MonthCalendar({
  value,
  onPick,
  offDay,
  ...props
}: Omit<ComponentProps<typeof Calendar>, 'value' | 'onValueChange' | 'children' | 'mode'> & {
  value: string | null
  onPick: (date: string) => void
  offDay?: (date: string) => boolean
}) {
  return (
    <Calendar
      {...props}
      value={value}
      onValueChange={(v) => {
        if (typeof v === 'string') onPick(v)
      }}
      locale="cs-CZ"
      weekStartsOn={1}
      fixedWeeks
      showOutsideDays
    >
      <div className="mb-2 flex items-center justify-between">
        <CalendarPrevious aria-label="Předchozí měsíc" className={navButton}>
          <ChevronLeft aria-hidden size={16} />
        </CalendarPrevious>
        <CalendarHeading className="m-0 text-body font-semibold first-letter:uppercase" />
        <CalendarNext aria-label="Další měsíc" className={navButton}>
          <ChevronRight aria-hidden size={16} />
        </CalendarNext>
      </div>
      <CalendarGrid className="w-full border-collapse">
        <CalendarWeekdays>
          {(index) => <CalendarWeekday index={index} className="pb-1 text-center text-label font-medium text-muted uppercase" />}
        </CalendarWeekdays>
        <CalendarWeeks>
          {(cell) => (
            <CalendarDay
              value={cell.date}
              data-off={offDay?.(cell.date) || undefined}
              className={cn(
                'h-9 w-9 cursor-pointer rounded-md p-0 text-center align-middle text-small tabular-nums text-ink outline-none',
                'hover:bg-subtle focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[-2px] focus-visible:outline-ink',
                'data-outside:text-muted/70 data-today:font-semibold data-today:underline data-today:underline-offset-4',
                'data-off:not-data-selected:not-data-disabled:not-data-unavailable:text-muted',
                'data-selected:bg-action data-selected:font-semibold data-selected:text-on-strong data-selected:hover:bg-action-hover',
                'data-disabled:cursor-not-allowed data-disabled:text-line-strong data-disabled:hover:bg-transparent',
                'data-unavailable:cursor-not-allowed data-unavailable:text-line-strong data-unavailable:hover:bg-transparent',
              )}
            />
          )}
        </CalendarWeeks>
      </CalendarGrid>
    </Calendar>
  )
}

const isOffDay = (date: string) => !isWorkingDay(date)

/**
 * A typed date (dd. mm. rrrr, segment by segment) with a calendar button inside the same 40 px box. Alt+↓ in the
 * date opens the calendar too. `month` is where an empty field's calendar opens (e.g. the CT date for Konturace),
 * `min` greys out the days before it in the calendar only; typing stays free and the form's check explains it.
 */
export function DatePickerField({
  label,
  value,
  onValueChange,
  onBlur,
  min,
  month,
  footer,
  className,
}: {
  /** The field's label, for the calendar button's name: „CT simulace: vybrat v kalendáři“. */
  label: string
  value: string | null
  onValueChange: (value: string | null) => void
  onBlur?: () => void
  min?: string | null
  month?: string | null
  footer?: ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const start = value ?? month ?? undefined
  return (
    <div
      ref={setBox}
      onKeyDown={(e) => {
        if (e.altKey && e.key === 'ArrowDown') {
          e.preventDefault()
          setOpen(true)
        }
      }}
      className={cn(
        'flex h-10 w-full min-w-0 items-center rounded-md border border-line-strong bg-surface p-[3px] pl-3 text-body text-ink',
        'transition-[border-color,box-shadow] duration-150 ease-out hover:border-muted',
        'has-[input:focus-visible]:border-ink has-[input:focus-visible]:ring-1 has-[input:focus-visible]:ring-ink',
        'has-[[aria-invalid=true]]:border-warn has-[[data-invalid]]:border-warn',
        className,
      )}
    >
      <DateInput
        locale="cs-CZ"
        value={value}
        onValueChange={(v) => onValueChange(v)}
        onBlur={onBlur}
        className="inline-flex min-w-0 flex-1 cursor-text items-center gap-px outline-none"
      >
        {({ segments }) => <DateSegments segments={segments} />}
      </DateInput>
      <Popover open={open} onOpenChange={setOpen}>
        {/* 32 px inside the 40 px box: radius 10 − 1 (border) − 3 (padding) = 6 px. */}
        <PopoverTrigger
          aria-label={`${label}: vybrat v kalendáři`}
          className={cn(
            'grid size-8 shrink-0 cursor-pointer place-items-center rounded-[6px] border-0 bg-transparent text-ink-2',
            'transition-colors duration-150 ease-out hover:bg-subtle hover:text-ink data-open:bg-subtle data-open:text-ink motion-reduce:transition-none',
            focusRing,
          )}
        >
          <CalendarDays aria-hidden size={16} />
        </PopoverTrigger>
        <CalendarPopoverContent
          anchor={box}
          // Focus lands on the chosen day, else on the day the calendar opened for, so arrows move by day at once.
          initialFocus={
            start ? `[data-slot=calendar-day][data-value="${start}"]:not([data-outside])` : '[data-slot=calendar-day][data-today]'
          }
          sideOffset={6}
          align="start"
          collisionPadding={12}
        >
          <PopoverTitle className="sr-only">{label}</PopoverTitle>
          <MonthCalendar
            value={value}
            defaultMonth={start?.slice(0, 7)}
            min={min ?? undefined}
            offDay={isOffDay}
            onPick={(v) => {
              setOpen(false)
              onValueChange(v)
              onBlur?.()
            }}
          />
          {footer && <div className="mt-2 border-t border-line pt-2 text-caption text-muted">{footer}</div>}
        </CalendarPopoverContent>
      </Popover>
    </div>
  )
}
