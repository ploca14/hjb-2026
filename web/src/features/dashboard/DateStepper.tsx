import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  DatePicker,
  DatePickerContent,
  DatePickerInput,
  DatePickerTrigger,
} from '@ui-sdk/react/date-picker'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton, focusRing } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import { WEEKDAY_SHORT, addDays, weekdayOf } from './data'

const navButton = cn(
  'grid size-8 cursor-pointer place-items-center rounded-md text-ink hover:bg-subtle data-disabled:cursor-not-allowed data-disabled:opacity-40',
  focusRing,
)

/**
 * ‹ [út 1. 12. 2026 📅] › — the day the page shows, always written out with its weekday. The middle is a real date
 * field (UI SDK Date Picker): type „1.12.2026“ and Enter, or open the calendar. The arrows step one day.
 * No „Dnes / Včera“ badges: the date itself says which day it is.
 */
export function DateStepper({ value, onChange, max }: { value: string; onChange: (day: string) => void; max?: string }) {
  return (
    <div className="flex items-center gap-2">
      <IconButton variant="secondary" icon={ChevronLeft} aria-label="Předchozí den" onClick={() => onChange(addDays(value, -1))} />
      <DatePicker
        value={value}
        onValueChange={(next) => {
          if (typeof next === 'string') onChange(next)
        }}
        locale="cs-CZ"
        weekStartsOn={1}
        max={max}
        fixedWeeks
        showOutsideDays
        className={cn(
          'flex h-10 items-center rounded-md border border-line-strong bg-surface pl-3 text-ink',
          'outline-ink has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 data-invalid:border-warn',
        )}
      >
        <span aria-hidden className="w-5 text-body font-medium text-muted">
          {WEEKDAY_SHORT[weekdayOf(value)]}
        </span>
        <DatePickerInput
          aria-label="Vybraný den"
          className="h-full w-[6.5rem] min-w-0 border-0 bg-transparent p-0 text-body font-semibold text-ink tabular-nums outline-none"
        />
        <DatePickerTrigger
          aria-label="Vybrat den v kalendáři"
          className={cn(
            'mr-1 grid size-8 cursor-pointer place-items-center rounded-sm text-ink-2 hover:bg-subtle hover:text-ink data-open:bg-subtle',
            focusRing,
          )}
        >
          <CalendarDays aria-hidden size={18} />
        </DatePickerTrigger>
        <DatePickerContent
          aria-label="Kalendář"
          sideOffset={6}
          align="end"
          collisionPadding={12}
          className={cn(
            'z-50 m-0 w-[18rem] rounded-lg border border-line bg-surface p-3 text-ink shadow-pop',
            'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
            'data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-100',
            'motion-safe:data-starting-style:scale-[0.97] motion-safe:data-ending-style:scale-[0.97]',
          )}
        >
          <div className="mb-2 flex items-center justify-between">
            <CalendarPrevious aria-label="Předchozí měsíc" className={navButton}>
              <ChevronLeft aria-hidden size={16} />
            </CalendarPrevious>
            <CalendarHeading className="text-body font-semibold first-letter:uppercase" />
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
                  className={cn(
                    'h-9 w-9 cursor-pointer rounded-md p-0 text-center align-middle text-small tabular-nums text-ink outline-none',
                    'hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink',
                    'data-outside:text-muted/70 data-today:font-semibold data-today:underline data-today:underline-offset-4',
                    'data-selected:bg-action data-selected:font-semibold data-selected:text-on-strong data-selected:hover:bg-action-hover',
                    'data-disabled:cursor-not-allowed data-disabled:text-line-strong data-disabled:hover:bg-transparent',
                  )}
                />
              )}
            </CalendarWeeks>
          </CalendarGrid>
        </DatePickerContent>
      </DatePicker>
      <IconButton
        variant="secondary"
        icon={ChevronRight}
        aria-label="Další den"
        disabled={max != null && value >= max}
        onClick={() => onChange(addDays(value, 1))}
      />
    </div>
  )
}
