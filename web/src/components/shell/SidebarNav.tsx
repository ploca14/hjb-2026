import { useId } from 'react'
import { Link, useMatchRoute } from '@tanstack/react-router'
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuLinkIcon,
  NavigationMenuList,
} from '@ui-sdk/react/navigation-menu'
import {
  Activity,
  LayoutDashboard,
  Mail,
  Shield,
  SquareKanban,
  Table2,
  TriangleAlert,
  Upload,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { useHasPermission } from '../../app/auth'
import { menu, type MenuItem } from '../../app/menu'
import { EXPLICIT } from '../../features/series/views'
import { cn } from '../../lib/cn'
import { RailTooltip } from './RailTooltip'

const icons: Partial<Record<MenuItem['to'], LucideIcon>> = {
  '/': LayoutDashboard,
  '/kanban': SquareKanban,
  '/classic': Table2,
  '/import': Upload,
  '/dashboard': Activity,
  '/admin/users': Users,
  '/admin/roles': Shield,
  '/admin/data-issues': TriangleAlert,
  '/admin/outbox': Mail,
}

/** A number next to a menu item; `label` says what it counts ("nezakresleno včas"). */
export type NavCount = { value: number; label: string; tone?: 'warn' | 'neutral' }
export type NavCounts = Partial<Record<MenuItem['to'], NavCount>>

function CountBadge({ count, collapsed }: { count: NavCount; collapsed: boolean }) {
  const warn = count.tone === 'warn'
  return (
    <>
      <span
        aria-hidden
        title={`${count.value} ${count.label}`}
        className={cn(
          'grid place-items-center rounded-full font-semibold tabular-nums',
          collapsed
            ? 'absolute top-0 right-0 h-4 min-w-4 px-1 text-[10px] leading-none'
            : 'ml-auto h-5 min-w-5 px-1.5 text-caption',
          collapsed ? (warn ? 'bg-warn text-on-strong' : 'bg-ink text-on-strong') : warn ? 'bg-warn-bg text-ink' : 'bg-subtle text-ink-2',
        )}
      >
        {count.value}
      </span>
      <span className="sr-only">{`, ${count.value} ${count.label}`}</span>
    </>
  )
}

export function SidebarNav({ counts, collapsed = false, onNavigate }: { counts?: NavCounts; collapsed?: boolean; onNavigate?: () => void }) {
  const uid = useId()
  const has = useHasPermission()
  const matchRoute = useMatchRoute()
  const items = menu.filter((m) => !m.permission || has(m.permission))
  const groups = [...new Set(items.map((m) => m.group))]

  return (
    <NavigationMenu aria-label="Hlavní menu" orientation="vertical">
      <NavigationMenuList className={cn('m-0 flex list-none flex-col p-0', collapsed ? 'gap-3' : 'gap-5')}>
        {groups.map((group, groupIndex) => {
          const labelId = `${uid}-${group}`
          return (
            <li key={group} className="flex flex-col gap-1">
              <div id={labelId} className={collapsed ? 'sr-only' : 'px-3 text-label font-medium whitespace-nowrap text-muted uppercase'}>
                {group}
              </div>
              {collapsed && groupIndex > 0 && <div aria-hidden className="mx-2 mb-2 h-px bg-line" />}
              <ul aria-labelledby={labelId} className="m-0 flex list-none flex-col gap-0.5 p-0">
                {items
                  .filter((m) => m.group === group)
                  .map((m) => {
                    const exact = m.to === '/'
                    const Icon = icons[m.to] ?? LayoutDashboard
                    const count = counts?.[m.to]
                    return (
                      <NavigationMenuItem key={m.to}>
                        <RailTooltip enabled={collapsed} label={count ? `${m.label} · ${count.value} ${count.label}` : m.label}>
                          <NavigationMenuLink
                            current={!!matchRoute({ to: m.to, fuzzy: !exact })}
                            onClick={onNavigate}
                            render={<Link to={m.to} activeOptions={{ exact }} state={exact ? EXPLICIT : undefined} />}
                            className={cn(
                              'group/nav relative flex h-9 items-center gap-2.5 rounded-md border border-transparent text-body whitespace-nowrap text-ink-2 no-underline outline-none',
                              'transition-[background-color,border-color,color,box-shadow] duration-150 ease-(--ease-out) hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ink',
                              'data-current:border-line data-current:bg-surface data-current:font-semibold data-current:text-ink data-current:shadow-card data-current:hover:bg-surface',
                              collapsed ? 'w-10 justify-center px-0' : 'px-3',
                            )}
                          >
                            <NavigationMenuLinkIcon className="flex text-muted transition-colors duration-150 group-data-current/nav:text-ink">
                              <Icon size={collapsed ? 18 : 16} strokeWidth={1.75} />
                            </NavigationMenuLinkIcon>
                            {/* Collapsed, the label stays in place but transparent: it still names the link. */}
                            <span className={collapsed ? 'absolute inset-0 overflow-hidden opacity-0' : 'min-w-0 flex-1 truncate'}>{m.label}</span>
                            {count != null && <CountBadge count={count} collapsed={collapsed} />}
                          </NavigationMenuLink>
                        </RailTooltip>
                      </NavigationMenuItem>
                    )
                  })}
              </ul>
            </li>
          )
        })}
      </NavigationMenuList>
    </NavigationMenu>
  )
}
