import { useNavigate } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { LogOut } from 'lucide-react'
import { useLogout, type Me } from '../../app/auth'
import { Avatar } from '../ui/Avatar'

export function UserBlock({ me }: { me: Me }) {
  const logout = useLogout()
  const navigate = useNavigate()
  const signOut = async () => {
    await logout.mutateAsync()
    await navigate({ to: '/login', replace: true })
  }
  return (
    <div className="flex flex-col gap-2 border-t border-line px-3 pt-3">
      <div className="flex items-center gap-2.5 px-1">
        <Avatar name={me.displayName} size="md" />
        <div className="min-w-0">
          <div className="truncate text-small font-medium text-ink">{me.displayName}</div>
          <div className="truncate text-caption text-muted">{me.roleDisplayName}</div>
        </div>
      </div>
      <Button
        onClick={signOut}
        data-agent-confirm="Odhlásí vás z aplikace."
        className="flex h-8 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 text-small whitespace-nowrap text-ink-2 outline-none transition-[color,background-color,opacity,scale] duration-150 ease-(--ease-out) hover:bg-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-ink data-pending:opacity-60"
      >
        <LogOut size={16} strokeWidth={1.75} aria-hidden className="text-muted" />
        Odhlásit se
      </Button>
    </div>
  )
}
