import { Menu, MenuCheckboxItem, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuItemIndicator, MenuSeparator, MenuTrigger } from '@ui-sdk/react/menu'
import { Check, Columns3 } from 'lucide-react'
import { buttonClass } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import type { SeriesColumn } from './columns'
import type { useColumnVisibility } from './useColumnVisibility'

const itemClass = cn(
  'flex h-8 cursor-pointer items-center gap-2 rounded-sm pr-3 pl-2 text-small text-ink outline-none select-none',
  'data-highlighted:bg-subtle data-disabled:cursor-not-allowed data-disabled:text-muted',
)

/** „Sloupce“: show or hide table columns. A UI SDK menu, so the agent can toggle columns too. */
export function ColumnMenu({ columns, visibility }: { columns: SeriesColumn[]; visibility: ReturnType<typeof useColumnVisibility> }) {
  const hidden = columns.filter((c) => !visibility.isVisible(c)).length
  return (
    <Menu onCheckedChange={(checked, details) => visibility.setVisible(String(details.value), checked)}>
      <MenuTrigger className={buttonClass({ variant: 'ghost', size: 'sm' })}>
        <Columns3 aria-hidden size={16} className="shrink-0" />
        Sloupce
        {hidden > 0 && <span className="sr-only"> ({hidden} skryté)</span>}
      </MenuTrigger>
      <MenuContent
        sideOffset={4}
        align="end"
        className={cn(
          'm-0 min-w-52 rounded-md border border-line bg-surface p-1 text-ink shadow-pop',
          'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
          'data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-100',
          'motion-reduce:transition-opacity',
        )}
      >
        <MenuGroup>
          <MenuGroupLabel className="px-2 pt-1.5 pb-1 text-label font-semibold text-muted uppercase">Zobrazené sloupce</MenuGroupLabel>
          {columns.map((c) => (
            <MenuCheckboxItem key={c.id} value={c.id} checked={visibility.isVisible(c)} disabled={c.locked} className={itemClass}>
              <MenuItemIndicator keepMounted className="inline-flex size-4 shrink-0 items-center justify-center">
                <Check aria-hidden size={14} />
              </MenuItemIndicator>
              {c.header}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
        {visibility.customised && (
          <>
            <MenuSeparator className="mx-1 my-1 h-px bg-line" />
            <MenuItem value="reset" onSelect={visibility.reset} className={cn(itemClass, 'pl-8')}>
              Výchozí sloupce
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}
