// The ways a picture may lie, under the button that opened them (pictureLayout.ts): five, each with a little drawing; and
// for one on the page, whether it moves with the words it lies by or stays in its place. On an A4 page one behind the
// words always stays.
import { isLong, mayFasten, PICTURE_LAYOUTS, pictureLayoutOf, type Block, type PictureLayout } from '@shellnote/core'
import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { useDismiss, type Dismissal } from './dismiss.js'
import { keepInPlace, LAYOUT_DRAWINGS, LAYOUT_NAMES, layoutOpen, layPicture, openLayout } from './pictureLayout.js'
import type { EditorStore } from './store.js'

type Picture = Extract<Block, { type: 'image' }>

/** The room kept round the menu, in screen pixels. */
const ROOM = 8

function LayoutDrawing({ layout }: { layout: PictureLayout }) {
  const { lines, picture } = LAYOUT_DRAWINGS[layout]
  const [x, y, width, height] = picture
  const box = <rect x={x} y={y} width={width} height={height} />
  return (
    <svg viewBox="0 0 28 20" className="nw-layout-drawing" data-layout={layout} aria-hidden>
      {layout === 'behind' ? box : null}
      <path d={lines} />
      {layout === 'behind' ? null : box}
    </svg>
  )
}

/** A press on the button or in its menu leaves the picture chosen, and what has the keys as it is. */
const keep = (event: SyntheticEvent): void => event.preventDefault()

/** The button in the corner of a picture on the page, once it is chosen alone; one in a text has its own (frame/pictureView.ts). */
export function LayoutButton({ store, picture }: { store: EditorStore; picture: Picture }) {
  return (
    <button
      type="button"
      className="nw-layout-button"
      aria-label="Picture layout"
      aria-haspopup="menu"
      title="How the picture lies: in the text, beside it, behind it or in front of it"
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={keep}
      onClick={(event) => openLayout(store, picture.id, event.currentTarget)}
    >
      <LayoutDrawing layout={pictureLayoutOf(picture)} />
    </button>
  )
}

/** The ways of the picture whose button was pressed in this note; nothing while none was, or once its button is gone. */
export function PictureLayoutMenu({ store }: { store: EditorStore }) {
  const open = useSyncExternalStore(layoutOpen.subscribe, layoutOpen.snapshot)
  const picture = open?.store === store ? store.doc.block.get(open.id) : undefined
  return open?.button.isConnected && picture?.type === 'image' ? <Ways key={open.id} store={store} picture={picture} button={open.button} /> : null
}

function Ways({ store, picture, button }: { store: EditorStore; picture: Picture; button: HTMLElement }) {
  const menu = useRef<HTMLDivElement>(null)
  const close = useCallback((how?: Dismissal) => {
    // A press on the button itself is the button's, which closes them.
    if (how === 'outside' && button.matches(':hover')) return
    layoutOpen.set(undefined)
  }, [button])
  useDismiss(true, menu, close)
  // Under the button, its right end with the button's, whole on the screen; over it where there is no room below.
  useLayoutEffect(() => {
    const el = menu.current!
    const at = button.getBoundingClientRect()
    const { width, height } = el.getBoundingClientRect()
    const below = at.bottom + ROOM + height <= window.innerHeight - ROOM
    el.style.left = `${Math.round(Math.max(ROOM, Math.min(at.right - width, window.innerWidth - ROOM - width)))}px`
    el.style.top = `${Math.round(Math.max(ROOM, below ? at.bottom + ROOM : at.top - ROOM - height))}px`
  }, [button])
  // Gone once the note is scrolled from under it.
  useEffect(() => {
    const gone = (event: Event): void => {
      if (!(event.target instanceof Node && menu.current?.contains(event.target))) layoutOpen.set(undefined)
    }
    window.addEventListener('scroll', gone, true)
    window.addEventListener('resize', gone)
    return () => {
      window.removeEventListener('scroll', gone, true)
      window.removeEventListener('resize', gone)
    }
  }, [])
  // The arrows go through the ways, from whatever has the keys: the picture keeps them, or the text it is in.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
      const all = [...(menu.current?.querySelectorAll<HTMLElement>('button') ?? [])]
      if (step === 0 || all.length === 0) return
      event.preventDefault()
      event.stopPropagation()
      const now = all.indexOf(document.activeElement as HTMLElement)
      const from = now === -1 ? all.findIndex((one) => one.getAttribute('aria-checked') === 'true') : now
      all[(from + step + all.length) % all.length]!.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const lies = pictureLayoutOf(picture)
  const page = 'page' in picture ? store.doc.page[picture.page] : undefined
  const fixed = 'page' in picture && picture.fixed === true
  const choose = (act: () => void) => (): void => {
    layoutOpen.set(undefined)
    act()
  }
  return createPortal(
    <div ref={menu} className="nw-dropdown nw-layout-menu" role="menu" aria-label="Picture layout">
      {PICTURE_LAYOUTS.map((layout) => (
        <button key={layout} type="button" role="menuitemradio" aria-checked={layout === lies} onMouseDown={keep} onClick={choose(() => layPicture(store, picture.id, layout))}>
          <LayoutDrawing layout={layout} />
          {LAYOUT_NAMES[layout]}
        </button>
      ))}
      {page && mayFasten(store.doc) && (isLong(page) || lies !== 'behind')
        ? ([false, true] as const).map((stays) => (
            <button key={String(stays)} type="button" role="menuitemradio" aria-checked={stays === fixed} data-first={stays ? undefined : ''} onMouseDown={keep} onClick={choose(() => keepInPlace(store, picture.id, stays))}>
              {stays ? 'Stays in its place' : 'Moves with the text'}
            </button>
          ))
        : null}
    </div>,
    document.body,
  )
}
