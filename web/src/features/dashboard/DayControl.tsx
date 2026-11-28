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
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Button, IconButton, focusRing } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import { dayFull, stepWorkday } from './data'

/** How a day change was asked for: the table only slides its columns for a pointer, never for a key press. */
export type DaySource = 'pointer' | 'key'

const navButton = cn(
  'grid size-8 cursor-pointer place-items-center rounded-md text-ink hover:bg-subtle data-disabled:cursor-not-allowed data-disabled:opacity-40',
  focusRing,
)

/** Inner parts of the 40 px group: 32 px, radius 10 − 1 (border) − 3 (padding) = 6 px. */
const inner = 'h-8 rounded-[6px]'

/**
 * [Dnes] [‹ │ 📅 pá 27. 11. 2026 │ ›]: two 40 px controls with the same border and radius. The arrows step one
 * working day (weekends are skipped), the date opens a month calendar, „Dnes“ goes back to today. The date part
 * has a fixed width, so the arrows never move when the weekday or the number of digits changes.
 */
export function DayControl({
  value,
  today,
  latest,
  onChange,
}: {
  value: string
  /** The page's „today“ (a weekend already moved to Friday, capped at `latest`). */
  today: string
  /** The last day with data: later days can't be chosen. */
  latest: string
  onChange: (day: string, source: DaySource) => void
}) {
  const [open, setOpen] = useState(false)
  const next = stepWorkday(value, 1)
  return (
    <div className="flex items-center gap-2">
      <Button variant="secondary" disabled={value === today} onClick={() => onChange(today, 'pointer')}>
        Dnes
      </Button>
      <div data-day-control="" role="group" aria-label="Vybraný den" className="flex h-10 shrink-0 items-center rounded-md border border-line-strong bg-surface p-[3px] text-ink">
        <IconButton
          size="sm"
          icon={ChevronLeft}
          aria-label="Předchozí pracovní den"
          className={cn(inner, 'w-8')}
          onClick={() => onChange(stepWorkday(value, -1), 'pointer')}
        />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            aria-label={`Vybraný den ${dayFull(value)}, otevřít kalendář`}
            className={cn(
              inner,
              'flex w-[9.75rem] cursor-pointer items-center justify-center gap-2 border-0 bg-transparent px-2 text-body font-semibold text-ink tabular-nums',
              'transition-colors duration-150 ease-out hover:bg-subtle data-open:bg-subtle motion-reduce:transition-none',
              focusRing,
            )}
          >
            <CalendarDays aria-hidden size={16} className="shrink-0 text-ink-2" />
            {dayFull(value)}
          </PopoverTrigger>
          <PopoverContent
            // lines up with the whole control's right edge; focus starts on the selected day, so arrows move by day
            anchor="[data-day-control]"
            initialFocus="[data-slot=calendar-day][data-selected]"
            sideOffset={6}
            align="end"
            collisionPadding={12}
            className={cn(
              'z-50 m-0 w-[18rem] rounded-lg border border-line bg-surface p-3 text-ink shadow-pop',
              // Scales from the date it opened from; under reduced motion only the fade stays.
              'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
              'data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-100',
              'motion-safe:data-starting-style:scale-[0.97] motion-safe:data-ending-style:scale-[0.97] motion-reduce:transition-opacity',
            )}
          >
            <PopoverTitle className="sr-only">Kalendář</PopoverTitle>
            <Calendar
              value={value}
              onValueChange={(v) => {
                if (typeof v !== 'string') return
                setOpen(false)
                onChange(v, 'pointer')
              }}
              locale="cs-CZ"
              weekStartsOn={1}
              max={latest}
              unavailable={{ weekday: [0, 6] }}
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
                      className={cn(
                        'h-9 w-9 cursor-pointer rounded-md p-0 text-center align-middle text-small tabular-nums text-ink outline-none',
                        'hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink',
                        'data-outside:text-muted/70 data-today:font-semibold data-today:underline data-today:underline-offset-4',
                        'data-selected:bg-action data-selected:font-semibold data-selected:text-on-strong data-selected:hover:bg-action-hover',
                        'data-disabled:cursor-not-allowed data-disabled:text-line-strong data-disabled:hover:bg-transparent',
                        'data-unavailable:cursor-not-allowed data-unavailable:text-line-strong data-unavailable:hover:bg-transparent',
                      )}
                    />
                  )}
                </CalendarWeeks>
              </CalendarGrid>
            </Calendar>
            <p className="m-0 mt-2 border-t border-line pt-2 text-caption text-muted">Víkendy se přeskakují. Data z ARIA jsou do {dayFull(latest)}.</p>
          </PopoverContent>
        </Popover>
        <IconButton
          size="sm"
          icon={ChevronRight}
          aria-label="Další pracovní den"
          className={cn(inner, 'w-8')}
          disabled={next > latest}
          onClick={() => onChange(next, 'pointer')}
        />
      </div>
    </div>
  )
}
