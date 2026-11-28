import { cn } from '../../lib/cn'

type Tone = 'light' | 'dark'

export function LogoMark({ size = 32, tone = 'light', className }: { size?: number; tone?: Tone; className?: string }) {
  const tile = tone === 'dark' ? 'var(--color-on-strong)' : 'var(--color-ink)'
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={cn('shrink-0', className)}>
      <rect x="4" y="4" width="26" height="26" rx="7" fill={tile} />
      <rect x="34" y="4" width="26" height="26" rx="13" fill="var(--color-brand)" />
      <rect x="4" y="34" width="26" height="26" rx="7" fill={tile} />
      <rect x="34" y="34" width="26" height="26" rx="7" fill={tile} />
    </svg>
  )
}

export function Logo({ showOrg = true, tone = 'light', className }: { showOrg?: boolean; tone?: Tone; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={32} tone={tone} />
      <span className="flex min-w-0 flex-col">
        <span className={`text-h2 font-semibold ${tone === 'dark' ? 'text-on-strong' : 'text-ink'}`}>Fabled</span>
        {showOrg && (
          <span className={`text-caption ${tone === 'dark' ? 'text-on-strong/70' : 'text-muted'}`}>
            Masarykův onkologický ústav
          </span>
        )}
      </span>
    </span>
  )
}

/**
 * „Logotyp s MOÚ“ (Figma: 02 · Název a logo): the Fabled lockup, a hairline, then the MOÚ symbol as co-branding.
 * For the login screen and other places with room; the sidebar keeps the plain Logo.
 */
export function CoBrandLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-4', className)}>
      <span className="inline-flex min-w-0 items-center gap-3">
        <LogoMark size={40} />
        <span className="flex min-w-0 flex-col">
          <span className="text-h1 leading-8 font-semibold text-ink">Fabled</span>
          <span className="text-caption whitespace-nowrap text-ink-2">Masarykův onkologický ústav</span>
        </span>
      </span>
      <span aria-hidden className="h-10 w-px shrink-0 bg-line-strong" />
      <img src="/mou-symbol.png" alt="Logo MOÚ" width={40} height={40} className="size-10 shrink-0 object-contain" />
    </span>
  )
}
