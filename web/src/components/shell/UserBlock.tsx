import { useNavigate } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { LogOut } from 'lucide-react'
import { useLogout, type Me } from '../../app/auth'
import { cn } from '../../lib/cn'
import { Avatar } from '../ui/Avatar'
import { RailTooltip } from './RailTooltip'

export function UserBlock({ me, collapsed = false }: { me: Me; collapsed?: boolean }) {
  const logout = useLogout()
  const navigate = useNavigate()
  const signOut = async () => {
    await logout.mutateAsync()
    await navigate({ to: '/login', replace: true })
  }
  return (
    <div className={cn('flex flex-col gap-2 border-t border-line pt-3', collapsed ? 'items-center px-2' : 'px-3')}>
      <div className={cn('flex items-center gap-2.5', collapsed ? 'justify-center' : 'px-1')} title={collapsed ? `${me.displayName}, ${me.roleDisplayName}` : undefined}>
        <Avatar name={me.displayName} size="md" />
        {!collapsed && (
          <div className="min-w-0">
            <div className="truncate text-small font-medium text-ink">{me.displayName}</div>
            <div className="truncate text-caption text-muted">{me.roleDisplayName}</div>
          </div>
        )}
      </div>
      {/* The tooltip must not repeat „Odhlásit se“: the transparent label already carries it. */}
      <RailTooltip enabled={collapsed} label={`Odhlásit (${me.displayName})`}>
        <Button
          onClick={signOut}
          className={cn(
            'relative flex h-8 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent text-small whitespace-nowrap text-ink-2 outline-none',
            'transition-colors duration-150 ease-(--ease-out) hover:bg-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-ink data-pending:opacity-60',
            collapsed ? 'size-10 justify-center px-0' : 'px-2',
          )}
        >
          <LogOut size={collapsed ? 18 : 16} strokeWidth={1.75} aria-hidden className="text-muted" />
          <span className={collapsed ? 'absolute inset-0 overflow-hidden opacity-0' : undefined}>Odhlásit se</span>
        </Button>
      </RailTooltip>
    </div>
  )
}
