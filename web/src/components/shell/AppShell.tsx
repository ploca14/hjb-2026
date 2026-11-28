import { useState } from 'react'
import { Navigate, Outlet } from '@tanstack/react-router'
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from '@ui-sdk/react/drawer'
import { Menu, X } from 'lucide-react'
import { useMe } from '../../app/auth'
import { Logo } from '../brand/Logo'
import { SidebarNav, type NavCounts } from './SidebarNav'
import { UserBlock } from './UserBlock'

const iconButton =
  'inline-flex size-9 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink outline-none transition-colors duration-150 ease-(--ease-out) hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ink'

export function AppShell({ counts }: { counts?: NavCounts }) {
  const { data: me, isLoading } = useMe()
  const [drawerOpen, setDrawerOpen] = useState(false)

  if (isLoading) return <div className="p-6 text-muted">Načítám…</div>
  if (!me) return <Navigate to="/login" replace />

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

      <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 flex-col gap-6 border-r border-line bg-surface py-5 md:flex">
        <div className="px-5">
          <Logo />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3">
          <SidebarNav counts={counts} />
        </div>
        <UserBlock me={me} />
      </aside>

      <main className="min-w-0 flex-1 bg-canvas px-4 py-5 md:px-8 md:py-7">
        <Outlet />
      </main>
    </div>
  )
}
