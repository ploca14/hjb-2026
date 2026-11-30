import { useState } from 'react'
import { Navigate, Outlet, useRouter } from '@tanstack/react-router'
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from '@ui-sdk/react/drawer'
import { Menu, X } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { AiMount } from '../../app/ai-mount'
import { NotificationBell } from '../../app/NotificationBell'
import { useHasPermission, useMe, type Me } from '../../app/auth'
import { P } from '../../app/permissions'
import { usePilotStatus } from '../../app/pilot'
import { PilotBanner } from './PilotBanner'
import { useMyTasks } from '../../features/my/myWork'
import { useSeriesKpis } from '../../features/overview/useSeriesKpis'
import { Logo } from '../brand/Logo'
import { Toaster } from '../ui/toast'
import { SidebarNav, type NavCounts } from './SidebarNav'
import { UserBlock } from './UserBlock'
import { useSlashToSearch } from './useSlashToSearch'

const iconButton =
  'inline-flex size-9 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink outline-none transition-colors duration-150 ease-(--ease-out) hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ink'

function useNavCounts(): NavCounts {
  const has = useHasPermission()
  const { data: kpis } = useSeriesKpis(has(P.seriesRead))
  const { tasks } = useMyTasks()
  const counts: NavCounts = {}
  if (kpis?.contouringOverdue) counts['/'] = { value: kpis.contouringOverdue, label: 'nezakresleno včas', tone: 'warn' }
  if (tasks?.length && has(P.stepComplete)) {
    const late = tasks.filter((t) => t.step.isLate).length
    counts['/my/tasks'] = {
      value: tasks.length,
      label: tasks.length === 1 ? 'otevřený krok' : 'otevřených kroků',
      tone: late ? 'warn' : 'neutral',
      hint: late ? `${late} z nich po termínu.` : 'Kroky přiřazené vám, které čekají na dokončení.',
    }
  }
  return counts
}

/**
 * Signed out while a page is open (the session expired): to the login page, which brings the person back here, as the
 * `_app` guard does. The page is read once, so the redirect doesn't follow the navigation it starts.
 */
function ToLogin() {
  const router = useRouter()
  const [here] = useState(() => router.state.location.href)
  // Already on the way there (main.tsx's session-expired handler navigated first, with the redirect).
  if (here.startsWith('/login')) return null
  return <Navigate to="/login" search={{ redirect: here === '/' ? undefined : here }} replace />
}

export function AppShell() {
  const { data: me, isLoading } = useMe()
  if (isLoading) return <div className="p-6 text-muted">Načítám…</div>
  if (!me) return <ToLogin />
  if (me.mustChangePassword) return <ForcedPasswordShell me={me} />
  return <FullShell me={me} />
}

/** Until the person changes the password the server answers only that page: no menu, no data requests, just the page and "Odhlásit se". */
function ForcedPasswordShell({ me }: { me: Me }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-full flex-col">
        <header className="flex h-(--app-bar,57px) items-center justify-between border-b border-line bg-surface px-4 py-2.5 md:px-8">
          <Logo />
          <UserBlock me={me} compact />
        </header>
        <main className="min-w-0 flex-1 bg-canvas px-4 py-5 md:px-8 md:py-7">
          <Outlet />
        </main>
        <Toaster />
      </div>
    </MotionConfig>
  )
}

/** Fixed 264 px sidebar from 768 px up, a drawer below. Every page gets the same padding and full width. */
function FullShell({ me }: { me: Me }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const counts = useNavCounts()
  const { data: pilot } = usePilotStatus()
  useSlashToSearch()

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-full flex-col [--app-bar:57px] md:flex-row">
        <header className="sticky top-0 z-30 flex h-(--app-bar) items-center justify-between border-b border-line bg-surface px-4 py-2.5 md:hidden">
          <Logo showOrg={false} />
          <div className="flex items-center gap-1">
            {!pilot?.isMirror && <NotificationBell />}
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
          </div>
        </header>

        <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 flex-col gap-6 border-r border-line bg-surface pt-5 pb-3 md:flex">
          <div className="px-5">
            <Logo className="min-w-0 whitespace-nowrap" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3">
            <SidebarNav counts={counts} />
          </div>
          {/* Upozornění sits in the footer right above the profile (Milan, 28. 11.), styled as a menu row with its count. */}
          <div className="flex flex-col gap-3">
            {!pilot?.isMirror && <div className="px-3"><NotificationBell variant="nav" /></div>}
            <UserBlock me={me} />
          </div>
        </aside>

        {/* --sticky-top: where page-sticky heads (table header row, board column headers) stop, below the mobile app bar. */}
        <main className="min-w-0 flex-1 bg-canvas px-4 py-5 [--sticky-top:var(--app-bar)] md:px-8 md:py-7 md:[--sticky-top:0px]">
          <PilotBanner />
          <Outlet />
        </main>
        <Toaster />
        <AiMount />
      </div>
    </MotionConfig>
  )
}
