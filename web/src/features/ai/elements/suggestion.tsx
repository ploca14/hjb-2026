import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button as UiButton } from '@ui-sdk/react/button'

const FADE = '2rem'

// AI Elements "Suggestion": ready-made prompts the person can send with one click.
// Always one row; when they don't fit, the row scrolls sideways and fades out at the edge that has more.
export function Suggestions({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: false, end: false })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () =>
      setEdges({ start: el.scrollLeft > 1, end: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    el.addEventListener('scroll', update, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [])

  const mask = `linear-gradient(to right, ${edges.start ? 'transparent' : '#000'}, #000 ${FADE}, #000 calc(100% - ${FADE}), ${edges.end ? 'transparent' : '#000'})`

  return (
    <div
      ref={ref}
      // Vertical wheel scrolls the row sideways, so a mouse without a horizontal wheel can reach every prompt.
      onWheel={(e) => {
        const el = ref.current
        if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY
      }}
      className="overflow-x-auto overscroll-x-contain py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
    >
      <div className="mx-auto flex w-max flex-nowrap gap-2">{children}</div>
    </div>
  )
}

export function Suggestion({ suggestion, onPick }: { suggestion: string; onPick: (suggestion: string) => void }) {
  return (
    <UiButton
      type="button"
      onClick={() => onPick(suggestion)}
      className="h-8 shrink-0 cursor-pointer whitespace-nowrap rounded-full border border-line bg-surface px-3 text-small text-ink outline-none transition-colors duration-150 hover:bg-subtle focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[-2px] focus-visible:outline-ink motion-reduce:transition-none"
    >
      {suggestion}
    </UiButton>
  )
}
