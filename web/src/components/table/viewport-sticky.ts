import { useEffect, type DependencyList, type RefObject } from 'react'

type ViewTimelineConstructor = new (options: { subject: Element; axis?: 'block' | 'inline'; inset?: string }) => AnimationTimeline
type RangeAnimationOptions = KeyframeAnimationOptions & { timeline: AnimationTimeline; rangeStart: string; rangeEnd: string }

const ViewTimelineImpl = (globalThis as { ViewTimeline?: ViewTimelineConstructor }).ViewTimeline

/** How far below the viewport's top edge heads stick: the mobile app bar (AppShell sets `--sticky-top`), 0 on desktop. */
const stickyTop = (el: Element) => parseFloat(getComputedStyle(el).getPropertyValue('--sticky-top')) || 0

export type ViewportStickyOptions = {
  /** The box the heads stick within. It may scroll sideways itself, but nothing between it and the page may scroll. */
  subject: RefObject<HTMLElement | null>
  heads: (subject: HTMLElement) => HTMLElement[]
  /** How far the heads may move down before they reach the subject's bottom, in pixels. */
  travel: (subject: HTMLElement, heads: HTMLElement[]) => number
  enabled?: boolean
}

/**
 * Keeps heads (a table's header row, a board's column headers) at the top of the viewport while the page scrolls,
 * inside a box that scrolls sideways on its own. CSS `position: sticky` can't do that: a sideways scroller is also the
 * sticky container in the other axis. A view timeline moves them on the compositor, in step with the scroll; browsers
 * without one get a scroll listener.
 */
export function useViewportSticky({ subject: subjectRef, heads: getHeads, travel: getTravel, enabled = true }: ViewportStickyOptions, deps: DependencyList) {
  useEffect(() => {
    const subject = subjectRef.current
    if (!enabled || !subject) return
    let heads: HTMLElement[] = []
    let animations: Animation[] = []
    let travel = 0
    let top = 0

    const place = () => {
      const y = Math.min(Math.max(top - subject.getBoundingClientRect().top, 0), travel)
      for (const head of heads) head.style.transform = y > 0 ? `translateY(${y}px)` : ''
    }
    const reset = () => {
      for (const animation of animations) animation.cancel()
      animations = []
      for (const head of heads) head.style.transform = ''
    }
    const setup = () => {
      reset()
      heads = getHeads(subject)
      top = stickyTop(subject)
      travel = heads.length ? Math.max(0, Math.round(getTravel(subject, heads))) : 0
      if (!travel) return
      if (!ViewTimelineImpl) return place()
      const timeline = new ViewTimelineImpl({ subject, axis: 'block', inset: `${top}px 0px` })
      const options: RangeAnimationOptions = {
        timeline,
        rangeStart: 'exit-crossing 0px',
        rangeEnd: `exit-crossing ${travel}px`,
        fill: 'both',
        easing: 'linear',
      }
      animations = heads.map((head) => head.animate({ transform: ['translateY(0px)', `translateY(${travel}px)`] }, options))
    }

    setup()
    // A resize (a row or card added, the window resized, a column grown) only rebuilds when what the animation is made
    // of changed: which heads, how far below the top they stick, how far they travel. At most once a frame.
    let frame = 0
    const resize = new ResizeObserver(() => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const nextHeads = getHeads(subject)
        const nextTop = stickyTop(subject)
        const nextTravel = nextHeads.length ? Math.max(0, Math.round(getTravel(subject, nextHeads))) : 0
        const sameHeads = nextHeads.length === heads.length && nextHeads.every((head, i) => head === heads[i])
        if (sameHeads && nextTop === top && nextTravel === travel) {
          // Without a view timeline the heads sit where the last scroll put them; the subject may have moved since.
          if (!ViewTimelineImpl && travel) place()
          return
        }
        for (const head of nextHeads) if (!heads.includes(head)) resize.observe(head)
        setup()
      })
    })
    resize.observe(subject)
    for (const head of heads) resize.observe(head)
    const onScroll = ViewTimelineImpl ? undefined : place
    if (onScroll) window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      if (onScroll) window.removeEventListener('scroll', onScroll)
      reset()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the callers list what changes the heads
  }, [subjectRef, enabled, ...deps])
}
