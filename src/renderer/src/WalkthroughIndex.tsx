import { Button } from '@radix-ui/themes'
import { useLayoutEffect, useRef, useState } from 'react'
import type { WalkthroughPage } from './walkthroughTranscript'

function centerY(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  return rect.top + rect.height / 2
}

export function WalkthroughIndex({
  pages,
  currentId,
  onSelect,
}: {
  pages: WalkthroughPage[]
  currentId?: string
  onSelect: (id: string) => void
}) {
  const index = useRef<HTMLElement>(null)
  const current = useRef<HTMLButtonElement>(null)
  const [anchor, setAnchor] = useState<{ button: HTMLButtonElement; y: number } | null>(null)

  function expand(button: HTMLButtonElement) {
    if (!anchor) setAnchor({ button, y: centerY(button) })
  }

  useLayoutEffect(() => {
    const panel = index.current
    const pane = panel?.parentElement
    if (!panel || !pane || !anchor) return

    // Place the expanded list around the original line, then scroll past any rows above the pane.
    const bounds = pane.getBoundingClientRect()
    const lineOffset = centerY(anchor.button) - panel.getBoundingClientRect().top + panel.scrollTop
    const listTop = anchor.y - bounds.top - lineOffset
    const top = Math.max(0, listTop)
    const bottom = Math.min(bounds.height, listTop + panel.scrollHeight)
    panel.style.top = `${(100 * top) / bounds.height}%`
    panel.style.maxHeight = `${(100 * (bottom - top)) / bounds.height}%`
    panel.scrollTop = top - listTop

    return () => {
      panel.style.removeProperty('top')
      panel.style.removeProperty('max-height')
    }
  }, [anchor])

  useLayoutEffect(() => {
    if (!anchor && currentId) current.current?.scrollIntoView({ block: 'nearest' })
  }, [anchor, currentId])

  return (
    <nav
      ref={index}
      className="step-index"
      aria-label="Walkthrough steps"
      data-expanded={anchor ? true : undefined}
      onPointerLeave={(event) => {
        if (!event.currentTarget.querySelector(':focus-visible')) setAnchor(null)
      }}
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget) &&
          !event.currentTarget.matches(':hover')
        )
          setAnchor(null)
      }}
    >
      {pages.map((page) => {
        const label = `${page.number ? `Step ${page.number}` : 'Overview'} · ${page.title}`
        const selected = page.id === currentId
        return (
          <Button
            variant="ghost"
            key={page.id}
            ref={selected ? current : undefined}
            type="button"
            aria-label={label}
            aria-current={selected ? 'step' : undefined}
            onPointerEnter={(event) => expand(event.currentTarget)}
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) expand(event.currentTarget)
            }}
            onKeyDown={(event) => expand(event.currentTarget)}
            onClick={() => onSelect(page.id)}
          >
            <span className="step-index-label">{label}</span>
          </Button>
        )
      })}
    </nav>
  )
}
