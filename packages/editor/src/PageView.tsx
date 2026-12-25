// The pages of a document, one below another, zoomable, drawing only the pages
// near the screen. Each slot is sized to its zoomed page, so the scroll area is
// right even for pages that are not drawn. With a store, the note can be
// edited: frames typed in, blocks on the page chosen, moved and resized, and
// pictures pasted or dropped. What a press on the page does depends on the
// tool: on bare paper, Type puts the caret on the nearest line, as Word does,
// and Free cursor puts a caret where it clicks, for a new frame; Select draws
// a box that takes only what is inside it, or with a click chooses one block;
// the ink tools draw and erase (ink/PenLayer.tsx). Above each page, in the gap, a slim bar: the page's number, a round
// + that puts a new page there, and the page's delete; under the last page, a round + adds one at the end. In the
// seamless view (seamless.ts) the same pages are one sheet: no gaps and no page buttons, the margins between two pages
// folded away, a faint tick at the side where a page ends, and room under the last page to write on. A note made of
// one long page is that sheet itself, endless: drawn at the size of what lies on it with room to go on (shownSize
// in geometry.ts), with nothing to show where its pages will be cut, and only its handwriting, pictures and formulas near
// the screen drawn. A text too long for its page runs on over the pages after it (running.ts), drawn from its own page: the
// pages it goes through are drawn on papers of their own, behind it, and what lies on them over it. A sheet fills the desk from side to side and starts at its top; with Fit width, the zoom follows the
// desk's width, so that the sheet stays as wide as the desk, while whole pages show at their actual size.
import { foldsOf, insertPageOps, longPageOf, partsOf, removePageOps, runningTexts, type Doc, type FreeBlock, type Here, type Id, type Selection, sized, type SizedPage, sizedPage } from '@shellnote/core'
import { Plus, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { pictureFiles } from './assets.js'
import { BoardWithCode } from './board/code/BoardWithCode.js'
import { FrameView, FreeView, PageBox, type AssetUrls, type FreeRenderer } from './blocks.js'
import { MADE_TYPE, putMade, roomAt } from './layout/side/made.js'
import { ProgramMarks } from './program/ProgramMarks.js'
import { VideoMarks } from './video/VideoMarks.js'
import { caretAt, caretNear, typeAt } from './caret.js'
import { keepDesk, landed } from './desks.js'
import { activeEditor } from './frame/active.js'
import { DraftFrame, type DraftSpot } from './frame/DraftFrame.js'
import { FrameEditor } from './frame/FrameEditor.js'
import { isInkTool, PenLayer } from './ink/PenLayer.js'
import { chosenPieces, marksOver, wordOps, type WordMarks } from './format.js'
import { FreeBox } from './FreeBox.js'
import { behindAt, pressBehind } from './pictureLayout.js'
import { PictureLayoutMenu } from './PictureLayoutMenu.js'
import { clampZoom, fitZoom, frameSpotAt, keepTextFoot, mm, PAGE_GAP, pageAt, pagesInView, px, shownSize, strips } from './geometry.js'
import { freshIds, useOverflow } from './overflow.js'
import { addPictures, pictureSpot } from './pictures.js'
import { regionChoice } from './region.js'
import { drawnLay, frameStyle, rowGap, sheetAt } from './running.js'
import { TitleHead } from './TitleHead.js'
import { removeChosen, type ScreenRect } from './selection.js'
import type { EditorStore } from './store.js'
import { useTypingRuns } from './typingRuns.js'

export interface PageViewProps {
  /** The note to show. With a store, the store's own note is shown as it changes, so what holds the view need not
   * draw itself again for each key typed. */
  doc: Doc
  zoom: number
  /** Asked for a new zoom by Ctrl (or ⌘) and the wheel. Without it, the wheel only scrolls. */
  onZoom?: (zoom: number) => void
  /** Image URLs by asset hash, for a read-only view. With a store, its own pictures are shown. */
  assets?: AssetUrls
  /** With a store, the note can be edited and every change goes to it; without one, the view is read-only. */
  store?: EditorStore
  /** Room above the first page, in screen pixels, for a bar floating over the top of the desk. */
  topSpace?: number
  /** For a text note: the line under its title at the top of its first page (its folder, when it was edited). */
  heading?: string | undefined
  /**
   * Fit width: the zoom follows the desk's width, worked out as the view opens and again as the desk changes size, and
   * told to `onFit`. One sheet (the endless or the seamless view) is as wide as the desk, though never shown past
   * FIT_MAX_ZOOM; whole pages show at their actual size.
   */
  fit?: boolean
  onFit?: (zoom: number) => void
  /**
   * The note has the keys: with two notes side by side, the one last pressed on. Only it takes keys typed with no
   * caret, Delete on what is chosen, and pictures pasted outside the text; a press on the other still writes there.
   */
  active?: boolean
}

const NO_ASSETS: AssetUrls = {}
const NO_STORE = (): (() => void) => () => {}
const NOTHING: Selection = { blocks: [] }
/** The word marks' keys, with Ctrl or ⌘, as in text: the toolbar's shortcuts. */
const MARK_KEYS: Partial<Record<string, keyof WordMarks>> = { b: 'bold', i: 'italic', e: 'code', u: 'underline', '=': 'sub' }
/** With Shift, many keyboards report "=" as "+". */
const SHIFT_MARK_KEYS: Partial<Record<string, keyof WordMarks>> = { x: 'strike', h: 'highlight', '=': 'sup', '+': 'sup' }
/** How far a pointer travels, in screen pixels, before a press becomes a Select box. */
const SLOP = 3
/** A line of typed words in a frame, or a table's cell: a click there puts the caret in it, whatever tool is in hand. */
const TEXT_LINE = '.nw-frame .ProseMirror .nw-text, .nw-frame .ProseMirror td, .nw-frame .ProseMirror th'
/** The note's own places: its pages, its tool bar, and the menus that open from it. */
const NOTE_PLACES = '.nw-desk, .nw-bar[data-bar="tools"], .nw-popover, [role="menu"], .nw-more-colours, .nw-font-library'
/** How long "Page N deleted" stays, with its Undo. */
const TOAST_MS = 8000

/** An area of a page in document units: a box being drawn, or a Select's box. */
type Area = Extract<Here, { page: Id }>

/** The block a press landed on: a line of text, a picture, a table, a formula; not a frame, which only holds them. */
function blockUnder(doc: Doc, target: Element): Id | undefined {
  const id = target.closest<HTMLElement>('[data-id]')?.dataset.id
  const block = id === undefined ? undefined : doc.block.get(id)
  return block && block.type !== 'frame' ? block.id : undefined
}

/** A rectangle on the screen as an area of the page drawn in `sheet`, kept on the page as it is drawn. */
function areaOf(doc: Doc, pageId: Id, sheet: Element, box: ScreenRect): Area {
  const rect = sheet.getBoundingClientRect()
  const page = shownSize(doc, sized(doc.page[pageId]!))
  const x = (clientX: number): number => Math.round(Math.min(page.w, Math.max(page.left ?? 0, ((clientX - rect.left) / rect.width) * page.w)))
  const y = (clientY: number): number => Math.round(Math.min(page.h, Math.max(0, ((clientY - rect.top) / rect.height) * page.h)))
  return { page: pageId, x: x(box.left), y: y(box.top), w: x(box.right) - x(box.left), h: y(box.bottom) - y(box.top) }
}

/**
 * A Select box drawn from a press at `start` on the page drawn in `sheet`: once the pointer has moved a few pixels,
 * the box follows it (`show`), and let go, it chooses what lies inside it (region.ts). A press that never moved is a
 * click, and `click` runs instead.
 */
function drawBox(store: EditorStore, sheet: HTMLElement, pageId: Id, start: { x: number; y: number }, show: (area: Area | null) => void, click: () => void): void {
  let dragged = false
  const box = (e: PointerEvent): ScreenRect => ({ left: Math.min(start.x, e.clientX), top: Math.min(start.y, e.clientY), right: Math.max(start.x, e.clientX), bottom: Math.max(start.y, e.clientY) })
  const move = (e: PointerEvent): void => {
    if (!dragged && Math.hypot(e.clientX - start.x, e.clientY - start.y) < SLOP) return
    dragged = true
    show(areaOf(store.doc, pageId, sheet, box(e)))
  }
  const end = (e: PointerEvent): void => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    show(null)
    if (e.type === 'pointercancel' || !store.doc.page[pageId]) return
    if (!dragged) click()
    else store.select(regionChoice(store.doc, pageId, sheet, box(e), areaOf(store.doc, pageId, sheet, box(e))), 'objects')
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
}

/**
 * A page as the desk draws it: in its slot, `height` pixels tall, drawn only when `shown`; a long page at its drawn
 * size, with `near` telling which of its things to draw.
 */
interface Slot {
  id: Id
  page: SizedPage
  height: number
  shown: boolean
  near?: ((block: FreeBlock) => boolean) | undefined
  /** Where a sheet endless every way is drawn from, left of its paper's edge when it has grown left (less than 0). */
  left?: number | undefined
  /** A text runs on from this page (`from`), or runs on to it from a page before (`over`): its paper lies behind the text. */
  text?: { from: boolean; over: boolean } | undefined
}

/**
 * Which of a long page's things to draw, when the screen and the strips either side of it run from `top` to `bottom`
 * of it: every text, whose editor holds its words wherever they are, and the other things that reach into that band.
 * A page break shows nothing.
 */
function nearBand(top: number, bottom: number): (block: FreeBlock) => boolean {
  return (block) => block.type === 'frame' || (block.type !== 'break' && block.y < bottom && block.y + block.h > top)
}

/**
 * A new page at `at` in the page list, like the page above it (above the first, like the first): its size and its
 * paper. A text that ran on there goes on after it. One undo step; the desk scrolls to it.
 */
function insertPage(store: EditorStore, at: number, desk: HTMLElement | null): void {
  store.apply(insertPageOps(store.doc, at, drawnLay(store.doc), freshIds(store.doc)), { origin: 'toolbar' })
  requestAnimationFrame(() => desk?.querySelector(`.nw-page-slot[data-index="${at}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
}

/**
 * The desk: the note's pages in one scrolling area. Only the pages near the screen are drawn (`band`, from
 * `pagesInView`); the others are empty slots of the right height. `measure` runs once a frame at most while scrolling,
 * and asks for a redraw only when the band changes, so scrolling inside a band costs no render. With no store the note
 * is only shown; with one, `render` gives each block its editor, and the effects below take pictures and presses.
 */
export function PageView(props: PageViewProps) {
  const { store, doc: given } = props
  useTypingRuns(store)
  const doc = useSyncExternalStore(store?.subscribe ?? NO_STORE, () => (store ? store.doc : given))
  // A board is one endless page under a camera, which the view of pages cannot draw (board/BoardView.tsx, its code beside it).
  if (doc.kind === 'board') return <BoardWithCode doc={props.doc} zoom={props.zoom} onZoom={props.onZoom} assets={props.assets} store={store} active={props.active} />
  return <Pages {...props} />
}

function Pages({ doc: given, zoom, onZoom, assets = NO_ASSETS, store, topSpace = 0, heading, fit = false, onFit, active = true }: PageViewProps) {
  const doc = useSyncExternalStore(store?.subscribe ?? NO_STORE, () => (store ? store.doc : given))
  const pictures = useSyncExternalStore(store?.assets.subscribe ?? NO_STORE, () => store?.assets.snapshot() ?? assets)
  const desk = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => (store ? keepDesk(store, desk.current!) : undefined), [store])
  // Text that runs past a page's bottom margin continues on the next page; on a long page, it grows.
  useOverflow(store)
  // A note of one long page is one endless sheet, drawn at the size of what lies on it.
  const long = longPageOf(doc)
  const size = long ? shownSize(doc, long) : undefined
  const seamless = long !== undefined || doc.view === 'seamless'
  // In the seamless view, what of each page is folded away; each slot is as tall as what shows.
  const folds = useMemo(() => (seamless && !long ? foldsOf(doc) : undefined), [seamless, long, doc])
  const render = useCallback<FreeRenderer>(
    (block: FreeBlock) => {
      if (block.type === 'frame') {
        const look = frameStyle(doc, block, rowGap(doc, block, zoom, folds))
        return store ? <FrameEditor frame={block} store={store} look={look} /> : <FrameView frame={block} doc={doc} assets={pictures} look={look} />
      }
      return store ? <FreeBox block={block} doc={doc} store={store} urls={pictures} /> : <FreeView block={block} doc={doc} assets={pictures} />
    },
    [store, doc, pictures, zoom, folds],
  )
  // The texts that run on through pages, each with where it begins and ends among them.
  const running = useMemo(
    () =>
      long
        ? []
        : runningTexts(doc).map((text) => {
            const first = doc.pages.indexOf(text.page)
            return { id: text.id, first, last: first + partsOf(doc, text).length - 1 }
          }),
    [long, doc],
  )
  const gap = seamless ? 0 : PAGE_GAP
  // Room above the first page's own bar: a bar floating over the desk, over two rows, reaches about a gap below
  // `topSpace`, and would cover it. A page scrolled to stops as far down.
  const lead = store && topSpace > 0 ? topSpace + PAGE_GAP : topSpace
  // Where the first page starts on the desk: one sheet at its top, below that room; pages a gap lower, for their bars.
  const above = (seamless ? 0 : PAGE_GAP) + lead
  // A long page is measured in strips as tall as its paper, to tell which of its things are near the screen.
  const heights = long && size ? strips(size.h, long.h).map((h) => px(h, zoom)) : doc.pages.map((id, i) => px(sized(doc.page[id]!).h - (folds ? folds[i]!.top + folds[i]!.bottom : 0), zoom))
  const key = heights.join(',')
  // Which pages to draw, worked out as the view is drawn from where it was last scrolled to, so
  // a page just added near the screen is drawn at once: text pushed onto it can take the caret there.
  const scrolled = useRef({ top: 0, height: 1000 })
  const band = pagesInView(heights, scrolled.current.top, scrolled.current.height, 1, gap, above)
  const drawn = useRef(band)
  drawn.current = band
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const pageIds = useRef(doc.pages)
  pageIds.current = doc.pages

  const measure = useCallback(() => {
    const el = desk.current
    if (!el) return
    const sizes = key.split(',').map(Number)
    scrolled.current = { top: el.scrollTop, height: el.clientHeight }
    const next = pagesInView(sizes, el.scrollTop, el.clientHeight, 1, gap, above)
    if (next.first !== drawn.current.first || next.last !== drawn.current.last) redraw()
    // A note of one page, a long one too, is always in view.
    const ids = pageIds.current
    if (store) store.pageInView = ids.length === 1 ? ids[0] : ids[pageAt(sizes, el.scrollTop + el.clientHeight / 2, gap, above)]
  }, [key, gap, above, store])

  useEffect(() => {
    const el = desk.current!
    let frame = 0
    const later = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    el.addEventListener('scroll', later, { passive: true })
    const resize = new ResizeObserver(later)
    resize.observe(el)
    measure()
    return () => {
      el.removeEventListener('scroll', later)
      resize.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [measure])

  // A long page is as tall as its texts as they are drawn (geometry.ts, shownSize): measured after each change to the
  // note, as a text moved keeps its size, and whenever a text's drawn height changes by itself, as when a picture in it
  // loads. Texts are always drawn on a long page, wherever they are.
  const longId = long?.id
  const measureFeet = useCallback(() => {
    const sheet = longId === undefined ? null : desk.current?.querySelector<HTMLElement>(`.nw-page[data-page="${longId}"]`)
    if (!sheet || longId === undefined) return
    let foot = 0
    for (const text of sheet.querySelectorAll<HTMLElement>(':scope > .nw-frame')) foot = Math.max(foot, text.offsetTop + text.offsetHeight)
    // Measured in CSS pixels before the zoom's scale: 96 to the inch, 2540 units.
    if (keepTextFoot(longId, Math.round((foot * 2540) / 96))) redraw()
  }, [longId])
  useLayoutEffect(() => measureFeet(), [measureFeet, doc])
  const texts = long?.free
  useEffect(() => {
    const sheet = longId === undefined ? null : desk.current?.querySelector<HTMLElement>(`.nw-page[data-page="${longId}"]`)
    if (!sheet) return
    const resize = new ResizeObserver(() => measureFeet())
    for (const text of sheet.querySelectorAll(':scope > .nw-frame')) resize.observe(text)
    return () => resize.disconnect()
  }, [measureFeet, longId, texts])

  // Zooming keeps one point still: the one under the pointer, or else the middle of the view.
  const anchor = useRef<{ x: number; y: number } | null>(null)
  const shownZoom = useRef(zoom)
  useEffect(() => {
    const el = desk.current!
    const onWheel = (event: WheelEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || !onZoom) return
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      anchor.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      onZoom(clampZoom(zoom * Math.exp(-event.deltaY * 0.0015)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoom, onZoom])
  useLayoutEffect(() => {
    const el = desk.current!
    const before = shownZoom.current
    shownZoom.current = zoom
    if (before === zoom) return
    const { x, y } = anchor.current ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 }
    anchor.current = null
    const ratio = zoom / before
    el.scrollLeft = (el.scrollLeft + x) * ratio - x
    el.scrollTop = (el.scrollTop + y) * ratio - y
    measure()
  }, [zoom, measure])

  // A sheet endless every way that grows left moves all on it right by as much, and the desk scrolls as far, so what
  // was under the pen stays under it; one that shrinks back, the other way. Opened grown left, it shows from the
  // paper's edge, as any other sheet does.
  const grownLeft = size?.left ?? 0
  const shownLeft = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    const before = shownLeft.current
    shownLeft.current = grownLeft
    if (before !== grownLeft) desk.current!.scrollLeft += px((before ?? 0) - grownLeft, zoom)
  }, [grownLeft, zoom])

  // Fit width: one sheet as wide as the desk; a long page by its paper's width (a sheet endless across grows past it as
  // it is written on, and scrolls), the seamless view by its widest page. Whole pages show at their actual size.
  const fitTo = !seamless ? undefined : long ? long.w : Math.max(...doc.pages.map((id) => sized(doc.page[id]!).w))
  // Worked out before the view is first drawn, and again as the desk changes size, with the window or a panel opened
  // beside the notes. What shows at the top of the desk stays there.
  useLayoutEffect(() => {
    if (!fit || !onFit) return
    const el = desk.current!
    const fitted = (): void => {
      const next = fitTo === undefined ? 1 : fitZoom(el.clientWidth, fitTo)
      if (Math.abs(next - shownZoom.current) < 0.001) return
      anchor.current = { x: 0, y: 0 }
      onFit(next)
    }
    fitted()
    const resize = new ResizeObserver(fitted)
    resize.observe(el)
    return () => resize.disconnect()
  }, [fit, onFit, fitTo])

  // Pictures pasted outside the text, or dropped on the paper.
  useEffect(() => {
    if (!store) return
    const el = desk.current!
    const carriesFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') === true
    // A thing made, dragged from the side panel's scratch pad.
    const carriesMade = (event: DragEvent): boolean => event.dataTransfer?.types.includes(MADE_TYPE) === true
    // A file dropped where nothing takes it must not make the browser leave the note to show it.
    const guard = (event: DragEvent): void => {
      if (carriesFiles(event)) event.preventDefault()
    }
    const onDragOver = (event: DragEvent): void => {
      if (!carriesFiles(event) && !carriesMade(event)) return
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'copy'
    }
    const onDrop = (event: DragEvent): void => {
      if (!event.defaultPrevented && carriesMade(event)) {
        event.preventDefault()
        const sheet = sheetAt(event.target as Element, event.clientY)
        const page = sheet?.dataset.page === undefined ? undefined : sizedPage(store.doc.page[sheet.dataset.page])
        if (!sheet || !page) return
        const rect = sheet.getBoundingClientRect()
        const drawn = shownSize(store.doc, page)
        const room = roomAt(store, page.id, ((event.clientX - rect.left) / rect.width) * drawn.w, ((event.clientY - rect.top) / rect.height) * drawn.h)
        if (room) putMade(store, event.dataTransfer!.getData(MADE_TYPE), room)
        return
      }
      // A frame took the pictures into its text.
      if (event.defaultPrevented || !carriesFiles(event)) return
      event.preventDefault()
      const sheet = sheetAt(event.target as Element, event.clientY)
      const page = sheet?.dataset.page === undefined ? undefined : sizedPage(store.doc.page[sheet.dataset.page])
      const files = pictureFiles(event.dataTransfer)
      if (!sheet || !page || files.length === 0) return
      const rect = sheet.getBoundingClientRect()
      const drawn = shownSize(store.doc, page)
      const x = ((event.clientX - rect.left) / rect.width) * drawn.w
      const y = ((event.clientY - rect.top) / rect.height) * drawn.h
      void addPictures(store, files, { page: page.id, x, y })
    }
    const onPaste = (event: ClipboardEvent): void => {
      const target = event.target instanceof Element ? event.target : null
      // Text, form fields and captions take their own pastes.
      if (event.defaultPrevented || target?.closest('.ProseMirror, input, textarea, select, [contenteditable="true"]')) return
      const files = pictureFiles(event.clipboardData)
      if (files.length === 0) return
      event.preventDefault()
      void addPictures(store, files, pictureSpot(store))
    }
    el.addEventListener('dragover', onDragOver)
    el.addEventListener('drop', onDrop)
    window.addEventListener('dragover', guard)
    window.addEventListener('drop', guard)
    // A paste outside the text goes to the note that has the keys.
    if (active) window.addEventListener('paste', onPaste)
    return () => {
      el.removeEventListener('dragover', onDragOver)
      el.removeEventListener('drop', onDrop)
      window.removeEventListener('dragover', guard)
      window.removeEventListener('drop', guard)
      window.removeEventListener('paste', onPaste)
    }
  }, [store, active])

  // Delete removes the blocks chosen as objects, and Escape lets them go. The
  // word marks' keys act on the text of chosen blocks and the pieces a Select
  // box holds, as they do in text.
  // Keys typed in text or a field are theirs.
  useEffect(() => {
    if (!store || !active) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || store.selectionKind !== 'objects') return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input, textarea, select, .ProseMirror')) return
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const name = (event.shiftKey ? SHIFT_MARK_KEYS : MARK_KEYS)[event.key.toLowerCase()]
        const pieces = chosenPieces(store.doc, store.selection)
        if (name === undefined || pieces.length === 0) return
        event.preventDefault()
        const ops = wordOps(store.doc, pieces, { [name]: !marksOver(store.doc, pieces)[name] })
        try {
          store.apply(ops, { origin: 'selection' })
        } catch (error) {
          console.warn('shellnote: that mark does not fit what the box holds', error)
        }
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        removeChosen(store)
      } else if (event.key === 'Escape') {
        store.select({ blocks: [] }, 'objects')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [store, active])

  const tool = useSyncExternalStore(store?.subscribeTool ?? NO_STORE, () => store?.tool ?? 'type')
  const selection = useSyncExternalStore(store?.subscribeSelection ?? NO_STORE, () => store?.selection ?? NOTHING)
  const [marquee, setMarquee] = useState<Area | null>(null)
  const [draft, setDraft] = useState<(DraftSpot & { key: number }) | null>(null)
  const drafts = useRef(0)

  // A page deleted, with all on it, as one undo step: "Page N deleted" and its Undo stay a few seconds, and go as soon
  // as the note changes again, so that Undo only ever takes back the delete. A note keeps one page at least.
  const [gone, setGone] = useState<{ number: number; at: number; doc: Doc } | null>(null)
  const deletePage = (id: Id): void => {
    if (!store) return
    const at = store.doc.pages.indexOf(id)
    if (at < 0 || store.doc.pages.length < 2) return
    try {
      store.apply(removePageOps(store.doc, id, drawnLay(store.doc)), { origin: 'toolbar' })
    } catch (error) {
      console.warn('shellnote: the page could not be deleted', error)
      return
    }
    setGone({ number: at + 1, at, doc: store.doc })
  }
  useEffect(() => {
    if (!store || !gone) return
    if (store.doc !== gone.doc) {
      setGone(null)
      return
    }
    const timer = window.setTimeout(() => setGone(null), TOAST_MS)
    const off = store.subscribe(() => {
      if (store.doc !== gone.doc) setGone(null)
    })
    return () => {
      window.clearTimeout(timer)
      off()
    }
  }, [store, gone])
  const undoDelete = (): void => {
    if (!store || !gone) return
    setGone(null)
    if (store.doc !== gone.doc || !store.undo()) return
    requestAnimationFrame(() => desk.current?.querySelector(`.nw-page-slot[data-index="${gone.at}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }

  // The Select tool: a box drawn anywhere on a page, even over text or a
  // picture, takes only what is inside it (region.ts). The press is caught on
  // its way down, before the text or the picture under it can take it; only
  // a block placed on the page and chosen alone keeps its press, to be moved.
  // A click with no box on typed words puts the caret there, as in Word, and
  // Type comes back: there is no tool to change before typing again.
  useEffect(() => {
    if (!store || tool !== 'select') return
    const el = desk.current!
    const onDown = (event: PointerEvent): void => {
      if (event.button !== 0) return
      const target = event.target as Element
      const sheet = sheetAt(target, event.clientY)
      const pageId = sheet?.dataset.page
      const before = store.selectionKind === 'objects' ? store.selection.blocks : []
      // Found now: letting go of the choice below redraws chosen words, taking the element pressed out of the page.
      const on = blockUnder(store.doc, target)
      // A picture that lies behind the text is what is pressed, whatever words lie over it; anything else over it comes first.
      const behind = on === undefined || store.doc.block.get(on)?.type === 'text' ? behindAt(event.clientX, event.clientY) : undefined
      const hit = behind?.querySelector<HTMLElement>('[data-id]')?.dataset.id ?? on
      const words = !behind && !event.shiftKey && target.closest(TEXT_LINE) !== null
      // A block placed on the page that is already chosen, alone, moves, or resizes from a corner, as with Type.
      const placed = target.closest<HTMLElement>('[data-free]')
      if (placed?.dataset.selected !== undefined && !event.shiftKey && before.length === 1) return
      // So does one behind the text, pressed through the words over it, and one in a text, by itself.
      if (behind?.dataset.selected !== undefined && !event.shiftKey && before.length === 1) {
        event.preventDefault()
        event.stopPropagation()
        pressBehind(behind, event)
        return
      }
      if (!event.shiftKey && before.length === 1 && target.closest('.ProseMirror .nw-image[data-chosen] > .nw-image-pic')) return
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      store.select({ blocks: [] }, 'objects')
      // Beside the pages, such as on the scroll bar, the press is the desk's own.
      if (!sheet || pageId === undefined || !store.doc.page[pageId]) return
      event.preventDefault()
      event.stopPropagation()
      const start = { x: event.clientX, y: event.clientY }
      drawBox(store, sheet, pageId, start, setMarquee, () => {
        if (words) {
          store.setTool('type')
          caretAt(store, start.x, start.y)
          return
        }
        // A click elsewhere chooses the block under it, or with Shift adds it or lets it go.
        if (hit === undefined || !store.doc.block.get(hit)) return
        const blocks = !event.shiftKey ? [hit] : before.includes(hit) ? before.filter((id) => id !== hit) : [...before, hit]
        store.select({ blocks }, 'objects')
      })
    }
    el.addEventListener('pointerdown', onDown, true)
    return () => el.removeEventListener('pointerdown', onDown, true)
  }, [store, tool])

  // A key typed while nothing has the caret goes where the caret last was, shown grey, as typing in Word always goes to
  // the insertion point: a letter is never lost, and with another tool in hand Type comes back. Only after a press on
  // the note, its tool bar or a menu from it, so that keys typed after a press on another panel stay out of the note.
  useEffect(() => {
    if (!store || !active) return
    let ours = true
    const onPress = (event: PointerEvent): void => {
      ours = event.target instanceof Element && event.target.closest(NOTE_PLACES) !== null
    }
    const onKey = (event: KeyboardEvent): void => {
      // A letter, a digit, a sign or a space: one character, not a named key such as Enter or an arrow.
      if (!ours || event.defaultPrevented || event.isComposing || [...event.key].length !== 1) return
      // AltGr, which some keyboards need for letters and signs, comes as Ctrl and Alt together.
      if (event.metaKey || ((event.ctrlKey || event.altKey) && !event.getModifierState('AltGraph'))) return
      if (document.activeElement !== null && document.activeElement !== document.body) return
      if (document.querySelector('[aria-modal="true"]')) return
      if (store.selectionKind === 'objects' && (store.selection.blocks.length > 0 || (store.selection.words?.length ?? 0) > 0)) return
      const editor = activeEditor.get()
      const typing = (): void => {
        if (store.tool !== 'type' && store.tool !== 'free') store.setTool('type')
      }
      if (editor && typeAt(editor, event.key, typing)) event.preventDefault()
    }
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [store, active])

  // The Hand: a drag moves the sheet, as a finger does, and writes or chooses nothing.
  useEffect(() => {
    if (!store || tool !== 'hand') return
    const el = desk.current!
    const onDown = (event: PointerEvent): void => {
      if (event.button !== 0 || (event.target instanceof Element && event.target.closest('button, input, select, textarea'))) return
      event.preventDefault()
      event.stopPropagation()
      const start = { x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop }
      el.dataset.grabbing = ''
      const move = (e: PointerEvent): void => {
        el.scrollLeft = start.left - (e.clientX - start.x)
        el.scrollTop = start.top - (e.clientY - start.y)
      }
      const end = (): void => {
        delete el.dataset.grabbing
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    }
    el.addEventListener('pointerdown', onDown, true)
    return () => el.removeEventListener('pointerdown', onDown, true)
  }, [store, tool])

  /**
   * A press on bare paper, or beside the pages, lets go of what is chosen, or
   * with Shift keeps it. With Type, a click on a page puts the caret on the
   * nearest line, as in Word, and a mouse's drag there draws a Select box, as
   * in PowerPoint, so Select is needed only for a box over text; with the Free
   * cursor, a click puts a caret where it clicks, for a new frame. Blocks
   * handle presses on themselves; the Select tool handles every press itself,
   * above.
   */
  /**
   * With Type, a double-click on bare paper starts a text there, the caret in it, as Word's Click and Type and OneNote
   * do: what the free cursor does with one click. One click still puts the caret on the nearest line.
   */
  const onPaperTwice = (event: ReactMouseEvent): void => {
    if (!store || tool !== 'type' || event.button !== 0 || !landed(event)) return
    const target = event.target as Element
    if (target.closest('[data-id], [data-free], .nw-draft, button, input, select, textarea, a[href]')) return
    const sheet = sheetAt(target, event.clientY)
    const pageId = sheet?.dataset.page
    if (!sheet || pageId === undefined || !store.doc.page[pageId]) return
    const at = areaOf(store.doc, pageId, sheet, { left: event.clientX, top: event.clientY, right: event.clientX, bottom: event.clientY })
    const page = sized(store.doc.page[pageId]!)
    const drawn = shownSize(store.doc, page)
    setDraft({ key: ++drafts.current, page: pageId, ...frameSpotAt(page, at.x, at.y, drawn.w, drawn.left) })
  }

  const onPaper = (event: ReactPointerEvent): void => {
    if (!store || event.button !== 0 || tool === 'select' || isInkTool(tool) || !landed(event)) return
    const target = event.target as Element
    if (target.closest('[data-id], [data-free], .nw-draft')) return
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const shift = event.shiftKey
    store.select({ blocks: shift && store.selectionKind === 'objects' ? store.selection.blocks : [] }, 'objects')
    const sheet = sheetAt(target, event.clientY)
    const pageId = sheet?.dataset.page
    if (shift || !sheet || pageId === undefined || !store.doc.page[pageId]) return
    if (tool === 'type') {
      // A finger's drag scrolls, so only a mouse draws a box; the caret then comes once the button is let go.
      if (event.pointerType === 'mouse') {
        event.preventDefault()
        const start = { x: event.clientX, y: event.clientY }
        drawBox(store, sheet, pageId, start, setMarquee, () => caretNear(store.doc, pageId, sheet, start.x, start.y))
        return
      }
      // Kept from the browser, which would take the focus back off the text.
      if (caretNear(store.doc, pageId, sheet, event.clientX, event.clientY)) event.preventDefault()
      return
    }
    event.preventDefault()
    const at = areaOf(store.doc, pageId, sheet, { left: event.clientX, top: event.clientY, right: event.clientX, bottom: event.clientY })
    const page = sized(store.doc.page[pageId]!)
    const drawn = shownSize(store.doc, page)
    setDraft({ key: ++drafts.current, page: pageId, ...frameSpotAt(page, at.x, at.y, drawn.w, drawn.left) })
  }

  // The page the pointer is over is marked, for its delete: over a text that runs on, that is the page at the pointer's
  // height, which the browser's own :hover does not know.
  const point = (event: { target: EventTarget; clientY: number } | undefined): void => {
    const target = event?.target instanceof Element ? event.target : undefined
    const now = (target && sheetAt(target, event!.clientY)?.closest('.nw-page-slot')) ?? target?.closest('.nw-page-slot')
    for (const slot of desk.current?.querySelectorAll('.nw-page-slot[data-pointed]') ?? []) if (slot !== now) slot.removeAttribute('data-pointed')
    if (now && !now.hasAttribute('data-pointed')) now.setAttribute('data-pointed', '')
  }

  // Every page is drawn on one stage, at its real size, one below another and centred, and the stage is scaled as a
  // whole for the zoom: so what lies on one page and what lies on the next are drawn over and under each other as things
  // on one page are, and a highlighter is multiplied with the words behind it whichever page they began on.
  // Each page begins on a whole pixel of the stage's own, as the browser draws what lies on it from there: a line the pen
  // drew is then kept just where it was.
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
  const whole = (onStage: number): number => Math.round(onStage * dpr) / dpr
  const tops: number[] = []
  let down = 0
  for (const height of heights) {
    tops.push(whole(down / zoom))
    down += height + gap
  }
  // The box of a Select, kept on the page until something else is selected.
  const region = store && store.selectionKind === 'objects' && selection.here && 'page' in selection.here ? selection.here : undefined
  // The slots: each page, or a long page's one sheet at its drawn size, its things drawn only near the screen.
  const slots: Slot[] =
    long && size
      ? [{ id: long.id, page: { ...long, w: size.w, h: size.h }, height: px(size.h, zoom), shown: true, near: nearBand(long.h * band.first, long.h * (band.last + 1)), left: size.left }]
      : doc.pages.map((id, i) => {
          const near = i >= band.first && i <= band.last
          // A text that runs on to a page near the screen is drawn from its own page, wherever that is: nothing else of it is.
          const reaching = near ? undefined : new Set(running.filter((text) => text.first === i && text.last >= band.first && i <= band.last).map((text) => text.id))
          const text = running.length === 0 ? undefined : { from: running.some((one) => one.first === i), over: running.some((one) => one.first < i && i <= one.last) }
          return {
            id,
            page: sized(doc.page[id]!),
            height: heights[i]!,
            shown: near || (reaching?.size ?? 0) > 0,
            ...(reaching && reaching.size > 0 ? { near: (block: FreeBlock) => reaching.has(block.id) } : {}),
            ...(text && (text.from || text.over) ? { text } : {}),
          }
        })

  const widest = Math.max(...slots.map(({ page, left = 0 }) => page.w - left))

  return (
    <div className="nw-desk" ref={desk} data-tool={store ? tool : undefined} onPointerDown={store ? onPaper : undefined} onDoubleClick={store ? onPaperTwice : undefined}>
      <div
        className="nw-pages"
        data-view={seamless ? 'seamless' : undefined}
        data-long={long ? '' : undefined}
        data-paperless={seamless && doc.kind === 'text' ? '' : undefined}
        style={
          {
            // One sheet reaches the desk's sides and starts at its top; pages have a gap round them, for their bars.
            paddingTop: above,
            paddingBottom: PAGE_GAP,
            paddingLeft: seamless ? 0 : PAGE_GAP,
            paddingRight: seamless ? 0 : PAGE_GAP,
            gap,
            '--nw-page-gap': `${PAGE_GAP}px`,
            '--nw-top-space': `${lead}px`,
            ...(seamless ? { '--nw-sheet-w': `${px(size ? size.w - (size.left ?? 0) : sized(doc.page[doc.pages[0]!]!).w, zoom)}px` } : {}),
          } as CSSProperties
        }
      >
        <div className="nw-sheets" style={{ width: px(widest, zoom), height: slots.reduce((sum, slot) => sum + slot.height, gap * (slots.length - 1)) }}>
          <div className="nw-stage" onPointerMove={store && !seamless ? point : undefined} onPointerLeave={store && !seamless ? () => point(undefined) : undefined} style={{ transform: `scale(${zoom})`, '--nw-zoom': zoom } as CSSProperties}>
            {slots.map(({ id, page, height, shown, near, left = 0, text }, i) => {
              const folded = folds ? px(folds[i]!.top) : 0
              // A sheet grown left of its paper's edge: the slot as much wider, the paper's edge as far in.
              const inset = px(-left)
              const width = px(page.w - left)
              return (
                <div key={id} className="nw-page-slot" data-index={i} data-shown={shown ? '' : undefined} data-over={text?.over ? '' : undefined} style={{ left: whole(px((widest - page.w + left) / 2)), top: tops[i] ?? 0, width, height: height / zoom }}>
                  {shown && text ? (
                    <div className="nw-paper" aria-hidden>
                      <div data-bg={page.bg} style={{ top: folded > 0 ? -folded : undefined, width, height: px(page.h) }} />
                    </div>
                  ) : null}
                  {shown ? (
                    <div className="nw-page-zoom" style={{ left: inset > 0 ? inset : undefined, top: folded > 0 ? -folded : undefined }}>
                      <PageBox page={page} doc={doc} assets={pictures} render={render} near={near} left={left < 0 ? left : undefined} text={text}>
                        {i === 0 && doc.kind === 'text' && heading !== undefined ? <TitleHead doc={doc} line={heading} editable={store !== undefined} /> : null}
                        {store && draft?.page === id ? (
                          <DraftFrame
                            key={draft.key}
                            store={store}
                            spot={draft}
                            onDone={() => setDraft((now) => (now?.key === draft.key ? null : now))}
                          />
                        ) : null}
                        {marquee?.page === id ? <div className="nw-marquee" style={{ left: mm(marquee.x), top: mm(marquee.y), width: mm(marquee.w), height: mm(marquee.h) }} /> : null}
                        {!marquee && region?.page === id ? <div className="nw-region" style={{ left: mm(region.x), top: mm(region.y), width: mm(region.w), height: mm(region.h) }} /> : null}
                        {store && doc.media ? <VideoMarks store={store} doc={doc} page={page} /> : null}
                        {store && doc.programs ? <ProgramMarks store={store} doc={doc} page={page} /> : null}
                      </PageBox>
                    </div>
                  ) : null}
                  {store && shown && !seamless ? (
                    <div className="nw-page-bar">
                      <span className="nw-page-number">Page {i + 1}</span>
                      <button
                        type="button"
                        className="nw-page-insert"
                        aria-label={i === 0 ? 'Insert a page before page 1' : `Insert a page between pages ${i} and ${i + 1}`}
                        title="Insert a page here"
                        onClick={() => insertPage(store, i, desk.current)}
                      >
                        <Plus size={14} strokeWidth={2.5} aria-hidden />
                      </button>
                      {doc.pages.length > 1 ? (
                        <button type="button" className="nw-page-delete" aria-label={`Delete page ${i + 1}`} title={`Delete page ${i + 1}`} onClick={() => deletePage(id)}>
                          <Trash2 size={14} aria-hidden />
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
        {store && !seamless ? (
          <button type="button" className="nw-add-page" aria-label="Add a page" title="Add a page at the end, like the last one" onClick={() => insertPage(store, doc.pages.length, desk.current)}>
            <Plus size={22} strokeWidth={2.5} aria-hidden />
          </button>
        ) : null}
        {store && seamless && !long ? <SpareRoom doc={doc} zoom={zoom} /> : null}
      </div>
      {store ? <PictureLayoutMenu store={store} /> : null}
      {store ? <PenLayer store={store} desk={desk} zoom={zoom} onZoom={onZoom} /> : null}
      {gone
        ? createPortal(
            <div className="nw-page-toast" role="status">
              <span>Page {gone.number} deleted</span>
              <button type="button" className="nw-page-toast-action" aria-label={`Undo deleting page ${gone.number}`} data-command="edit.undo" onClick={undoDelete}>
                Undo
              </button>
              <button type="button" className="nw-ibtn" aria-label="Dismiss" onClick={() => setGone(null)}>
                <X size={14} aria-hidden />
              </button>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}

/** Under the last page of the seamless view, a third of a page of the same paper, to write on: what is put there goes on a new page. */
function SpareRoom({ doc, zoom }: { doc: Doc; zoom: number }) {
  const last = sized(doc.page[doc.pages[doc.pages.length - 1]!]!)
  return <div className="nw-spare" data-for={last.id} data-bg={last.bg} aria-hidden style={{ width: px(last.w, zoom), height: px(Math.round(last.h / 3), zoom), '--nw-zoom': zoom } as CSSProperties} />
}
