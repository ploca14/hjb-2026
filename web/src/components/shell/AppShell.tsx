import { useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Navigate, Outlet, useMatchRoute } from '@tanstack/react-router'
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from '@ui-sdk/react/drawer'
import { Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { AiMount } from '../../app/ai-mount'
import { api, unwrap } from '../../app/api'
import { useHasPermission, useMe } from '../../app/auth'
import { P } from '../../app/permissions'
import { cn } from '../../lib/cn'
import { Logo, LogoMark } from '../brand/Logo'
import { IconButton } from '../ui/Button'
import { Toaster } from '../ui/toast'
import { RailTooltip } from './RailTooltip'
import { SidebarNav, type NavCounts } from './SidebarNav'
import { UserBlock } from './UserBlock'

const iconButton =
  'inline-flex size-9 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink outline-none transition-colors duration-150 ease-(--ease-out) hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ink'

const STORAGE_KEY = 'fabled.sidebar'
const WIDE = '(min-width: 1440px)'

type Context = 'board' | 'page'
type Prefs = Partial<Record<Context, 'collapsed' | 'expanded'>>

function readPrefs(): Prefs {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Prefs) : {}
  } catch {
    return {}
  }
}

function writePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Private mode or blocked storage: the choice just isn't remembered.
  }
}

const subscribeWide = (onChange: () => void) => {
  const query = window.matchMedia(WIDE)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/**
 * The kanban board and the rest of the app remember the sidebar separately, so expanding it on a page doesn't
 * squeeze the board. Without a choice it collapses on the board and below 1440 px.
 */
function useSidebarCollapsed() {
  const matchRoute = useMatchRoute()
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true)
  const context: Context = matchRoute({ to: '/kanban' }) ? 'board' : 'page'
  const [prefs, setPrefs] = useState(readPrefs)
  const pref = prefs[context]
  const collapsed = pref ? pref === 'collapsed' : context === 'board' || !wide
  const toggle = () => {
    const next = { ...prefs, [context]: collapsed ? 'expanded' : 'collapsed' } satisfies Prefs
    setPrefs(next)
    writePrefs(next)
  }
  return [collapsed, toggle] as const
}

function useNavCounts(): NavCounts {
  const has = useHasPermission()
  const { data: kpis } = useQuery({
    queryKey: ['series', 'kpis'],
    queryFn: async () => (await unwrap(api.GET('/api/series', { params: { query: { pageSize: 1 } } }))).kpis,
    enabled: has(P.seriesRead),
    staleTime: 60_000,
  })
  if (!kpis?.contouringOverdue) return {}
  return { '/': { value: kpis.contouringOverdue, label: 'nezakresleno včas', tone: 'warn' } }
}

export function AppShell() {
  const { data: me, isLoading } = useMe()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [collapsed, toggleCollapsed] = useSidebarCollapsed()
  const counts = useNavCounts()

  if (isLoading) return <div className="p-6 text-muted">Načítám…</div>
  if (!me) return <Navigate to="/login" replace />

  const toggleLabel = collapsed ? 'Rozbalit menu' : 'Sbalit menu'

  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 md:hidden">
        <Logo showOrg={false} />
        <Drawer side="left" open={drawerOpen} onOpenChange={setDrawerOpen}>
          <DrawerTrigger aria-label="Otevřít menu" className={iconButton}>
            <Menu size={20} strokeWidth={1.75} aria-hidden />
          </DrawerTrigger>
          <DrawerBackdrop className="fixed inset-0 m-0 size-full max-h-none max-w-none border-0 bg-ink/30 p-0" />
          <DrawerContent className="flex h-full w-[min(280px,85vw)] flex-col gap-6 bg-surface py-4 shadow-pop outline-none">
            <div className="flex items-start justify-between px-4">
              <Logo />
              <DrawerTitle className="sr-only">Navigace</DrawerTitle>
              <DrawerClose aria-label="Zavřít menu" className={iconButton}>
                <X size={20} strokeWidth={1.75} aria-hidden />
              </DrawerClose>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3">
              <SidebarNav counts={counts} onNavigate={() => setDrawerOpen(false)} />
            </div>
            <UserBlock me={me} />
          </DrawerContent>
        </Drawer>
      </header>

      <aside
        id="app-sidebar"
        data-collapsed={collapsed ? '' : undefined}
        className={cn(
          'group/sidebar sticky top-0 hidden h-screen shrink-0 flex-col gap-6 overflow-hidden border-r border-line bg-surface py-5 md:flex',
          'transition-[width] duration-200 ease-(--ease-out) motion-reduce:transition-none',
          collapsed ? 'w-16' : 'w-[264px]',
        )}
      >
        <div className={cn('flex items-center gap-2', collapsed ? 'flex-col px-2' : 'justify-between pr-3 pl-5')}>
          {collapsed ? <LogoMark size={32} /> : <Logo className="min-w-0 whitespace-nowrap" />}
          <RailTooltip label={toggleLabel}>
            <IconButton
              icon={collapsed ? PanelLeftOpen : PanelLeftClose}
              aria-label={toggleLabel}
              aria-controls="app-sidebar"
              size="sm"
              className="text-muted hover:text-ink"
              onClick={toggleCollapsed}
            />
          </RailTooltip>
        </div>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3">
          <SidebarNav counts={counts} collapsed={collapsed} />
        </div>
        <UserBlock me={me} collapsed={collapsed} />
      </aside>

      <main className={cn('min-w-0 flex-1 bg-canvas px-4 py-5 md:py-7', collapsed ? 'md:px-6' : 'md:px-8')}>
        <Outlet />
      </main>
      <Toaster />
      <AiMount />
    </div>
  )
}
