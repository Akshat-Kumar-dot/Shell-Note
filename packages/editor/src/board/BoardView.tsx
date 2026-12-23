// The board on the screen (the Board, step 2): its one endless page under a camera that moves and zooms over it, with
// no edge (camera.ts). Steps are drawn by core's outlines with their words where core measured them, links by core's
// routes with their words where core placed them knowing every link (drawing.ts); text boxes, ink and pictures as on a
// page. Only what lies near the view is drawn.
//
// What a press does:
//   the Hand, Space held, the middle button, a finger on the bare board    moves the board
//   Ctrl and the wheel, a touchpad's pinch, two fingers                     zoom about the pointer
//   the wheel alone                                                         moves the board (with Shift, across)
//   Select, on a step, a text box, ink or a picture                         chooses it (with Shift, adds it or lets it
//                                                                           go); a drag moves what is chosen, a step's
//                                                                           middle to the nearest dot (Alt: freely)
//   Select, on a link                                                       chooses the link
//   Select, a drag on the bare board                                        chooses what lies wholly inside the box
//   a corner of the one chosen step, picture or text box                    sizes it (a text box, its width)
//   Step, a drag on the bare board, or a click                              a step of the tool's shape over the box
//                                                                           dragged, or of the usual size, the caret in it
//   Step, a drag from a step; any tool, a drag from a step's point          a link: let go on another step, the two are
//                                                                           joined; on the bare board, a step of the same
//                                                                           shape is made there, joined
//   a drag of a chosen link's end onto another step                         that end moves there, its words and look kept
//   Text, a click on the bare board; on a step or a text box                a text box there; types in it
//   a double-click on a step, a text box or a link                          types its words
//   Select, a double-click on the bare board                                a step of the shape last used about it,
//                                                                           the caret in it
//   the pen, the highlighter, the eraser                                    write and erase, through the camera, as on
//                                                                           a page (ink/PenLayer.tsx): a shape held
//                                                                           still becomes a step, a stroke from a step
//                                                                           to another a link, a stroke written on a
//                                                                           step its ink (core's board/pen.ts)
// While a link is drawn, only a straight line from where it began to the pointer shows, and the step it would join
// shows its points, the one it will use marked: code chooses the sides (bd19a). Points show on the step the pointer is
// over, on the chosen step, on every step while the Step tool is in hand, and at the ends of a chosen link; never
// with a preview of a step or link to come, nor anything worked out to add, and never in a link's middle (the patents
// check, rules 1 and 7, rule 1 read again on 18 December); Customise turns them off.
// Tab adds a step after the chosen one, Enter types its words, and so does a letter typed, going in at their
// end; Delete removes what is chosen, Escape stops typing and
// then lets go, the arrows move what is chosen 1 mm (with Shift, 5 mm). Each change is one undo step. Where the view was
// left is kept on this device, never in the note.
//
// A canvas is a board of cards, groups and arrows (hand.ts says what differs): a press, a drag, a corner, a point and the
// keys do the same for a card as for a step above, and
//   a double-click on the bare canvas                                       makes a card there, the caret in it
//   an arrow let go on the bare canvas                                      makes a card there, joined, the caret in it
//   a drag                                                                  takes a card's corner to the nearest dot, and
//                                                                           a group with all that lies wholly in it
//   Tab                                                                     adds a card to the right, joined
// Its buttons stand at its right and its foot, and over what is chosen (CanvasControls.tsx, CanvasBar.tsx).
import { CARD, drawnBox, idTaken, isEndless, isLinked, LABEL_SIZE, labelSize, LEAST_AREA, linkKey, linksOf, newAreaOp, newCardOps, newId, newStepOp, overlaps, preparePointers, roomNear, roundCards, type AreaBlock, type Box, type Doc, type DrawnLink, type FreeBlock, type Id, type InkBlock, type NodeBlock, type Op, type Point, type Side } from '@shellnote/core'
import { TextSelection } from '@tiptap/pm/state'
import { flushSync } from 'react-dom'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { FrameView, InkView, PlacedView, type AssetUrls } from '../blocks.js'
import { commands } from '../commands/index.js'
import { cardLook } from '../running.js'
import { keepDesk, landed } from '../desks.js'
import { CORNERS, type Corner } from '../drag.js'
import { activeEditor, cardAsked, editorOf, focusAt, frameEditors } from '../frame/active.js'
import { DraftFrame, type DraftSpot } from '../frame/DraftFrame.js'
import { FrameEditor } from '../frame/FrameEditor.js'
import { mm, PX_PER_MM } from '../geometry.js'
import { boardPoints, canvasDots } from '../layout/custom.js'
import { PenLayer, type PenBoard } from '../ink/PenLayer.js'
import { heightOp } from '../overflow.js'
import { removeChosen, toggleChosen } from '../selection.js'
import { isInkTool, type EditorStore } from '../store.js'
import { boardMoves, chosenCard, chosenLink, linkWordsAsked, onScreen, ownerOf, typingStep } from './active.js'
import { AreaView } from './AreaView.js'
import { centredOn, clampBoardZoom, fitting, panBy, pxPerUnit, seen, toBoard, toDot, zoomAt, type Camera } from './camera.js'
import { CanvasBar } from './CanvasBar.js'
import { CanvasControls, type Placed } from './CanvasControls.js'
import { CardView } from './CardView.js'
import { EmbedView, opensInside } from './EmbedView.js'
import { edgesOnDots, fixedOf, handOf, onDots, type Hand, type Joining } from './hand.js'
import { LinkLayer } from './LinkLayer.js'
import { boxOf, Drawing, nextArea } from './near.js'
import { addStepAfter } from './next.js'
import { NotePicker } from './NotePicker.js'
import { chooseFiles, NOTE_DRAG, putFiles, putNote, putWords, takesFile, type Spot } from './put.js'
import { StepView } from './StepView.js'
import { StepWords } from './StepWords.js'

export interface BoardViewProps {
  doc: Doc
  zoom: number
  onZoom?: ((zoom: number) => void) | undefined
  assets?: AssetUrls | undefined
  store?: EditorStore | undefined
  /** The board has the keys: with two notes side by side, the one last pressed on (PageView's `active`). */
  active?: boolean | undefined
}

const NO_ASSETS: AssetUrls = {}
const NO_STORE = (): (() => void) => () => {}
const NONE = { blocks: [] as Id[] }
/** How far a pointer travels, in screen pixels, before a press becomes a drag. */
const SLOP = 3
/** The arrow keys move what is chosen 1 mm, or 5 mm with Shift. */
const NUDGE = 100
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
/** The narrowest a corner makes a text box: 20 mm. */
const MIN_TEXT = 2000
/** A text box the Text tool puts on the board: 60 mm wide, its first line on the point clicked. */
const TEXT_BOX = 6000
const HALF_LINE = 300
/** Room round ink, so the ends of its strokes are never cut: 5 mm. */
const INK_ROOM = 500
/** How near a card an arrow let go still joins it, in screen pixels: on a canvas. */
const REACH = 12
/** A line on the wheel, in pixels, for a wheel that counts lines. */
const WHEEL_LINE = 16
/** The four points where links join a step: the middle of each side. */
const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left']

/** Where the view of each board was left, on this device. */
const viewKey = (id: Id): string => `shellnote:board-view:${id}`
function savedView(id: Id): Camera | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(viewKey(id)) ?? 'null')
    if (typeof value !== 'object' || value === null) return undefined
    const { x, y, zoom } = value as Record<string, unknown>
    return typeof x === 'number' && typeof y === 'number' && typeof zoom === 'number' && Number.isFinite(x + y + zoom) ? { x, y, zoom: clampBoardZoom(zoom) } : undefined
  } catch {
    return undefined
  }
}
function saveView(id: Id, camera: Camera): void {
  try {
    localStorage.setItem(viewKey(id), JSON.stringify({ x: Math.round(camera.x), y: Math.round(camera.y), zoom: camera.zoom }))
  } catch {
    // Storage is off: the view is found again the next time.
  }
}

/** A block's box as drawn now: where a drag under way is taking it. */
function boxNow(block: FreeBlock, live: Live): Box {
  const box = boxOf(block)
  if (live?.kind === 'size' && live.id === block.id) return live.box
  if (live?.kind === 'move') {
    const moving = live.ids.has(block.id) || (block.type === 'ink' && block.on !== undefined && live.ids.has(block.on))
    if (moving) return { ...box, x: box.x + live.dx, y: box.y + live.dy }
  }
  return box
}

/** A step's letters, as theme.css draws its words: 3.5 mm. */
const STEP_LETTER = 3.5
/** Letters smaller than this on the screen are too small to read: drawn as grey bars, 5 pixels. */
const FAR_PX = 5
/** No cards. */
const NO_CARDS: ReadonlySet<Id> = new Set()

/** The box round everything on a board's page; none on an empty board. */
function contentBox(doc: Doc, free: readonly Id[]): Box | undefined {
  let box: { x0: number; y0: number; x1: number; y1: number } | undefined
  for (const id of free) {
    const block = doc.block.get(id)
    if (!block || !('page' in block)) continue
    const b = boxOf(block)
    box = box ? { x0: Math.min(box.x0, b.x), y0: Math.min(box.y0, b.y), x1: Math.max(box.x1, b.x + b.w), y1: Math.max(box.y1, b.y + b.h) } : { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }
  }
  return box && { x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 }
}

/** The box round some boxes; none for none. */
function boxRound(boxes: readonly Box[]): Box | undefined {
  if (boxes.length === 0) return undefined
  const [x, y] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))]
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y }
}

/** A box of the board as it lies in the view, in pixels. */
function inView(camera: Camera, box: Box | undefined): Box | undefined {
  if (!box) return undefined
  const k = pxPerUnit(camera.zoom)
  return { x: (box.x - camera.x) * k, y: (box.y - camera.y) * k, w: box.w * k, h: box.h * k }
}

const endTitle = (canvas: boolean, end: 'from' | 'to'): string =>
  canvas
    ? end === 'from' ? 'Drag onto a side of a card: the arrow leaves it there instead' : 'Drag onto a side of a card: the arrow leads there instead'
    : end === 'from' ? 'Drag onto another step: the link leaves it instead' : 'Drag onto another step: the link leads there instead'

/** What a press chooses: a text box's paragraphs, else the block. */
function chosenIds(doc: Doc, block: FreeBlock): Id[] {
  return block.type === 'frame' ? (block.kids.length > 0 ? block.kids : [block.id]) : [block.id]
}

/** A box made by dragging one corner of another, `dx`, `dy` along; a picture keeps its shape. */
function sizedBox(from: Box, corner: Corner, dx: number, dy: number, keepShape: boolean, least: { w: number; h: number }): Box {
  const west = corner === 'nw' || corner === 'sw'
  const north = corner === 'nw' || corner === 'ne'
  let w = Math.max(least.w, from.w + (west ? -dx : dx))
  let h = Math.max(least.h, from.h + (north ? -dy : dy))
  if (keepShape) {
    const ratio = from.w / from.h
    if (w / h > ratio) h = Math.max(least.h, w / ratio)
    else w = Math.max(least.w, h * ratio)
  }
  w = Math.round(w)
  h = Math.round(h)
  return { x: west ? from.x + from.w - w : from.x, y: north ? from.y + from.h - h : from.y, w, h }
}

/** A card's box with the corner dragged on the nearest dot, never smaller than the least it is made. */
function cornerOnDots(box: Box, corner: Corner, least: { w: number; h: number }): Box {
  const west = corner === 'nw' || corner === 'sw'
  const north = corner === 'nw' || corner === 'ne'
  const [right, bottom] = [box.x + box.w, box.y + box.h]
  const x = west ? Math.min(toDot(box.x), right - least.w) : box.x
  const y = north ? Math.min(toDot(box.y), bottom - least.h) : box.y
  return { x, y, w: west ? right - x : Math.max(least.w, toDot(right) - box.x), h: north ? bottom - y : Math.max(least.h, toDot(bottom) - box.y) }
}

/** A board's links while some steps are being moved or sized: those of the steps in hand run from where they are going. */
function linksLive(hand: Hand, links: readonly DrawnLink[], doc: Doc, boxes: ReadonlyMap<Id, Box>): DrawnLink[] {
  return links.map((link) => {
    const [a, b] = [boxes.get(link.from), boxes.get(link.to)]
    if (!a && !b) return link
    const route = hand.route(doc, link, a, b)
    if (!link.label) return { ...link, route }
    const size = labelSize(link.link.label ?? '')
    return { ...link, route, label: { x: Math.round(route.label.x - size.w / 2), y: Math.round(route.label.y - size.h / 2), ...size } }
  })
}

/** A drag under way. */
type Drag =
  | { kind: 'pan'; pointer: number; x: number; y: number; camera: Camera }
  /** `alone`: what one of several chosen, pressed, chooses by itself when let go without moving (a click, not a drag). */
  | { kind: 'move'; pointer: number; x: number; y: number; owners: FreeBlock[]; lead: Box; going: boolean; alone?: Id[]; along?: ReadonlySet<Id> }
  | { kind: 'size'; pointer: number; x: number; y: number; block: FreeBlock; corner: Corner }
  | { kind: 'box'; pointer: number; x: number; y: number; start: Point; going: boolean; shift: boolean; before: Id[] }
  | { kind: 'draw'; pointer: number; x: number; y: number; start: Point; going: boolean }
  | { kind: 'area'; pointer: number; x: number; y: number; start: Point; going: boolean }
  | { kind: 'join'; pointer: number; x: number; y: number; joining: Joining; start: Point; going: boolean; target?: Id | undefined; port?: Point | undefined }

/** What a drag shows before it is let go. */
type Live =
  | { kind: 'move'; dx: number; dy: number; ids: ReadonlySet<Id> }
  | { kind: 'size'; id: Id; box: Box }
  | { kind: 'box'; box: Box }
  | { kind: 'draw'; box: Box }
  | { kind: 'area'; box: Box }
  | { kind: 'line'; from: Point; to: Point; target?: Id | undefined; port?: Point | undefined; moving?: string | undefined }
  | undefined

export function BoardView({ doc: given, zoom, onZoom, assets = NO_ASSETS, store, active = true }: BoardViewProps) {
  const doc = useSyncExternalStore(store?.subscribe ?? NO_STORE, () => (store ? store.doc : given))
  const pictures = useSyncExternalStore(store?.assets.subscribe ?? NO_STORE, () => store?.assets.snapshot() ?? assets)
  const selection = useSyncExternalStore(store?.subscribeSelection ?? NO_STORE, () => store?.selection ?? NONE)
  const tool = useSyncExternalStore(store?.subscribeTool ?? NO_STORE, () => store?.tool ?? 'select')
  const link = useSyncExternalStore(chosenLink.subscribe, chosenLink.snapshot)
  const typing = useSyncExternalStore(typingStep.subscribe, typingStep.snapshot)
  const pointsOn = useSyncExternalStore(boardPoints.subscribe, boardPoints.snapshot)
  const pageId = doc.pages[0]!
  const page = doc.page[pageId]
  const canvas = doc.canvas === true
  const hand = handOf(doc)
  const free = page?.free ?? []
  const desk = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => (store && desk.current ? keepDesk(store, desk.current) : undefined), [store])
  const arrow = `nw-arrow-${useId().replace(/:/gu, '')}`

  // ----- the camera -----------------------------------------------------------------
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [camera, setCameraState] = useState<Camera | undefined>(undefined)
  const cameraRef = useRef<Camera | undefined>(undefined)
  const sizeRef = useRef(size)
  sizeRef.current = size
  const docRef = useRef(doc)
  docRef.current = doc
  const storeRef = useRef(store)
  storeRef.current = store
  /** The card gone into: a PDF or a video in it takes the presses. */
  const [inside, setInside] = useState<Id>()
  /** Where a note of the library is being chosen for. */
  const [picking, setPicking] = useState<Spot>()
  const saving = useRef(0)

  // What points to what (the ink on each step, the steps that link to it), made when the board has a moment after it
  // opens, so the first step moved or taken away does not wait for it; each change hands it on from then.
  useEffect(() => {
    if (!store) return
    const prepare = (): void => preparePointers(store.doc.block)
    if (typeof requestIdleCallback === 'function') {
      const handle = requestIdleCallback(prepare)
      return () => cancelIdleCallback(handle)
    }
    const handle = window.setTimeout(prepare, 200)
    return () => window.clearTimeout(handle)
  }, [store])
  const setCamera = useCallback(
    (next: Camera): void => {
      cameraRef.current = next
      setCameraState(next)
      window.clearTimeout(saving.current)
      saving.current = window.setTimeout(() => saveView(docRef.current.id, next), 300)
    },
    [],
  )
  /** A zoom the board itself made: told to the workspace, which shows it, and never applied twice. */
  const zoomTo = useCallback(
    (next: Camera): void => {
      setCamera(next)
      if (onZoom) onZoom(next.zoom)
    },
    [setCamera, onZoom],
  )

  useLayoutEffect(() => {
    const el = desk.current!
    const measure = (): void => setSize((now) => (now.w === el.clientWidth && now.h === el.clientHeight ? now : { w: el.clientWidth, h: el.clientHeight }))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Where the board opens: where it was left on this device; the first time, all of it in view.
  useLayoutEffect(() => {
    if (cameraRef.current || size.w === 0 || size.h === 0) return
    const box = contentBox(doc, free)
    const start = savedView(doc.id) ?? (box ? fitting(box, size.w, size.h) : centredOn({ x: 0, y: 0 }, size.w, size.h, 1))
    zoomTo(start)
    // Once, when the view first has a size.
  }, [size])

  // A zoom from elsewhere (the Zoom menu, a command, the keys): about the middle of the view.
  useLayoutEffect(() => {
    const now = cameraRef.current
    if (!now || Math.abs(now.zoom - zoom) < 1e-9) return
    const next = clampBoardZoom(zoom)
    setCamera(zoomAt(now, next, sizeRef.current.w / 2, sizeRef.current.h / 2))
    if (next !== zoom && onZoom) onZoom(next)
  }, [zoom, onZoom, setCamera])

  // For what acts on the view from outside it: the whole board, the middle, a block brought into view.
  useEffect(() => {
    const content = (): Box | undefined => {
      const now = store ? store.doc : docRef.current
      return contentBox(now, now.page[pageId]?.free ?? [])
    }
    const whole = (): boolean => {
      const [now, box] = [cameraRef.current, content()]
      if (!now) return false
      if (!box) return true
      const view = seen(now, sizeRef.current.w, sizeRef.current.h)
      return box.x >= view.x && box.y >= view.y && box.x + box.w <= view.x + view.w && box.y + box.h <= view.y + view.h
    }
    onScreen({
      whole,
      keepWhole: () => {
        const [now, box] = [cameraRef.current, content()]
        if (now && box && !whole()) zoomTo(fitting(box, sizeRef.current.w, sizeRef.current.h, undefined, now.zoom))
      },
      fit: () => {
        const box = contentBox(docRef.current, docRef.current.page[pageId]?.free ?? [])
        const { w, h } = sizeRef.current
        const next = box ? fitting(box, w, h) : centredOn({ x: 0, y: 0 }, w, h, 1)
        zoomTo(next)
        return next.zoom
      },
      middle: () => {
        const now = cameraRef.current
        const { w, h } = sizeRef.current
        return now ? toBoard(now, w / 2, h / 2) : { x: 0, y: 0 }
      },
      view: () => {
        const now = cameraRef.current
        if (!now) return undefined
        const { w, h } = sizeRef.current
        const [a, b] = [toBoard(now, 0, 0), toBoard(now, w, h)]
        return { x: Math.round(a.x), y: Math.round(a.y), w: Math.round(b.x - a.x), h: Math.round(b.y - a.y) }
      },
      show: (id, read) => {
        const block = ownerOf(docRef.current, id)
        const now = cameraRef.current
        if (!block || !now) return
        const box = boxOf(block)
        // Words drawn as bars, far out, are drawn as words again from here.
        const zoom = read && now.zoom * STEP_LETTER * PX_PER_MM < 2 * FAR_PX ? (2 * FAR_PX) / (STEP_LETTER * PX_PER_MM) : now.zoom
        setCamera(centredOn({ x: box.x + box.w / 2, y: box.y + box.h / 2 }, sizeRef.current.w, sizeRef.current.h, zoom))
      },
    })
    return () => onScreen(undefined)
  }, [store, pageId, setCamera, zoomTo])

  // Told once the board is drawn where it went.
  useEffect(() => boardMoves.set(boardMoves.value + 1), [camera])

  // A step's words typed in place belong to this board alone: none is typed once it is gone.
  useEffect(() => () => typingStep.set(undefined), [])

  // ----- moving and zooming by the wheel ---------------------------------------------
  useEffect(() => {
    const el = desk.current!
    const onWheel = (event: WheelEvent): void => {
      const now = cameraRef.current
      if (!now) return
      event.preventDefault()
      const scale = event.deltaMode === 1 ? WHEEL_LINE : event.deltaMode === 2 ? el.clientHeight : 1
      if (event.ctrlKey || event.metaKey) {
        const rect = el.getBoundingClientRect()
        zoomTo(zoomAt(now, clampBoardZoom(now.zoom * Math.exp(-event.deltaY * scale * 0.0015)), event.clientX - rect.left, event.clientY - rect.top))
        return
      }
      // Over a chosen card that shows a note taller than itself, the wheel scrolls the note.
      const over = event.target instanceof Element ? event.target.closest<HTMLElement>('.nw-embed') : null
      const body = over?.dataset.id !== undefined && storeRef.current?.selection.blocks.includes(over.dataset.id) ? over.querySelector<HTMLElement>('[data-scrolls]') : null
      if (body && body.scrollHeight > body.clientHeight + 1 && !event.shiftKey) {
        body.scrollTop += (event.deltaY * scale) / now.zoom
        return
      }
      const [dx, dy] = event.shiftKey && event.deltaX === 0 ? [event.deltaY, 0] : [event.deltaX, event.deltaY]
      setCamera(panBy(now, -dx * scale, -dy * scale))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setCamera, zoomTo])

  // ----- a text box's height, written as it is drawn ----------------------------------
  // As on a page (overflow.ts), joined to the change that made it: a board has no page to push words onto.
  useEffect(() => {
    if (!store) return
    const frames = new Set<Id>()
    let request = 0
    let lastRecorded = true
    const stop = store.subscribe((change) => {
      lastRecorded = change.recorded
      if (!change.recorded) {
        frames.clear()
        return
      }
      for (const id of change.changed) {
        const block = change.doc.block.get(id)
        if (block?.type === 'frame') frames.add(id)
        else if (block && 'parent' in block) frames.add(block.parent)
      }
      if (frames.size === 0 || request !== 0) return
      request = requestAnimationFrame(() => {
        request = 0
        const ids = [...frames]
        frames.clear()
        const now = cameraRef.current
        if (!lastRecorded || !now) return
        const k = pxPerUnit(now.zoom)
        const far = canvas && farNow.current
        if (far) flushSync(() => setMeasured(new Set(ids)))
        const ops = ids.flatMap((id) => {
          const block = store.doc.block.get(id)
          const drawn = desk.current?.querySelector(`.nw-frame[data-id="${CSS.escape(id)}"]`)
          const op = block?.type === 'frame' && drawn ? heightOp(block, drawn.getBoundingClientRect().height / k) : undefined
          return op ? [op] : []
        })
        if (far) setMeasured(NO_CARDS)
        if (ops.length === 0) return
        try {
          store.apply(ops, { origin: 'layout', join: true })
        } catch (error) {
          console.warn('shellnote: a text box’s height could not be written', error)
        }
      })
    })
    return () => {
      stop()
      cancelAnimationFrame(request)
    }
  }, [store])

  // ----- what is drawn --------------------------------------------------------------
  // The board's links and blocks, kept from one version of the note to the next, and found near the view through the
  // board's squares (near.ts): what is drawn is what lies in the area round the view, which moves in jumps, so moving
  // the board within it only slides what is drawn.
  const drawingRef = useRef<Drawing | null>(null)
  drawingRef.current ??= new Drawing(canvas)
  const drawing = drawingRef.current
  const links = useMemo(() => drawing.update(doc, pageId), [drawing, doc, pageId])
  const areaNow = useRef<Box | undefined>(undefined)
  const area = nextArea(areaNow.current, camera ? seen(camera, size.w, size.h) : { x: 0, y: 0, w: 0, h: 0 })
  areaNow.current = area
  const areaKey = `${area.x} ${area.y} ${area.w} ${area.h}`
  const near = useMemo(() => {
    const [x, y, w, h] = areaKey.split(' ').map(Number) as [number, number, number, number]
    return { x, y, w, h }
  }, [areaKey])
  const shown = useMemo(() => ({ links, blocks: drawing.blocksIn(near), lines: drawing.linksIn(near) }), [drawing, links, near])
  // Far out, words too small to read are drawn as thin grey bars: a step's (3.5 mm letters, theme.css) and a link's.
  const zoomNow = camera?.zoom ?? 1
  const stepsFar = zoomNow * STEP_LETTER * PX_PER_MM < FAR_PX
  const linksFar = zoomNow * (LABEL_SIZE / 100) * PX_PER_MM < FAR_PX
  const farNow = useRef(stepsFar)
  farNow.current = stepsFar
  // A canvas draws its cards plainly (CardView.tsx), and the one typed in, or last typed in, by its editor.
  const [typedCard, setTypedCard] = useState<Id>()
  useEffect(() => {
    if (!store || !canvas) return
    const take = (id: Id | undefined): void => {
      if (id !== undefined && store.doc.block.has(id)) setTypedCard(id)
    }
    take(activeEditor.frame())
    const stopAsked = cardAsked.subscribe(() => take(cardAsked.value))
    const stopTyped = activeEditor.subscribe(() => take(activeEditor.frame()))
    return () => {
      stopAsked()
      stopTyped()
    }
  }, [store, canvas])
  /** Cards drawn in full for a moment though far out: what they say has changed, and their height is measured. */
  const [measured, setMeasured] = useState<ReadonlySet<Id>>(NO_CARDS)
  const [live, setLive] = useState<Live>(undefined)
  const [draft, setDraft] = useState<(DraftSpot & { key: number }) | undefined>(undefined)
  const drafts = useRef(0)
  const owners = useMemo(() => {
    const seenIds = new Set<Id>()
    const list: FreeBlock[] = []
    for (const id of store?.selectionKind === 'objects' ? selection.blocks : []) {
      const owner = ownerOf(doc, id)
      if (owner && !seenIds.has(owner.id)) {
        seenIds.add(owner.id)
        list.push(owner)
      }
    }
    return list
  }, [doc, selection, store])
  const chosenKey = link && linksOf(doc.block.get(link.from)).some((one) => one.node === link.to) ? linkKey(link.from, link.to) : undefined

  // A chosen link that is gone is let go.
  useEffect(() => {
    if (link && chosenKey === undefined) chosenLink.set(undefined)
  }, [link, chosenKey])

  // Words done, the keys are the board's again: Tab, Delete and the arrows reach what is chosen.
  const wasTyping = useRef(typing)
  useEffect(() => {
    const was = wasTyping.current
    wasTyping.current = typing
    if (was !== undefined && typing === undefined && (document.activeElement === null || document.activeElement === document.body)) desk.current?.focus({ preventScroll: true })
  }, [typing])

  /** A block's box as drawn now: where a drag is taking it. */
  const liveBox = (block: FreeBlock): Box => boxNow(block, live)

  // The links of the steps in hand, looked for once when a drag begins; as it goes, only they are run again.
  const inHand = live?.kind === 'move' ? [...live.ids].join(' ') : live?.kind === 'size' ? live.id : ''
  const handLinks = useMemo(() => {
    if (inHand === '') return []
    const ids = new Set(inHand.split(' '))
    return links.filter((one) => ids.has(one.from) || ids.has(one.to))
  }, [links, inHand])
  const drawnLinks = useMemo(() => {
    if (live?.kind !== 'move' && live?.kind !== 'size') return shown.lines
    const boxes = new Map<Id, Box>()
    if (live.kind === 'size') boxes.set(live.id, live.box)
    else
      for (const id of live.ids) {
        const block = doc.block.get(id)
        if (isLinked(block, canvas)) boxes.set(id, { x: block.x + live.dx, y: block.y + live.dy, w: block.w, h: block.h })
      }
    if (boxes.size === 0) return shown.lines
    const moved = new Map(linksLive(hand, handLinks, doc, boxes).map((one) => [linkKey(one.from, one.to), one]))
    const there = new Set<string>()
    const out = shown.lines.map((one) => {
      const key = linkKey(one.from, one.to)
      there.add(key)
      return moved.get(key) ?? one
    })
    for (const [key, one] of moved) if (!there.has(key)) out.push(one)
    return out
  }, [shown, handLinks, live, doc, hand, canvas])

  // The blocks near the view, drawn once each time the note, the area drawn or a drag changes: never as the view only
  // moves. A step's ink is drawn with it, where it is going.
  const blocksDrawn = useMemo(() => {
    const inkOn = new Map<Id, InkBlock[]>()
    for (const id of shown.blocks) {
      const block = doc.block.get(id)
      if (block?.type === 'ink' && block.on !== undefined && doc.block.get(block.on)) inkOn.set(block.on, [...(inkOn.get(block.on) ?? []), block])
    }
    const drawInk = (block: InkBlock) => {
      const box = boxNow(block, live)
      if (!overlaps(box, near)) return null
      const area = { x: box.x - INK_ROOM, y: box.y - INK_ROOM, w: box.w + 2 * INK_ROOM, h: box.h + 2 * INK_ROOM }
      // The strokes are drawn at the block's own place; a move shifts the drawing.
      const shift = { x: box.x - block.x, y: box.y - block.y }
      return (
        <div key={block.id} className="nw-free nw-board-ink" data-id={block.id} style={{ left: mm(box.x), top: mm(box.y), width: mm(box.w), height: mm(box.h) }}>
          <InkView block={block} page={{ x: area.x - shift.x, y: area.y - shift.y, w: area.w, h: area.h }} />
        </div>
      )
    }
    // One list, each thing by its id: in a list of its own beside its ink, a step would be known only by its place, and
    // one taken out before it would have it, and every one after it, made again.
    return shown.blocks.flatMap((id): ReactNode[] => {
      const block = doc.block.get(id)
      // An area is drawn behind the links, with the others (areasDrawn).
      if (!block || !('page' in block) || block.type === 'area') return []
      if (block.type === 'ink') return block.on !== undefined && doc.block.get(block.on) ? [] : [drawInk(block)]
      const box = boxNow(block, live)
      if (block.type === 'node') {
        if (!overlaps(box, near)) return []
        const held = (live?.kind === 'move' && live.ids.has(block.id)) || (live?.kind === 'size' && live.id === block.id)
        return [<StepView key={block.id} node={block} box={held ? box : undefined} typing={typing === block.id} far={stepsFar} />, ...(inkOn.get(block.id) ?? []).map(drawInk)]
      }
      // A text box being typed in is drawn wherever it is, so its words are never taken away under the caret.
      if (!overlaps(box, near) && !(block.type === 'frame' && frameEditors.get(block.id)?.isFocused)) return []
      if (block.type === 'frame') {
        const sizing = live?.kind === 'size' && live.id === block.id
        const moved = sizing || box.x !== block.x || box.y !== block.y ? { ...block, x: box.x, y: box.y, w: box.w, ...(canvas && sizing ? { h: box.h, least: box.h } : {}) } : block
        const edited = store && (!canvas || block.id === typedCard || store.focusRequest?.frame === block.id)
        const text = edited ? <FrameEditor key={block.id} frame={moved} store={store} /> : canvas ? <CardView key={block.id} frame={moved} doc={doc} assets={pictures} far={stepsFar && !measured.has(block.id)} still={store !== undefined} /> : <FrameView key={block.id} frame={moved} doc={doc} assets={pictures} />
        return [text, ...(canvas ? (inkOn.get(block.id) ?? []).map(drawInk) : [])]
      }
      if (block.type === 'embed') return [<EmbedView key={block.id} block={block} doc={doc} assets={pictures} box={box} far={stepsFar} inside={inside === block.id} />, ...(inkOn.get(block.id) ?? []).map(drawInk)]
      const look = canvas ? cardLook('color' in block ? block.color : undefined) : undefined
      const placed = (
        <div key={block.id} className="nw-free" data-free={block.type} data-id={block.id} {...look?.marks} style={{ ...look?.style, left: mm(box.x), top: mm(box.y), width: mm(box.w), height: mm(box.h) }}>
          <PlacedView block={block} doc={doc} assets={pictures} />
        </div>
      )
      return [placed, ...(canvas ? (inkOn.get(block.id) ?? []).map(drawInk) : [])]
    })
  }, [shown, doc, live, near, typing, stepsFar, store, pictures, canvas, inside, typedCard, measured])

  // The areas that print as pages, behind everything, the links too: only their names and edges take a press.
  const [naming, setNaming] = useState<Id>()
  const areasDrawn = useMemo(
    () =>
      shown.blocks.map((id) => {
        const block = doc.block.get(id)
        if (block?.type !== 'area') return null
        const box = boxNow(block, live)
        if (!overlaps(box, near) && naming !== id) return null
        const done = (): void => {
          setNaming(undefined)
          desk.current?.focus({ preventScroll: true })
        }
        return <AreaView key={id} area={block as AreaBlock} box={box} group={canvas} naming={store && naming === id ? { store, done } : undefined} />
      }),
    [shown, doc, live, near, naming, store, canvas],
  )

  // ----- presses ---------------------------------------------------------------------
  const drag = useRef<Drag | undefined>(undefined)
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; middle: { x: number; y: number }; camera: Camera } | undefined>(undefined)
  const space = useRef(false)
  const [panning, setPanning] = useState(false)
  // The step the pointer is over: its points show. Set only when it changes, so moving the pointer draws nothing.
  const [hovered, setHovered] = useState<Id | undefined>(undefined)
  const hoveredNow = useRef<Id | undefined>(undefined)
  const hover = (id: Id | undefined): void => {
    if (hoveredNow.current === id) return
    hoveredNow.current = id
    setHovered(id)
  }

  // The pen writes on the board through the camera (ink/PenLayer.tsx): its sheet is the board's page where the view
  // shows it now; fingers that do not draw move and zoom the camera, as they do on the bare board; Space held moves it.
  const penPinch = useRef<{ distance: number; middle: { x: number; y: number }; camera: Camera } | undefined>(undefined)
  const zoomToNow = useRef(zoomTo)
  zoomToNow.current = zoomTo
  const penBoard = useMemo<PenBoard>(() => {
    const inView = (at: { x: number; y: number }): { x: number; y: number } => {
      const rect = desk.current!.getBoundingClientRect()
      return { x: at.x - rect.left, y: at.y - rect.top }
    }
    return {
      sheet: () => {
        const now = cameraRef.current
        if (!now || !desk.current) return undefined
        const rect = desk.current.getBoundingClientRect()
        const k = pxPerUnit(now.zoom)
        return { id: docRef.current.pages[0]!, scale: 1 / k, left: rect.left - now.x * k, top: rect.top - now.y * k }
      },
      moving: () => space.current,
      pan: (dx, dy) => {
        const now = cameraRef.current
        if (now) setCamera(panBy(now, dx, dy))
      },
      pinchStart: (a, b) => {
        const now = cameraRef.current
        if (!now) return
        const [va, vb] = [inView(a), inView(b)]
        penPinch.current = { distance: Math.max(1, Math.hypot(va.x - vb.x, va.y - vb.y)), middle: { x: (va.x + vb.x) / 2, y: (va.y + vb.y) / 2 }, camera: now }
      },
      pinch: (a, b) => {
        const p = penPinch.current
        if (!p) return
        const [va, vb] = [inView(a), inView(b)]
        const middle = { x: (va.x + vb.x) / 2, y: (va.y + vb.y) / 2 }
        const next = clampBoardZoom(p.camera.zoom * (Math.hypot(va.x - vb.x, va.y - vb.y) / p.distance))
        zoomToNow.current(panBy(zoomAt(p.camera, next, p.middle.x, p.middle.y), middle.x - p.middle.x, middle.y - p.middle.y))
      },
    }
  }, [setCamera])

  // An ink tool taken up lets go of a chosen link: the pen's row shows in place of its buttons.
  useEffect(() => {
    if (isInkTool(tool)) chosenLink.set(undefined)
  }, [tool])

  /** A point of the screen as a point of the view, and of the board. */
  const where = (event: { clientX: number; clientY: number }): { view: { x: number; y: number }; board: { x: number; y: number } } => {
    const rect = desk.current!.getBoundingClientRect()
    const view = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    return { view, board: cameraRef.current ? toBoard(cameraRef.current, view.x, view.y) : view }
  }

  const run = (ops: Op[], key?: string): boolean => {
    if (!store || ops.length === 0) return false
    try {
      store.apply(ops, { origin: 'board', ...(key === undefined ? {} : { key }) })
      return true
    } catch (error) {
      console.warn('shellnote: the board could not be changed', error)
      return false
    }
  }

  /** An id no block of the note has. */
  const fresh = (): Id => newId((candidate) => idTaken(store!.doc, candidate))

  /** Ids no block of the note has, no two the same. */
  const freshOnes = (): (() => Id) => {
    const made = new Set<Id>()
    return () => {
      const id = newId((candidate) => made.has(candidate) || idTaken(store!.doc, candidate))
      made.add(id)
      return id
    }
  }

  /** The box a card takes when it is let go at a size: as tall as its words need, the edge that was not dragged kept. */
  const asTallAsWords = (id: Id, box: Box, corner: Corner): Box => {
    const drawn = desk.current?.querySelector(`.nw-frame[data-id="${CSS.escape(id)}"]`)?.getBoundingClientRect().height
    const h = Math.max(box.h, Math.round((drawn ?? 0) / pxPerUnit(cameraRef.current!.zoom)))
    // A height a pixel's part over the one asked for is the one asked for.
    return h - box.h < 20 ? box : { ...box, h, y: corner === 'nw' || corner === 'ne' ? box.y + box.h - h : box.y }
  }

  /** A step just made by hand: chosen, the caret in its words. */
  const typeNew = (id: Id): void => {
    store?.select({ blocks: [id] }, 'objects')
    typingStep.set(id)
  }

  /** A card just made: the caret goes in it as soon as it is drawn. */
  const typeCard = (id: Id, ops: readonly Op[]): void => {
    if (!store) return
    chosenLink.set(undefined)
    store.focusRequest = { frame: id }
    if (!run([...ops])) store.focusRequest = undefined
  }

  /** A card where it is asked for, its middle at a point, on the dots unless `free`; or in the nearest room to it. */
  const makeCard = (at: Point, how: 'there' | 'free' | 'near'): void => {
    if (!store) return
    const box = how === 'near' ? roomNear(store.doc, pageId, CARD, at) : { x: at.x - CARD.w / 2, y: at.y - CARD.h / 2, ...CARD }
    const id = fresh()
    typeCard(id, newCardOps(pageId, how === 'free' ? box : onDots(box), id, newId((one) => one === id || idTaken(store.doc, one))))
  }

  const letGo = (): void => {
    store?.select({ blocks: [] }, 'objects')
    chosenLink.set(undefined)
  }

  /** The caret in a text box: where it was pressed, or else at the end of its words. */
  const typeIn = (frameId: Id, at?: { clientX: number; clientY: number }): void => {
    const editor = store && editorOf(store, frameId)
    if (!editor) return
    // Focused, the box takes presses (the board's styles), so the point pressed can be found in its words.
    editor.view.focus()
    const pos = at ? editor.view.posAtCoords({ left: at.clientX, top: at.clientY }) : null
    if (pos) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(pos.pos))))
    else focusAt(editor)
  }

  /** A card that shows something, opened: a note in its place on the screen, a PDF or a video where it is. */
  const openCard = (card: FreeBlock): void => {
    if (card.type !== 'embed') return
    if (card.note !== undefined && card.note !== doc.id) commands.press('note.open', { note: card.note })
    else if (opensInside(doc, card)) setInside(card.id)
  }

  // What is dropped on the board or pasted on it: pictures, on a canvas any file, a note from the library's list or a
  // tab, and words. A text being typed in, a field and the AI box take their own first.
  const whereNow = useRef(where)
  whereNow.current = where
  useEffect(() => {
    const el = desk.current
    if (!store || !el) return
    const has = (event: DragEvent, type: string): boolean => event.dataTransfer?.types.includes(type) === true
    /** A note over the right quarter is not the canvas's: let go there, it opens beside (the app's Sides.tsx). */
    const takesNote = (event: DragEvent): boolean => {
      const box = el.getBoundingClientRect()
      return canvas && has(event, NOTE_DRAG) && event.clientX < box.right - box.width / 4
    }
    const guard = (event: DragEvent): void => {
      // A file dropped where nothing takes it must not make the browser leave the note to show it.
      if (has(event, 'Files')) event.preventDefault()
    }
    const onDragOver = (event: DragEvent): void => {
      if (event.defaultPrevented || !(has(event, 'Files') || takesNote(event))) return
      event.preventDefault()
      event.dataTransfer!.dropEffect = has(event, 'Files') ? 'copy' : 'link'
    }
    const onDrop = (event: DragEvent): void => {
      if (event.defaultPrevented || !cameraRef.current) return
      const spot: Spot = { point: whereNow.current(event).board, free: event.altKey || !canvas || !canvasDots.value }
      if (has(event, 'Files')) {
        event.preventDefault()
        const files = Array.from(event.dataTransfer!.files)
        if (files.length > 0) void putFiles(store, pageId, files, spot)
      } else if (takesNote(event)) {
        event.preventDefault()
        const id = event.dataTransfer!.getData(NOTE_DRAG)
        void commands.places.notes?.list().then((notes) => {
          const note = notes.find((one) => one.id === id)
          if (note && store.doc.page[pageId]) putNote(store, pageId, note, spot)
        })
      }
    }
    const onPaste = (event: ClipboardEvent): void => {
      const target = event.target instanceof Element ? event.target : null
      if (event.defaultPrevented || !cameraRef.current || target?.closest('.ProseMirror, input, textarea, select, [contenteditable="true"]')) return
      const spot: Spot = { point: toBoard(cameraRef.current, sizeRef.current.w / 2, sizeRef.current.h / 2), near: true, free: !canvas || !canvasDots.value }
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) => takesFile(store.doc, file))
      const words = canvas && files.length === 0 ? (event.clipboardData?.getData('text/plain') ?? '') : ''
      if (files.length === 0 && words.trim() === '') return
      event.preventDefault()
      if (files.length > 0) void putFiles(store, pageId, files, spot)
      else putWords(store, pageId, words, spot)
    }
    el.addEventListener('dragover', onDragOver)
    el.addEventListener('drop', onDrop)
    window.addEventListener('dragover', guard)
    window.addEventListener('drop', guard)
    if (active) window.addEventListener('paste', onPaste)
    return () => {
      el.removeEventListener('dragover', onDragOver)
      el.removeEventListener('drop', onDrop)
      window.removeEventListener('dragover', guard)
      window.removeEventListener('drop', guard)
      window.removeEventListener('paste', onPaste)
    }
  }, [store, active, canvas, pageId])

  const startPinch = (): void => {
    const [a, b] = [...touches.current.values()]
    if (!a || !b || !cameraRef.current) return
    // Two fingers: whatever one finger began is given up.
    drag.current = undefined
    setLive(undefined)
    pinch.current = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, camera: cameraRef.current }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!cameraRef.current || !landed(event)) return
    const target = event.target as Element
    // The board's own controls, a link inside a step's words, and words being typed keep their presses.
    if (target.closest('button, input, select, textarea, a[href], .ProseMirror')) return
    // A card gone into is left by a press anywhere but on what it shows.
    if (inside !== undefined) {
      if (target.closest('.nw-embed[data-inside] .nw-embed-frame')) return
      setInside(undefined)
    }
    const { view, board } = where(event)
    if (event.pointerType === 'touch') {
      touches.current.set(event.pointerId, view)
      if (touches.current.size === 2) {
        startPinch()
        return
      }
    }
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    desk.current!.focus({ preventScroll: true })
    const begin = (next: Drag): void => {
      drag.current = next
      desk.current!.setPointerCapture(event.pointerId)
      event.preventDefault()
    }
    const pan = (): void => begin({ kind: 'pan', pointer: event.pointerId, x: event.clientX, y: event.clientY, camera: cameraRef.current! })
    if (event.button === 1 || space.current || tool === 'hand') return pan()
    // An ink tool's presses are the pen's layer's, which takes them on their way down.
    if (event.button !== 0 || !store || isInkTool(tool)) return

    // A point where links join: from a step's, a drag draws a link; from a chosen link's end, it moves that end.
    const point = target.closest<HTMLElement>('[data-point]')
    if (point) {
      const at = { x: Number(point.dataset.x), y: Number(point.dataset.y) }
      const chosen = chosenLink.value
      if (point.dataset.end && chosen) {
        const end = point.dataset.end as 'from' | 'to'
        const drawn = drawnLinks.find((one) => one.from === chosen.from && one.to === chosen.to)
        // The line runs from the end that stays.
        const fixed = drawn ? (end === 'to' ? drawn.route.points[0]! : drawn.route.points.at(-1)!) : at
        return begin({ kind: 'join', pointer: event.pointerId, x: event.clientX, y: event.clientY, joining: { kind: 'end', link: chosen, end }, start: fixed, going: false })
      }
      if (point.dataset.step) return begin({ kind: 'join', pointer: event.pointerId, x: event.clientX, y: event.clientY, joining: { kind: 'link', from: point.dataset.step, side: point.dataset.point as Side }, start: at, going: false })
    }

    // A corner of the one chosen block: it is sized.
    const corner = target.closest<HTMLElement>('[data-corner]')?.dataset.corner as Corner | undefined
    if (corner && owners.length === 1) return begin({ kind: 'size', pointer: event.pointerId, x: event.clientX, y: event.clientY, block: owners[0]!, corner })

    // A link: chosen alone.
    const linkEl = target.closest<SVGGElement>('.nw-link')
    if (linkEl?.dataset.from && linkEl.dataset.to) {
      store.select({ blocks: [] }, 'objects')
      chosenLink.set({ from: linkEl.dataset.from, to: linkEl.dataset.to })
      return
    }

    const id = target.closest<HTMLElement>('[data-id]')?.dataset.id
    const block = id === undefined ? undefined : ownerOf(doc, id)
    const step = hand.joins(doc, block)

    // The Area tool: a drag anywhere draws an area that prints as one page, behind what lies there; on a canvas, a group.
    if (tool === 'area') {
      if (event.pointerType === 'touch') return pan()
      chosenLink.set(undefined)
      return begin({ kind: 'area', pointer: event.pointerId, x: event.clientX, y: event.clientY, start: board, going: false })
    }

    // The Step tool: from a step, a link; on the bare board (or ink on it), a step.
    if (tool === 'step' && !canvas) {
      if (step) return begin({ kind: 'join', pointer: event.pointerId, x: event.clientX, y: event.clientY, joining: { kind: 'link', from: step.id }, start: board, going: false })
      if (block && block.type !== 'ink') return
      if (event.pointerType === 'touch') return pan()
      chosenLink.set(undefined)
      return begin({ kind: 'draw', pointer: event.pointerId, x: event.clientX, y: event.clientY, start: board, going: false })
    }

    // The Text tool: a click types in a step or a text box, or puts a text box on the bare board.
    if (tool === 'free') {
      event.preventDefault()
      chosenLink.set(undefined)
      if (step?.type === 'node') return typeNew(step.id)
      const text = canvas ? step : block
      if (text?.type === 'frame') return typeIn(text.id, event)
      if (block && block.type !== 'ink') return
      if (event.pointerType === 'touch') return pan()
      letGo()
      if (canvas) return makeCard(board, event.altKey ? 'free' : 'there')
      setDraft({ key: ++drafts.current, page: pageId, x: Math.round(board.x), y: Math.round(board.y - HALF_LINE), w: TEXT_BOX })
      return
    }

    // A block: chosen, and what is chosen moves with the drag. One of several chosen keeps them all chosen while it is
    // pressed, so that a drag moves them all; let go without moving, it is chosen alone.
    if (block) {
      chosenLink.set(undefined)
      const ids = chosenIds(doc, block)
      const already = owners.some((owner) => owner.id === block.id)
      if (event.shiftKey) {
        for (const one of ids) toggleChosen(store, one)
        return
      }
      if (!already) store.select({ blocks: ids }, 'objects')
      // A finger on a block not chosen yet chooses it, and a drag then moves the board: only what is chosen moves.
      if (event.pointerType === 'touch' && !already) return pan()
      const moving = already ? owners : [block]
      return begin({ kind: 'move', pointer: event.pointerId, x: event.clientX, y: event.clientY, owners: moving, lead: boxOf(block), going: false, ...(already && owners.length > 1 ? { alone: ids } : {}) })
    }

    // The bare board: a finger moves it; the mouse and the pen draw a box that chooses what lies wholly inside.
    if (event.pointerType === 'touch') return pan()
    chosenLink.set(undefined)
    const before = event.shiftKey && store.selectionKind === 'objects' ? store.selection.blocks : []
    if (!event.shiftKey) store.select({ blocks: [] }, 'objects')
    begin({ kind: 'box', pointer: event.pointerId, x: event.clientX, y: event.clientY, start: board, going: false, shift: event.shiftKey, before })
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    // The step under a mouse or a pen, or the step whose point it is on: nothing is shown for it but its points.
    if (event.pointerType !== 'touch' && !drag.current) {
      const target = event.target as Element
      const pointOf = target.closest<HTMLElement>('[data-point][data-step]')?.dataset.step
      const underId = pointOf === undefined ? target.closest<HTMLElement>('[data-id]')?.dataset.id : undefined
      hover(pointOf ?? (underId === undefined ? undefined : hand.joins(doc, ownerOf(doc, underId))?.id))
    }
    if (event.pointerType === 'touch' && touches.current.has(event.pointerId)) {
      touches.current.set(event.pointerId, where(event).view)
      const p = pinch.current
      if (p && touches.current.size >= 2) {
        const [a, b] = [...touches.current.values()] as [{ x: number; y: number }, { x: number; y: number }]
        const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        const zoomNow = clampBoardZoom(p.camera.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / p.distance))
        zoomTo(panBy(zoomAt(p.camera, zoomNow, p.middle.x, p.middle.y), middle.x - p.middle.x, middle.y - p.middle.y))
        return
      }
    }
    const d = drag.current
    if (d?.pointer !== event.pointerId) return
    const dx = event.clientX - d.x
    const dy = event.clientY - d.y
    if (d.kind === 'pan') {
      setCamera(panBy(d.camera, dx, dy))
      return
    }
    const k = pxPerUnit(cameraRef.current!.zoom)
    if (d.kind === 'move') {
      if (!d.going && Math.hypot(dx, dy) < SLOP) return
      d.going = true
      let [mx, my] = [Math.round(dx / k), Math.round(dy / k)]
      // A step's middle, or a card's corner, goes to the nearest dot of the paper; with Alt, where it is let go.
      if (!event.altKey && (!canvas || canvasDots.value)) [mx, my] = hand.toDots(d.owners, d.lead, mx, my)
      d.along ??= hand.along(doc, d.owners)
      setLive({ kind: 'move', dx: mx, dy: my, ids: d.along })
      return
    }
    if (d.kind === 'size') {
      const block = d.block
      const from = boxOf(block)
      const least = hand.least(block)
      if (!least) {
        // A text box is sized across: its words fill its height.
        const box = sizedBox(from, d.corner, dx / k, 0, false, { w: MIN_TEXT, h: from.h })
        setLive({ kind: 'size', id: block.id, box: { ...box, y: from.y, h: from.h } })
        return
      }
      const box = sizedBox(from, d.corner, dx / k, dy / k, block.type === 'image', least)
      setLive({ kind: 'size', id: block.id, box: canvas && block.type !== 'image' && canvasDots.value && !event.altKey ? cornerOnDots(box, d.corner, least) : box })
      return
    }
    const { board } = where(event)
    if (!d.going && Math.hypot(dx, dy) < SLOP) return
    d.going = true
    if (d.kind === 'join' && store) {
      // The step it would join: under the pointer, never the one it leaves, nor (an end moved) the one at its other end.
      const { joining } = d
      const over = hand.under(drawing, store.doc, pageId, board, REACH / k, fixedOf(joining))
      // On a canvas the side it joins follows the pointer over a card.
      if (over?.id !== d.target || canvas) {
        d.target = over?.id
        d.port = over && pointsOn ? hand.lands(store.doc, joining, over, board) : undefined
      }
      setLive({ kind: 'line', from: d.start, to: board, target: d.target, port: d.port, moving: joining.kind === 'end' ? linkKey(joining.link.from, joining.link.to) : undefined })
      return
    }
    // A box: from where it began to the pointer, to choose what lies inside it, or to draw a step over.
    const { start } = d
    const box = { x: Math.min(start.x, board.x), y: Math.min(start.y, board.y), w: Math.abs(board.x - start.x), h: Math.abs(board.y - start.y) }
    setLive({ kind: d.kind === 'draw' ? 'draw' : d.kind === 'area' ? 'area' : 'box', box })
  }

  const finish = (event: ReactPointerEvent<HTMLDivElement>): void => {
    touches.current.delete(event.pointerId)
    if (touches.current.size < 2) pinch.current = undefined
    const d = drag.current
    if (d?.pointer !== event.pointerId) return
    drag.current = undefined
    const shown = live
    setLive(undefined)
    if (event.type === 'pointercancel' || !store) return
    if (d.kind === 'move' && shown?.kind === 'move') run(hand.moves(store.doc, d.owners, shown.dx, shown.dy))
    else if (d.kind === 'move') {
      // A click on one of several chosen: that one alone, so that what comes next (a key, a button, the AI) is for it.
      if (!d.going && d.alone) store.select({ blocks: d.alone }, 'objects')
    } else if (d.kind === 'size' && shown?.kind === 'size') {
      const ops: Op[] = []
      const from = boxOf(d.block)
      if (shown.box.x !== from.x || shown.box.y !== from.y || shown.box.w !== from.w || shown.box.h !== from.h) {
        // A text box keeps the height its words give it: only its place across and its width change. A card is as tall as
        // it was made, or as its words need, its other edge where it was.
        const box = canvas && d.block.type === 'frame' ? asTallAsWords(d.block.id, shown.box, d.corner) : shown.box
        const to = d.block.type === 'frame' && !canvas ? { page: d.block.page, x: box.x, y: d.block.y, w: box.w } : { page: d.block.page, ...box }
        ops.push({ op: 'move', id: d.block.id, to })
        if (canvas && d.block.type === 'frame' && d.block.least !== shown.box.h) ops.push({ op: 'update', id: d.block.id, set: { least: shown.box.h } })
      }
      run(ops)
    } else if (d.kind === 'draw') {
      // A step of the tool's shape: over the box dragged, or of the usual size where it was clicked.
      const { board } = where(event)
      const shape = store.stepShape
      const id = fresh()
      if (run([newStepOp(pageId, drawnBox(shape, d.start, d.going ? board : undefined, event.altKey), shape, id)])) typeNew(id)
    } else if (d.kind === 'area') {
      // An area over the box dragged, 20 mm a side at least; then chosen, its name ready to type. A canvas's group takes
      // its edges to the dots, as its cards do, and Select is in hand again: what comes next is to lay cards in it.
      if (!d.going || shown?.kind !== 'area') return
      const drawn = canvas && canvasDots.value && !event.altKey ? edgesOnDots(shown.box) : shown.box
      const box = { ...drawn, w: Math.max(LEAST_AREA, drawn.w), h: Math.max(LEAST_AREA, drawn.h) }
      const id = fresh()
      if (run([newAreaOp(store.doc, pageId, box, id)])) {
        if (canvas) store.setTool('select')
        store.select({ blocks: [id] }, 'objects')
        setNaming(id)
      }
    } else if (d.kind === 'join') {
      const { joining } = d
      if (!d.going) {
        // A click on a step with the Step tool chooses it.
        if (joining.kind === 'link' && tool === 'step') store.select({ blocks: [joining.from] }, 'objects')
        // On a canvas a point also shows while the pointer is only near it: a click on it is a click on what it lies
        // over, an arrow passing by, or else its own card or group.
        if (joining.kind === 'link' && canvas) {
          const passing = document.elementsFromPoint(event.clientX, event.clientY).map((el) => el.closest<SVGGElement>('.nw-link')).find((el) => el && el.dataset.from !== joining.from && el.dataset.to !== joining.from)
          const own = ownerOf(store.doc, joining.from)
          store.select({ blocks: passing || !own ? [] : chosenIds(store.doc, own) }, 'objects')
          chosenLink.set(passing ? { from: passing.dataset.from!, to: passing.dataset.to! } : undefined)
        }
        return
      }
      const { board } = where(event)
      const onto = hand.under(drawing, store.doc, pageId, board, REACH / pxPerUnit(cameraRef.current!.zoom), fixedOf(joining))
      if (joining.kind === 'end') {
        const { link: was, end } = joining
        if (onto && run(hand.join(store.doc, joining, onto, board))) chosenLink.set(end === 'to' ? { from: was.from, to: onto.id } : { from: onto.id, to: was.to })
        return
      }
      if (onto) {
        run(hand.join(store.doc, joining, onto, board))
        return
      }
      // Let go on a text box or a picture, nothing is made; on the bare board, a step of the same shape or a card, joined.
      if (drawing.onBlock(store.doc, board)) return
      const made = hand.joinNew(store.doc, pageId, joining, board, event.altKey || (canvas && !canvasDots.value), freshOnes())
      if (!made) return
      if (canvas) typeCard(made.id, made.ops)
      else if (run(made.ops)) typeNew(made.id)
    } else if (d.kind === 'box') {
      if (shown?.kind !== 'box') {
        if (!d.shift) letGo()
        return
      }
      const inside = free.flatMap((id) => {
        const block = store.doc.block.get(id)
        // An area is chosen by its name or its edge, never by a box drawn over it: it lies behind what it holds.
        if (!block || !('page' in block) || block.type === 'area') return []
        const b = boxOf(block)
        const box = shown.box
        return b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h ? chosenIds(store.doc, block) : []
      })
      store.select({ blocks: [...new Set([...d.before, ...inside])] }, 'objects')
    }
  }

  /** A double-click types: a step's words, a text box's, or a link's in the row. */
  const onDoubleClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    // With an ink tool, two quick taps are two dots of ink.
    if (!store || tool === 'hand' || space.current || isInkTool(tool) || !landed(event)) return
    // What lies under the pointer: the board held the pointer for the presses before, so the event is its own.
    const target = document.elementFromPoint(event.clientX, event.clientY) ?? (event.target as Element)
    if (target.closest('button, input, select, textarea, a[href], .ProseMirror, [data-point], [data-corner]')) return
    const linkEl = target.closest<SVGGElement>('.nw-link')
    if (linkEl?.dataset.from && linkEl.dataset.to) {
      store.select({ blocks: [] }, 'objects')
      chosenLink.set({ from: linkEl.dataset.from, to: linkEl.dataset.to })
      linkWordsAsked.set(linkWordsAsked.value + 1)
      return
    }
    const id = target.closest<HTMLElement>('[data-id]')?.dataset.id
    const block = id === undefined ? undefined : ownerOf(store.doc, id)
    const step = hand.joins(store.doc, block)
    if (step?.type === 'node') typeNew(step.id)
    else if (step?.type === 'frame') typeIn(step.id, event)
    else if (block?.type === 'frame') typeIn(block.id, event)
    else if (step?.type === 'embed') openCard(step)
    else if (block?.type === 'area') {
      store.select({ blocks: [block.id] }, 'objects')
      setNaming(block.id)
    } else if (!block && tool === 'select') {
      // The bare board: a step of the shape last used, or a card, about the spot, the caret in its words.
      const { board } = where(event)
      if (canvas) return makeCard(board, event.altKey || !canvasDots.value ? 'free' : 'there')
      const shape = store.stepShape
      const made = fresh()
      if (run([newStepOp(pageId, drawnBox(shape, board, undefined, event.altKey), shape, made)])) typeNew(made)
    }
  }

  // ----- keys ----------------------------------------------------------------------------
  useEffect(() => {
    if (!store || !active) return
    const typed = (event: KeyboardEvent): boolean => {
      const target = event.target instanceof Element ? event.target : null
      return target?.closest('input, textarea, select, [contenteditable="true"], .ProseMirror') != null
    }
    /** The one step chosen, alone. */
    const oneStep = (): NodeBlock | undefined => {
      const blocks = store.selectionKind === 'objects' ? store.selection.blocks : []
      const block = blocks.length === 1 ? store.doc.block.get(blocks[0]!) : undefined
      return block?.type === 'node' ? block : undefined
    }
    /** The one text box chosen: its paragraphs, or itself when it has none. */
    const oneBox = (): Id | undefined => {
      const blocks = store.selectionKind === 'objects' ? store.selection.blocks : []
      const frames = new Set(blocks.map((id) => ownerOf(store.doc, id)).map((owner) => (owner?.type === 'frame' ? owner.id : undefined)))
      return frames.size === 1 && !frames.has(undefined) ? [...frames][0] : undefined
    }
    /**
     * Escape in a text box of the board: typing stops, and the box is chosen. Taken before the words' own keys, which
     * would choose the line the caret is in; an open menu takes it first.
     */
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('.sh-menu, .nw-popover')) return
      const target = event.target instanceof Element ? event.target : null
      if (!target || !desk.current?.contains(target) || !target.closest('.nw-frame .ProseMirror')) return
      event.preventDefault()
      event.stopPropagation()
      const frameId = target.closest<HTMLElement>('.nw-frame')?.dataset.id
      const frame = frameId === undefined ? undefined : store.doc.block.get(frameId)
      ;(target as HTMLElement).blur?.()
      store.select({ blocks: frame?.type === 'frame' ? chosenIds(store.doc, frame) : [] }, 'objects')
      desk.current.focus({ preventScroll: true })
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || typed(event)) return
      if (event.key === ' ' && !event.repeat) {
        // Space held moves the board under the pointer, as in drawing programs; never a button's press.
        const focused = document.activeElement
        if (focused && focused !== document.body && !desk.current?.contains(focused)) return
        event.preventDefault()
        space.current = true
        setPanning(true)
        return
      }
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey
      // Tab and Enter are the board's only while it has the keys: on a button of a row, they are the button's.
      const focused = document.activeElement
      const onBoard = !focused || focused === document.body || desk.current?.contains(focused) === true
      if ((event.key === 'Tab' || event.key === 'Enter') && !onBoard) return
      if (event.key === 'Tab' && plain && !event.shiftKey) {
        // The next step, after the one chosen: chosen, the caret in its words.
        if (oneStep() ?? chosenCard(store)) {
          event.preventDefault()
          void addStepAfter(store)
          return
        }
        // On a bare canvas, the first card drawn takes the caret: the keys alone reach its words.
        const first = canvas ? desk.current?.querySelector<HTMLElement>('.nw-frame')?.dataset.id : undefined
        if (first !== undefined && store.selection.blocks.length === 0 && !chosenLink.value) {
          event.preventDefault()
          typeIn(first)
        }
        return
      }
      if (event.key === 'Enter' && plain && !event.shiftKey) {
        const step = oneStep()
        const box = step ? undefined : oneBox()
        const chosenBlocks = store.selectionKind === 'objects' ? store.selection.blocks : []
        const embed = chosenBlocks.length === 1 ? store.doc.block.get(chosenBlocks[0]!) : undefined
        const area = chosenBlocks.length === 1 && store.doc.block.get(chosenBlocks[0]!)?.type === 'area' ? chosenBlocks[0] : undefined
        if (step) typingStep.set(step.id)
        else if (chosenLink.value) linkWordsAsked.set(linkWordsAsked.value + 1)
        else if (box !== undefined) typeIn(box)
        else if (area !== undefined) setNaming(area)
        else if (embed?.type === 'embed') openCard(embed)
        else return
        event.preventDefault()
        return
      }
      // A letter, a figure or a mark typed with one step chosen goes into its words, at their end: its words take
      // the keys at once, so the browser puts the very key typed there. A space stays the board's, to move it.
      if (plain && onBoard && event.key.length === 1 && event.key !== ' ') {
        const step = oneStep()
        if (step && typingStep.value !== step.id) {
          flushSync(() => typingStep.set(step.id))
          return
        }
        const box = canvas ? oneBox() : undefined
        if (box !== undefined) {
          typeIn(box)
          return
        }
      }
      const chosen = chosenLink.value
      const objects = store.selectionKind === 'objects' && store.selection.blocks.length > 0
      if (!objects && !chosen) return
      const arrowKey = ARROWS[event.key]
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        if (chosen) {
          const list = linksOf(store.doc.block.get(chosen.from))
          const kept = list.filter((one) => one.node !== chosen.to)
          if (kept.length < list.length) run([{ op: 'update', id: chosen.from, set: { to: kept.length > 0 ? kept : null } }])
          chosenLink.set(undefined)
        } else removeChosen(store)
      } else if (event.key === 'Escape') {
        setInside(undefined)
        letGo()
      } else if (arrowKey && objects && plain) {
        event.preventDefault()
        const step = event.shiftKey ? 5 * NUDGE : NUDGE
        const chosenOwners = [...new Map(store.selection.blocks.map((id) => ownerOf(store.doc, id)).filter((owner): owner is FreeBlock => owner !== undefined).map((owner) => [owner.id, owner])).values()]
        run(hand.moves(store.doc, chosenOwners, arrowKey[0] * step, arrowKey[1] * step), `nudge:${chosenOwners.map((owner) => owner.id).join(',')}`)
      }
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key !== ' ') return
      space.current = false
      setPanning(false)
    }
    window.addEventListener('keydown', onEscape, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onEscape, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
    }
    // `run`, `letGo` and `typeIn` read only the store and the desk.
  }, [store, active, canvas])

  // ----- drawing --------------------------------------------------------------------------
  if (!page || !isEndless(page)) return <p className="nw-board" role="note">This board has no page to show.</p>
  const k = camera ? pxPerUnit(camera.zoom) : 1
  // With an ink tool in hand, every press writes or erases: no corner sizes, and no point draws a link.
  const inking = isInkTool(tool)
  const alone = owners.length === 1 && owners[0]!.type !== 'ink' && !inking ? owners[0]! : undefined
  const typed = typing === undefined ? undefined : doc.block.get(typing)

  // The points where links join: on the chosen steps; on every step in view while the Step tool is in hand; on the step
  // a link being drawn would join. Never while the board is being moved or an ink tool is in hand, nor with the switch
  // off.
  const pointed: FreeBlock[] = []
  if (store && pointsOn && !panning && !inking) {
    const take = (node: FreeBlock): void => {
      if (!pointed.some((one) => one.id === node.id)) pointed.push(node)
    }
    if (tool === 'step' && !canvas)
      for (const id of shown.blocks) {
        const block = doc.block.get(id)
        if (block?.type === 'node' && overlaps(boxOf(block), near)) take(block)
      }
    // Of several cards chosen on a canvas none shows its points: what is dragged then is all of them.
    if (!canvas || owners.length === 1) for (const owner of owners) if (isLinked(owner, canvas)) take(owner)
    // The step the pointer is over, with the arrow or the Step tool in hand.
    if (hovered !== undefined && (tool === 'select' || tool === 'step')) {
      const over = doc.block.get(hovered)
      if (isLinked(over, canvas)) take(over)
    }
    if (live?.kind === 'line' && live.target !== undefined) {
      const target = doc.block.get(live.target)
      if (isLinked(target, canvas)) take(target)
    }
  }
  const chosenDrawn = store && pointsOn && chosenKey !== undefined && live?.kind !== 'line' ? drawnLinks.find((one) => linkKey(one.from, one.to) === chosenKey) : undefined
  const bg = page.bg
  const dot = 500 * k
  // Dots no closer than 8 pixels: far out, every second, fourth… dot.
  const spacing = dot <= 0 ? 0 : dot * 2 ** Math.max(0, Math.ceil(Math.log2(8 / dot)))
  const paper = {
    '--nw-zoom': camera?.zoom ?? 1,
    '--nw-dots': `${spacing}px`,
    // The dots on the board's own 5 mm points, where a step's middle snaps.
    backgroundPosition: camera ? `${-camera.x * k - spacing / 2}px ${-camera.y * k - spacing / 2}px` : undefined,
  } as CSSProperties

  // What the bar of a canvas stands over: what is chosen, or the chosen arrow, as they lie in the view.
  const chosenArrow = canvas && chosenKey !== undefined ? drawnLinks.find((one) => linkKey(one.from, one.to) === chosenKey) : undefined
  const barBox = canvas && camera ? inView(camera, boxRound(chosenArrow ? [{ ...chosenArrow.route.label, w: 0, h: 0 }] : owners.map(boxOf))) : undefined
  /** A group round what is chosen, chosen itself, its name ready to type. */
  const groupChosen = (): void => {
    const box = store && roundCards(store.doc, owners.map((owner) => owner.id))
    if (!box) return
    const id = fresh()
    if (!run([newAreaOp(store.doc, pageId, box, id)])) return
    store.select({ blocks: [id] }, 'objects')
    setNaming(id)
  }
  /** A thing taken from the foot of the canvas: let go at a point of the screen, or, pressed, put in the middle of the view. */
  const place = (what: Placed, at?: { clientX: number; clientY: number }): void => {
    const now = cameraRef.current
    if (!now) return
    const point = at ? where(at).board : toBoard(now, sizeRef.current.w / 2, sizeRef.current.h / 2)
    if (what === 'card') return makeCard(point, at ? (canvasDots.value ? 'there' : 'free') : 'near')
    const spot: Spot = { point, free: !canvasDots.value, near: !at }
    if (what === 'note') setPicking(spot)
    else if (store) chooseFiles(store, pageId, spot)
  }

  return (
    <div
      ref={desk}
      className="nw-desk nw-board"
      data-tool={store ? tool : undefined}
      data-bg={bg}
      data-canvas={canvas ? '' : undefined}
      data-panning={panning || drag.current?.kind === 'pan' ? '' : undefined}
      data-drawing={live?.kind === 'line' || live?.kind === 'draw' ? '' : undefined}
      tabIndex={-1}
      aria-label={canvas ? 'Canvas' : 'Board'}
      style={paper}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onPointerLeave={() => hover(undefined)}
      onDoubleClick={onDoubleClick}
    >
      {camera ? (
        <div className="nw-board-world" style={{ transform: `translate(${-camera.x * k}px, ${-camera.y * k}px) scale(${camera.zoom})` }}>
          {areasDrawn}
          <LinkLayer links={drawnLinks} view={near} chosen={chosenKey} moving={live?.kind === 'line' ? live.moving : undefined} arrow={arrow} far={linksFar} />
          {blocksDrawn}
          {owners.map((owner) => {
            const box = liveBox(owner)
            return <div key={`chosen-${owner.id}`} className="nw-chosen" style={{ left: mm(box.x), top: mm(box.y), width: mm(box.w), height: mm(box.h) }} />
          })}
          {alone
            ? CORNERS.map((corner) => {
                const box = liveBox(alone)
                const x = corner === 'nw' || corner === 'sw' ? box.x : box.x + box.w
                const y = corner === 'nw' || corner === 'ne' ? box.y : box.y + box.h
                return <span key={corner} className="nw-board-corner" data-corner={corner} data-across={hand.least(alone) ? undefined : ''} style={{ left: mm(x), top: mm(y) }} />
              })
            : null}
          {pointed.map((node) => {
            const box = liveBox(node)
            return SIDES.map((side) => {
              const at = hand.port(node, box, side)
              return <span key={`${node.id}-${side}`} className="nw-point" data-point={side} data-step={node.id} data-x={at.x} data-y={at.y} title={canvas ? 'Drag to draw an arrow' : 'Drag to draw a link'} style={{ left: mm(at.x), top: mm(at.y) }} />
            })
          })}
          {chosenDrawn
            ? (['from', 'to'] as const).map((end) => {
                const at = end === 'from' ? chosenDrawn.route.points[0]! : chosenDrawn.route.points.at(-1)!
                return <span key={end} className="nw-point" data-point="end" data-end={end} data-x={at.x} data-y={at.y} title={endTitle(canvas, end)} style={{ left: mm(at.x), top: mm(at.y) }} />
              })
            : null}
          {live?.kind === 'line' ? (
            <svg className="nw-drag-line" viewBox={`${near.x} ${near.y} ${near.w} ${near.h}`} style={{ left: mm(near.x), top: mm(near.y), width: mm(near.w), height: mm(near.h) }} aria-hidden>
              <line x1={live.from.x} y1={live.from.y} x2={live.to.x} y2={live.to.y} />
            </svg>
          ) : null}
          {live?.kind === 'line' && live.port ? <span className="nw-point" data-marked="" style={{ left: mm(live.port.x), top: mm(live.port.y) }} /> : null}
          {live?.kind === 'box' || live?.kind === 'draw' || live?.kind === 'area' ? <div className="nw-marquee" data-step={live.kind === 'draw' ? '' : undefined} data-area={live.kind === 'area' ? '' : undefined} style={{ left: mm(live.box.x), top: mm(live.box.y), width: mm(live.box.w), height: mm(live.box.h) }} /> : null}
          {store && typed?.type === 'node' ? <StepWords key={typed.id} node={live?.kind === 'size' && live.id === typed.id ? { ...typed, ...live.box } : typed} store={store} /> : null}
          {store && draft ? <DraftFrame key={draft.key} store={store} spot={draft} onDone={() => setDraft((now) => (now?.key === draft.key ? undefined : now))} /> : null}
        </div>
      ) : null}
      {store && canvas && camera ? <CanvasControls store={store} onPlace={(what, at) => place(what, at)} /> : null}
      {store && canvas && camera && live === undefined && !inking ? (
        <CanvasBar store={store} owners={owners} box={barBox} link={chosenKey === undefined ? undefined : link} view={size} onName={setNaming} onType={typeIn} onGroup={groupChosen} onInto={setInside} into={(card) => inside !== card.id && opensInside(doc, card)} onShow={(box) => zoomTo(fitting(box, size.w, size.h, 80, 1))} />
      ) : null}
      {store && canvas && picking ? (
        <NotePicker
          own={doc.id}
          onClose={() => {
            setPicking(undefined)
            desk.current?.focus({ preventScroll: true })
          }}
          onPick={(note) => {
            setPicking(undefined)
            desk.current?.focus({ preventScroll: true })
            putNote(store, pageId, note, picking)
          }}
        />
      ) : null}
      {store ? <PenLayer store={store} desk={desk} zoom={camera?.zoom ?? 1} board={penBoard} /> : null}
    </div>
  )
}
