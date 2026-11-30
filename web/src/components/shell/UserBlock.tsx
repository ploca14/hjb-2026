import { useNavigate } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { KeyRound, LogOut } from 'lucide-react'
import { useLogout, type Me } from '../../app/auth'
import { Avatar } from '../ui/Avatar'
import { ButtonLink } from '../ui/ButtonLink'

/** `compact`: only the logout row (the forced password change page has no profile menu). */
export function UserBlock({ me, compact }: { me: Me; compact?: boolean }) {
  const logout = useLogout()
  const navigate = useNavigate()
  const signOut = async () => {
    await logout.mutateAsync()
    await navigate({ to: '/login', replace: true })
  }
  // The logout row is a menu row like Upozornění above (h-9, px-3, 16 px icon), so its icon sits on the same line as
  // theirs and the avatar centres on it.
  if (compact)
    return (
      <div className="flex items-center gap-3">
        <span className="truncate text-small text-ink-2">{me.displayName}</span>
        <Button
          onClick={signOut}
          data-agent-confirm="Odhlásí vás z aplikace."
          className="flex h-9 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-3 text-body whitespace-nowrap text-ink-2 outline-none hover:bg-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-ink"
        >
          <LogOut size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" />
          Odhlásit se
        </Button>
      </div>
    )
  return (
    <div className="flex flex-col gap-1 border-t border-line px-3 pt-3">
      <div className="flex items-center gap-2.5 px-1">
        <Avatar name={me.displayName} size="md" />
        <div className="min-w-0">
          <div className="truncate text-small font-medium text-ink">{me.displayName}</div>
          <div className="truncate text-caption text-muted">{me.roleDisplayName}</div>
        </div>
      </div>
      <ButtonLink
        to="/account/password"
        variant="ghost"
        className="h-9 w-full justify-start gap-2.5 px-3 font-normal text-ink-2 hover:text-ink"
      >
        <KeyRound size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" />
        Změnit heslo
      </ButtonLink>
      <Button
        onClick={signOut}
        data-agent-confirm="Odhlásí vás z aplikace."
        className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent px-3 text-left text-body whitespace-nowrap text-ink-2 outline-none transition-[color,background-color,opacity,scale] duration-150 ease-(--ease-out) hover:bg-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-ink data-pending:opacity-60"
      >
        <LogOut size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" />
        Odhlásit se
      </Button>
    </div>
  )
}
