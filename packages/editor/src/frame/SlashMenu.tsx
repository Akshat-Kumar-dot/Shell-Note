// The list "/" opens beside its line (slash.ts keeps it), and the box a formula's LaTeX is written in. Both are drawn
// over the whole window, outside the zoomed page: under the line they are for, or above it where there is more room.
import { texHint, texOf } from '@shellnote/core'
import type { EditorView } from '@tiptap/pm/view'
import { Heading1, Heading2, Heading3, Image, List, ListChecks, ListOrdered, Quote, Sigma, Table2, Workflow, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { keepFocus } from '../BarMenu.js'
import { chooseSlash, SLASH_LIST, slashLine, type SlashOpen } from './slash.js'
import { sizeTyped, type SlashEntry, type SlashKind } from './slashList.js'

const ICONS: Record<SlashKind, LucideIcon> = {
  h1: Heading1,
  h2: Heading2,
  h3: Heading3,
  li: List,
  oli: ListOrdered,
  todo: ListChecks,
  quote: Quote,
  table: Table2,
  picture: Image,
  formula: Sigma,
  diagram: Workflow,
}

/** Between a list and its line, and at least between it and the window's edge, in pixels. */
const GAP = 6
const MARGIN = 8

type Place = Pick<DOMRect, 'left' | 'top' | 'bottom'>

/** Keep a box beside a place on the page, wherever scrolling and zooming take it. */
function useBeside(box: RefObject<HTMLElement | null>, where: () => Place | undefined): void {
  useLayoutEffect(() => {
    const place = (event?: Event): void => {
      const el = box.current
      const at = where()
      if (!el || !at || (event?.target instanceof Node && el.contains(event.target))) return
      const { style } = el
      const [wide, high] = [window.innerWidth, window.visualViewport?.height ?? window.innerHeight]
      style.maxHeight = ''
      const { width, height } = el.getBoundingClientRect()
      const [below, above] = [high - at.bottom - GAP - MARGIN, at.top - GAP - MARGIN]
      const up = height > below && above > below
      const h = Math.max(0, Math.min(height, up ? above : below))
      style.maxHeight = `${h}px`
      style.left = `${Math.round(Math.max(MARGIN, Math.min(at.left, wide - MARGIN - width)))}px`
      style.top = `${Math.round(up ? at.top - GAP - h : at.bottom + GAP)}px`
      // Its line scrolled away: nothing to stand beside.
      style.visibility = at.bottom < 0 || at.top > high ? 'hidden' : ''
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  })
}

export function SlashMenu({ view, open, onChoose }: { view: EditorView; open: SlashOpen; onChoose: (open: SlashOpen, entry: SlashEntry) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useBeside(box, () => (view.isDestroyed || open.at >= view.state.doc.content.size ? undefined : view.coordsAtPos(open.at + 1)))
  useEffect(() => {
    // In braces: newer browsers answer a scroll with a promise, which is no clean-up.
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [open])
  const { columns, rows } = sizeTyped(open.query)
  return createPortal(
    <div ref={box} id={SLASH_LIST} className="sh-menu nw-slash" role="listbox" aria-label="Make this line">
      {open.entries.map((entry, i) => {
        const Icon = ICONS[entry.kind]
        return (
          <button
            key={entry.kind}
            id={slashLine(entry.kind)}
            type="button"
            tabIndex={-1}
            role="option"
            aria-selected={i === open.chosen}
            className="sh-item"
            onMouseDown={keepFocus}
            onMouseMove={() => (i === open.chosen ? undefined : chooseSlash(view, i))}
            onClick={() => onChoose(open, entry)}
          >
            <Icon size={18} aria-hidden />
            {entry.label}
            <em>{entry.kind === 'table' ? `${columns} × ${rows}` : entry.typed}</em>
          </button>
        )
      })}
    </div>,
    document.body,
  )
}

/** The box a formula is written in, new or as it stands: Enter puts it in, Escape leaves things as they were. */
export function FormulaBox({ tex, where, onDone }: { tex: string; where: () => Place | undefined; onDone: (tex: string | undefined) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [words, setWords] = useState(tex)
  const [wrong, setWrong] = useState<string>()
  useBeside(box, where)
  useLayoutEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])
  const now = texOf(words)
  /** Put it in, when it holds together; an empty one, or the one it was, changes nothing. */
  const finish = (): void => {
    if (now === '' || now === tex) return onDone(undefined)
    const hint = texHint(now)
    if (hint === null) onDone(now)
    else setWrong(hint)
  }
  // A press anywhere else puts in a formula that holds together, and lets go of one that does not.
  const away = useRef((): void => undefined)
  away.current = () => onDone(now === '' || now === tex || texHint(now) !== null ? undefined : now)
  useEffect(() => {
    const press = (event: PointerEvent): void => {
      if (!box.current?.contains(event.target as Node)) away.current()
    }
    window.addEventListener('pointerdown', press, true)
    return () => window.removeEventListener('pointerdown', press, true)
  }, [])
  return createPortal(
    <div ref={box} className="sh-menu nw-formula" role="dialog" aria-label="Formula">
      <div className="nw-formula-line">
        <textarea
          ref={field}
          rows={1}
          value={words}
          aria-label="Formula in LaTeX"
          aria-invalid={wrong !== undefined}
          placeholder="\frac{1}{2} m v^2"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          onChange={(event) => {
            setWords(event.target.value)
            setWrong(undefined)
          }}
          onKeyDown={(event) => {
            // The keys typed here are the box's, never the page's.
            event.stopPropagation()
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') {
              event.preventDefault()
              onDone(undefined)
            } else if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              finish()
            }
          }}
        />
        <button type="button" className="sh-b sh-word" onClick={finish}>
          {tex === '' ? 'Add' : 'Change'}
        </button>
      </div>
      {wrong === undefined ? null : <p role="alert">{wrong}</p>}
    </div>,
    document.body,
  )
}
