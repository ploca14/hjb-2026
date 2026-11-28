import { Popover, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Button, IconButton, focusRing } from '../../components/ui/Button'
import { CalendarPopoverContent, MonthCalendar } from '../../components/ui/DatePicker'
import { cn } from '../../lib/cn'
import { dayFull, stepWorkday } from './data'

/** How a day change was asked for: the table only slides its columns for a pointer, never for a key press. */
export type DaySource = 'pointer' | 'key'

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
          <CalendarPopoverContent
            // lines up with the whole control's right edge; focus starts on the selected day, so arrows move by day
            anchor="[data-day-control]"
            initialFocus="[data-slot=calendar-day][data-selected]"
            sideOffset={6}
            align="end"
            collisionPadding={12}
          >
            <PopoverTitle className="sr-only">Kalendář</PopoverTitle>
            <MonthCalendar
              value={value}
              onPick={(v) => {
                setOpen(false)
                onChange(v, 'pointer')
              }}
              max={latest}
              unavailable={{ weekday: [0, 6] }}
            />
            <p className="m-0 mt-2 border-t border-line pt-2 text-caption text-muted">Víkendy se přeskakují. Data z ARIA jsou do {dayFull(latest)}.</p>
          </CalendarPopoverContent>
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
