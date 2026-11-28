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

export type NavCounts = Partial<Record<MenuItem['to'], number>>

export function SidebarNav({ counts, onNavigate }: { counts?: NavCounts; onNavigate?: () => void }) {
  const uid = useId()
  const has = useHasPermission()
  const matchRoute = useMatchRoute()
  const items = menu.filter((m) => !m.permission || has(m.permission))
  const groups = [...new Set(items.map((m) => m.group))]

  return (
    <NavigationMenu aria-label="Hlavní menu" orientation="vertical">
      <NavigationMenuList className="m-0 flex list-none flex-col gap-5 p-0">
        {groups.map((group) => {
          const labelId = `${uid}-${group}`
          return (
            <li key={group} className="flex flex-col gap-1">
              <div id={labelId} className="px-3 text-label font-medium uppercase text-muted">
                {group}
              </div>
              <ul aria-labelledby={labelId} className="m-0 flex list-none flex-col gap-0.5 p-0">
                {items
                  .filter((m) => m.group === group)
                  .map((m) => {
                    const exact = m.to === '/'
                    const Icon = icons[m.to] ?? LayoutDashboard
                    const count = counts?.[m.to]
                    return (
                      <NavigationMenuItem key={m.to}>
                        <NavigationMenuLink
                          current={!!matchRoute({ to: m.to, fuzzy: !exact })}
                          onClick={onNavigate}
                          render={<Link to={m.to} activeOptions={{ exact }} state={exact ? EXPLICIT : undefined} />}
                          className="group/nav flex h-9 items-center gap-2.5 rounded-md border border-transparent px-3 text-body text-ink-2 no-underline outline-none transition-[background-color,border-color,color,box-shadow] duration-150 ease-(--ease-out) hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ink data-current:border-line data-current:bg-surface data-current:font-semibold data-current:text-ink data-current:shadow-card data-current:hover:bg-surface"
                        >
                          <NavigationMenuLinkIcon className="flex text-muted transition-colors duration-150 group-data-current/nav:text-ink">
                            <Icon size={16} strokeWidth={1.75} />
                          </NavigationMenuLinkIcon>
                          <span className="min-w-0 flex-1 truncate">{m.label}</span>
                          {count != null && (
                            <span className="text-caption font-normal tabular-nums text-muted">{count}</span>
                          )}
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
