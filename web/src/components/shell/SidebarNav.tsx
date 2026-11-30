import { useId } from 'react'
import { Link, useLocation, useMatchRoute } from '@tanstack/react-router'
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuLinkIcon,
  NavigationMenuList,
} from '@ui-sdk/react/navigation-menu'
import { Activity, Archive, ChartColumn, Crosshair, LayoutDashboard, LayoutGrid, ListTree, Mail, Shield, Trash2, TriangleAlert, Upload, UserRound, Users, type LucideIcon } from 'lucide-react'
import { ORIGINS, originTarget, type Origin } from '../../features/detail/origin'
import { aiMenu } from '../../app/ai-mount'
import { useHasPermission, useMe } from '../../app/auth'
import { menu, type MenuItem } from '../../app/menu'
import { cn } from '../../lib/cn'
import { Tooltip } from '../ui/Tooltip'

const icons: Partial<Record<MenuItem['to'], LucideIcon>> = {
  '/my/tasks': Crosshair,
  '/my/patients': UserRound,
  '/ai/dashboard': LayoutGrid,
  '/': LayoutDashboard,
  '/archive': Archive,
  '/import': Upload,
  '/dashboard': Activity,
  '/statistics': ChartColumn,
  '/admin/users': Users,
  '/admin/roles': Shield,
  '/admin/lookups': ListTree,
  '/admin/data-issues': TriangleAlert,
  '/admin/deleted-series': Trash2,
  '/admin/outbox': Mail,
}

/** A number next to a menu item; `label` says what it counts ("nezakresleno včas"), `hint` explains it on hover. */
export type NavCount = { value: number; label: string; tone?: 'warn' | 'neutral'; hint?: string }

const countHints: Record<string, string> = {
  'nezakresleno včas':
    'Série, kde konturace není hotová a datum zakreslení už minulo. Na Přehledu sérií je najdete pod filtrem „Po termínu“.',
}
export type NavCounts = Partial<Record<MenuItem['to'], NavCount>>

function CountBadge({ count }: { count: NavCount }) {
  return (
    <>
      <Tooltip
        aria-hidden
        side="right"
        content={
          <span className="flex flex-col gap-0.5">
            <span className="font-semibold">{`${count.value} ${count.label}`}</span>
            {(count.hint ?? countHints[count.label]) && <span className="text-on-strong/75">{count.hint ?? countHints[count.label]}</span>}
          </span>
        }
        className={cn(
          'ml-auto grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-caption font-semibold tabular-nums',
          count.tone === 'warn' ? 'bg-warn-bg text-ink' : 'bg-subtle text-ink-2',
        )}
      >
        {count.value}
      </Tooltip>
      <span className="sr-only">{`, ${count.value} ${count.label}`}</span>
    </>
  )
}

/** Series detail and the new-series form belong under Přehled sérií. */
const isSeriesPath = (path: string) => path === '/' || path.startsWith('/series/')

export function SidebarNav({ counts, onNavigate }: { counts?: NavCounts; onNavigate?: () => void }) {
  const uid = useId()
  const has = useHasPermission()
  const { data: me } = useMe()
  const matchRoute = useMatchRoute()
  const pathname = useLocation({ select: (l) => l.pathname })
  // AI pages after the core items, so the groups keep the core menu's order.
  const items = [...menu, ...aiMenu].filter((m) => !m.permission || has(m.permission))
  const groups = [...new Set(items.map((m) => m.group))]
  // A series opened from a personal list (?od=) keeps that list highlighted, not Přehled sérií.
  const od = useLocation({ select: (l) => (l.search as { od?: string }).od })
  const origin = pathname.startsWith('/series/') && ORIGINS.includes(od as Origin) ? originTarget[od as Origin].to : undefined
  const isCurrent = (to: MenuItem['to']) => {
    if (origin) return to === origin
    return to === '/' ? isSeriesPath(pathname) : !!matchRoute({ to, fuzzy: true })
  }

  return (
    <NavigationMenu aria-label="Hlavní menu" orientation="vertical">
      <NavigationMenuList className="m-0 flex list-none flex-col gap-5 p-0">
        {groups.map((group) => {
          const labelId = `${uid}-${group}`
          return (
            <li key={group} className="flex flex-col gap-1">
              <div id={labelId} className="px-3 text-label font-medium whitespace-nowrap text-muted uppercase">
                {group}
              </div>
              <ul aria-labelledby={labelId} className="m-0 flex list-none flex-col gap-0.5 p-0">
                {items
                  .filter((m) => m.group === group)
                  .map((m) => {
                    const Icon = icons[m.to] ?? LayoutDashboard
                    const count = counts?.[m.to]
                    const current = isCurrent(m.to)
                    return (
                      <NavigationMenuItem key={m.to}>
                        <NavigationMenuLink
                          current={current}
                          onClick={onNavigate}
                          render={<Link to={m.to} />}
                          className={cn(
                            'group/nav relative isolate flex h-9 items-center gap-2.5 rounded-md px-3 text-body whitespace-nowrap text-ink-2 no-underline outline-none',
                            'transition-[background-color,color] duration-150 ease-(--ease-out) hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ink',
                            'data-current:font-semibold data-current:text-ink data-current:hover:bg-transparent',
                          )}
                        >
                          {/* Instant on purpose: navigation is frequent and the next route's mount would starve a sliding highlight. */}
                          {current && (
                            <span aria-hidden className="absolute inset-0 -z-10 rounded-md border border-line bg-surface shadow-card" />
                          )}
                          <NavigationMenuLinkIcon className="flex text-muted transition-colors duration-150 group-data-current/nav:text-ink">
                            <Icon size={16} strokeWidth={1.75} />
                          </NavigationMenuLinkIcon>
                          <span className="min-w-0 flex-1 truncate">{(me && m.roleLabels?.[me.roleName]) ?? m.label}</span>
                          {count != null && <CountBadge count={count} />}
                        </NavigationMenuLink>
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
