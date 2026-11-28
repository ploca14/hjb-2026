import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Button as UiButton } from '@ui-sdk/react/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import { Inbox } from 'lucide-react'
import { useState } from 'react'
import { Button, focusRing } from '../components/ui/Button'
import { Pill } from '../components/ui/Pill'
import { Select } from '../components/ui/Select'
import { cn } from '../lib/cn'
import { formatDateTime } from '../ui/format'
import { api, unwrap, type Schemas } from './api'

const KEY = ['notifications'] as const

/** In-app notifications (hand-over of a step, missed deadline) of the signed-in user. Polls every 15 s. */
function useNotifications() {
  return useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api.GET('/api/notifications', { params: { query: { take: 30 } } })),
    refetchInterval: 15_000,
  })
}

const iconButton = cn(
  'relative inline-flex size-9 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink transition-colors duration-150 hover:bg-subtle',
  focusRing,
)

// The desktop sidebar row: same size, padding and type as the SidebarNav links, so it reads as one more menu item.
const navRow = cn(
  'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent px-3 text-left text-body whitespace-nowrap text-ink-2',
  'transition-[background-color,color] duration-150 ease-(--ease-out) hover:bg-subtle data-popup-open:bg-subtle data-popup-open:text-ink',
  focusRing,
)

/**
 * The unread count and the list in a popover. `icon`: a bell button (the mobile app bar). `nav`: an „Upozornění“ row
 * in the sidebar footer above the profile, with the count where the menu items have theirs; it opens to the right.
 */
export function NotificationBell({ variant = 'icon' }: { variant?: 'icon' | 'nav' }) {
  const { data } = useNotifications()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  const markRead = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/api/notifications/{id}/read', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
  const markAll = useMutation({
    mutationFn: () => unwrap(api.POST('/api/notifications/read-all')),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })

  const unread = data?.unreadCount ?? 0
  const items = data?.items ?? []

  const openItem = (n: Schemas['NotificationDto']) => {
    if (!n.readAt) markRead.mutate(n.id)
    setOpen(false)
    if (n.seriesId) void navigate({ to: '/series/$id', params: { id: String(n.seriesId) } })
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {variant === 'nav' ? (
        <PopoverTrigger aria-label={unread ? `Upozornění, ${unread} nepřečtených` : 'Upozornění'} className={navRow}>
          <Inbox size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate">Upozornění</span>
          {unread > 0 && (
            <span aria-hidden className="grid h-5 min-w-5 place-items-center rounded-full bg-action px-1.5 text-caption font-semibold text-on-strong tabular-nums">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </PopoverTrigger>
      ) : (
      <PopoverTrigger aria-label={unread ? `Upozornění, ${unread} nepřečtených` : 'Upozornění'} className={iconButton}>
        <Inbox size={20} strokeWidth={1.75} aria-hidden />
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 min-w-[1.15rem] rounded-full bg-action px-1 text-center text-[0.7rem] leading-[1.15rem] font-bold text-on-strong"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </PopoverTrigger>
      )}
      <PopoverContent
        side={variant === 'nav' ? 'right' : 'bottom'}
        align={variant === 'nav' ? 'end' : 'start'}
        // From the sidebar row: clear the sidebar's 12 px gutter, then the usual 8 px gap.
        sideOffset={variant === 'nav' ? 20 : 8}
        className="z-50 m-0 flex w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-line bg-surface p-0 text-ink shadow-pop outline-none"
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <PopoverTitle className="m-0 text-h3 font-semibold">Upozornění</PopoverTitle>
          {unread > 0 && (
            <Button variant="ghost" size="sm" data-agent-confirm={`Označí ${unread} upozornění jako přečtená.`} onClick={() => markAll.mutateAsync().catch(() => undefined)}>
              Označit vše jako přečtené
            </Button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="m-0 px-4 py-6 text-center text-small text-muted">Žádná upozornění.</p>
        ) : (
          <ul className="m-0 max-h-[60vh] list-none overflow-y-auto p-0">
            {items.map((n) => (
              <li key={n.id} className="border-b border-line last:border-b-0">
                {/* agent-confirm-ok: opening an upozornění only marks it read and opens its series */}
                <UiButton
                  onClick={() => openItem(n)}
                  className={cn(
                    'block w-full cursor-pointer border-0 border-l-4 bg-transparent px-4 py-2.5 text-left text-small text-ink hover:bg-subtle',
                    focusRing,
                    n.readAt ? 'border-transparent' : 'border-action bg-info-bg',
                  )}
                >
                  <span className="flex items-start gap-2">
                    <span className={cn('flex-1', !n.readAt && 'font-semibold')}>{n.title}</span>
                    {n.type === 'DeadlineMissed' && <Pill tone="warn">Po termínu</Pill>}
                  </span>
                  <span className="block text-muted">{n.body}</span>
                  <span className="mt-0.5 block text-xs text-muted">{formatDateTime(n.createdAt)}</span>
                </UiButton>
              </li>
            ))}
          </ul>
        )}
        <ChannelSetting />
      </PopoverContent>
    </Popover>
  )
}

const CHANNELS: { value: Schemas['NotificationChannel']; label: string }[] = [
  { value: 'Both', label: 'V aplikaci i e-mailem' },
  { value: 'InApp', label: 'Jen v aplikaci' },
  { value: 'Email', label: 'Jen e-mailem' },
]

/** Where the user's hand-overs and missed deadlines go. Saved immediately. */
function ChannelSetting() {
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: ['notification-settings'],
    queryFn: () => unwrap(api.GET('/api/notifications/settings')),
  })
  const save = useMutation({
    mutationFn: (channel: Schemas['NotificationChannel']) => unwrap(api.PUT('/api/notifications/settings', { body: { channel } })),
    onSuccess: (d) => qc.setQueryData(['notification-settings'], d),
  })
  const channel = save.isPending ? save.variables : data?.channel
  return (
    <div className="border-t border-line bg-canvas px-4 py-2.5 text-small">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted">Doručovat</span>
        <Select
          label="Doručovat upozornění"
          data-agent-confirm="Uloží, kam vám budou chodit upozornění."
          options={CHANNELS}
          value={channel ?? null}
          disabled={!data || save.isPending}
          onValueChange={(v) => v && save.mutate(v)}
        />
      </div>
      {channel && channel !== 'InApp' && (
        <p className="m-0 mt-1 text-xs text-muted">Zmeškané termíny chodí e-mailem jednou denně (7:00) jako souhrnný přehled.</p>
      )}
      {channel === 'Email' && <p className="m-0 mt-1 text-xs text-muted">Nová upozornění se sem už nebudou přidávat.</p>}
      {save.error && <p className="m-0 mt-1 text-xs text-warn">Nastavení se nepodařilo uložit.</p>}
    </div>
  )
}
