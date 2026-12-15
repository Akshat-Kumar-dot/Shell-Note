// A bar that moves: the note's tool bar, under the tabs, down the left or right side, along the bottom, or floating as
// a pill, like Windows Ink's. Its grip, dragged, carries it: let go near a side of the workspace it goes along that
// side, elsewhere it floats there. On a side where a panel is beside the notes there are two such places: by the notes,
// and past the panel. Tapped, the grip offers the places. Each person's own, kept in their browser.
import { GripVertical } from 'lucide-react'
import { memo, useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { commands } from '../commands/index.js'
import { useDismiss } from '../dismiss.js'
import { placeMenu } from '../popover.js'
import { setBar, workspace, type BarId, type BarPlace } from './state.js'
import { watchFloatingBar, watchStrip } from './stripFit.js'

/** Let go this near a side of the workspace, a bar goes along that side. */
const SNAP = 40

const PLACES: [BarPlace['at'], string][] = [
  ['top', 'Under the tabs'],
  ['left', 'Down the left side'],
  ['right', 'Down the right side'],
  ['bottom', 'Along the bottom'],
  ['float', 'Floating'],
]

/** The workspace a bar moves over: the app's main area. */
const workspaceBox = (from: Element): DOMRect | undefined => from.closest('.app')?.querySelector('.main')?.getBoundingClientRect()

/** The sides of the notes another panel is on (the AI, Beside, a video, a program), and where the notes end there. */
function panelsBeside(from: Element): { left?: number; right?: number } {
  const app = from.closest('.app')
  const all = app?.querySelector('.nw-dock')?.getBoundingClientRect()
  const notes = app?.querySelector('.nw-dock-panel[data-panel="notes"]:not([data-hidden])')?.getBoundingClientRect()
  if (!all || !notes) return {}
  return { ...(notes.left > all.left + 1 ? { left: notes.left } : {}), ...(notes.right < all.right - 1 ? { right: notes.right } : {}) }
}

/** Drawn again only when its place or its bar changes: a key typed redraws the bar inside, not this. */
export const MovableBar = memo(function MovableBar({ id, label, children }: { id: BarId; label: string; children: ReactNode }) {
  const saved = useSyncExternalStore(workspace.subscribe, workspace.snapshot)
  const place = saved.bars[id]
  const dir = place.at === 'float' ? place.dir : place.at === 'left' || place.at === 'right' ? 'column' : 'row'
  // Its menu, open: with the sides that have a panel beside the notes, whose far side is a place too.
  const [menu, setMenu] = useState<{ left?: number; right?: number }>()
  const root = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setMenu(undefined), [])
  useDismiss(menu !== undefined, root, close)
  const dragged = useRef(false)

  // Floating and turned down, it stays in sight below where it is, in more columns if need be.
  const turnedDown = place.at === 'float' && dir === 'column'
  const from = place.at === 'float' ? place.y : 0
  useLayoutEffect(() => {
    const bar = root.current
    return turnedDown && bar ? watchFloatingBar(bar, () => workspaceBox(bar)) : undefined
  }, [turnedDown, from])

  /** The grip dragged: the bar floats under the pointer, and goes along a side when let go near it. */
  const grab = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0) return
    const box = workspaceBox(event.currentTarget)
    const bar = root.current?.getBoundingClientRect()
    if (!box || !bar) return
    const panels = panelsBeside(event.currentTarget)
    const start = { x: event.clientX, y: event.clientY }
    const offset = { x: event.clientX - bar.left, y: event.clientY - bar.top }
    const turn = place.at === 'float' ? place.dir : 'row'
    dragged.current = false
    const move = (e: PointerEvent): void => {
      if (!dragged.current && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return
      dragged.current = true
      setMenu(undefined)
      setBar(id, { at: 'float', x: Math.round(Math.max(0, e.clientX - box.left - offset.x)), y: Math.round(Math.max(0, e.clientY - box.top - offset.y)), dir: turn })
    }
    const up = (e: PointerEvent): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (!dragged.current) return
      const near = (
        [
          { to: panels.left === undefined ? { at: 'left' } : { at: 'left', edge: true }, d: e.clientX - box.left },
          { to: panels.right === undefined ? { at: 'right' } : { at: 'right', edge: true }, d: box.right - e.clientX },
          { to: { at: 'left' }, d: panels.left === undefined ? Infinity : Math.abs(e.clientX - panels.left) },
          { to: { at: 'right' }, d: panels.right === undefined ? Infinity : Math.abs(e.clientX - panels.right) },
          { to: { at: 'top' }, d: e.clientY - box.top },
          { to: { at: 'bottom' }, d: box.bottom - e.clientY },
        ] satisfies { to: BarPlace; d: number }[]
      )
        .filter((n) => n.d < SNAP)
        .sort((a, b) => a.d - b.d)[0]
      if (near) setBar(id, near.to)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  /** One of the places, from the grip's menu (bar.place, bar.float); floating, where the bar is now, or near the workspace's top left. */
  const choose = (at: BarPlace['at'], edge = false): void => {
    setMenu(undefined)
    if (at === 'float') commands.tap('bar.float', { bar: id })
    else commands.tap('bar.place', { bar: id, place: at, ...(edge ? { edge: 'outer' } : {}) })
  }
  /** The places its menu offers now: a side with a panel on it is two, by the notes and past the panel. */
  const places = PLACES.flatMap(([at, text]): { at: BarPlace['at']; edge?: boolean; text: string; here: boolean }[] => {
    const here = place.at === at
    if ((at !== 'left' && at !== 'right') || menu?.[at] === undefined) return [{ at, text, here }]
    const past = here && 'edge' in place && place.edge === true
    return [
      { at, text: `${text}, by the note`, here: here && !past },
      { at, edge: true, text: `Past the panel, at the ${at} edge`, here: past },
    ]
  })

  return (
    <div className="nw-bar" ref={root} data-bar={id} data-at={place.at} data-dir={dir} style={place.at === 'float' ? { left: place.x, top: place.y } : undefined}>
      <button
        type="button"
        className="nw-bar-grip"
        aria-label={`Move the ${label}`}
        aria-haspopup="menu"
        aria-expanded={menu !== undefined}
        title={`Drag to move the ${label}, or tap for its places`}
        onPointerDown={grab}
        onClick={(event) => {
          if (dragged.current) {
            dragged.current = false
            return
          }
          setMenu(menu ? undefined : panelsBeside(event.currentTarget))
        }}
      >
        <GripVertical size={16} aria-hidden />
      </button>
      {children}
      {menu ? (
        <div ref={placeMenu} className="nw-popover nw-bar-menu" role="menu" aria-label={`Where the ${label} goes`}>
          {places.map(({ at, edge, text, here }) => (
            <button key={text} type="button" role="menuitemradio" aria-checked={here} className="nw-bar-place" data-command={at === 'float' ? 'bar.float' : 'bar.place'} onClick={() => choose(at, edge)}>
              {text}
            </button>
          ))}
          {place.at === 'float' ? (
            <button
              type="button"
              role="menuitem"
              className="nw-bar-place"
              data-command="bar.turn"
              onClick={() => {
                setMenu(undefined)
                commands.tap('bar.turn', { bar: id })
              }}
            >
              {place.dir === 'row' ? 'Turn it down' : 'Turn it across'}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
})

/** The bars along one side of the notes, or (`edge`) of the whole workspace, past the panels. */
export function BarStrip({ side, edge, children }: { side: 'left' | 'right' | 'bottom'; edge?: boolean; children: ReactNode[] }) {
  const bars = children.filter((child) => child !== null && child !== false)
  const strip = useRef<HTMLDivElement>(null)
  const shown = bars.length > 0
  // Down a side, every option stays in sight (stripFit.ts). Along the bottom a strip's bars wrap by themselves.
  useLayoutEffect(() => (shown && side !== 'bottom' && strip.current ? watchStrip(strip.current) : undefined), [shown, side])
  if (!shown) return null
  return (
    <div className="nw-bar-strip" ref={strip} data-side={side} data-edge={edge ? '' : undefined}>
      {bars}
    </div>
  )
}
