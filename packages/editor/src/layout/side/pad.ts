// The scratch pad's data: what the AI made, kept per note in the person's
// browser until it is put into the note, and where it goes then. Apart from the list's drawing (made.tsx), so the
// commands (pad.put, pad.remove) need nothing drawn. On a board, a flowchart goes in as steps and links (on a canvas,
// as cards and arrows), and the rest where the person is looking.
import { answerOps, chartOps, emptySpot, freeSpace, idTaken, isLong, mapOps, MARGIN, newId, readFlowchart, type Id, type Op, sizedPage } from '@shellnote/core'
import { boardScreen, chosenWhole } from '../../board/active.js'
import { shownSize } from '../../geometry.js'
import { textsDrawnOn } from '../../running.js'
import type { EditorStore } from '../../store.js'
import { Shared } from '../../video/state.js'

export interface Made {
  id: string
  kind: 'table' | 'diagram' | 'text'
  /** What it was asked to be of. */
  about: string
  /** As an answer writes it: a pipe table, a fenced Mermaid diagram, or Markdown. */
  text: string
  at: number
}

/** What a dragged thing from the scratch pad carries: its text, for the page to take. */
export const MADE_TYPE = 'application/x-shellnote-made'

const keyOf = (doc: Id): string => `shellnote:made:${doc}`

function read(doc: Id): Made[] {
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(doc)) ?? '[]') as unknown
    return Array.isArray(saved) ? (saved as Made[]).filter((m) => typeof m?.text === 'string' && typeof m.id === 'string') : []
  } catch {
    return []
  }
}

/** Each note's scratch pad, read once and shared. */
const pads = new Map<Id, Shared<Made[]>>()
export function padOf(doc: Id): Shared<Made[]> {
  let pad = pads.get(doc)
  if (!pad) pads.set(doc, (pad = new Shared(read(doc))))
  return pad
}
function keep(doc: Id, items: Made[]): void {
  try {
    localStorage.setItem(keyOf(doc), JSON.stringify(items))
  } catch {
    // Storage is off: it lasts until the page closes.
  }
  padOf(doc).set(items)
}
export function addMade(doc: Id, item: Omit<Made, 'id' | 'at'>): void {
  keep(doc, [{ ...item, id: Math.random().toString(36).slice(2, 10), at: Date.now() }, ...padOf(doc).value])
}
export function removeMade(doc: Id, id: string): void {
  keep(doc, padOf(doc).value.filter((m) => m.id !== id))
}

/** Where something goes in the note when nothing is chosen, as a Select box would be: given, or the empty part in view. */
export type Room = { page: Id; x: number; y: number; w: number; h: number }

/** Put a thing made into the note: at `room`, else into what is chosen; one undo step. False when there was nowhere. */
export function putMade(store: EditorStore, text: string, room: Room | undefined): boolean {
  const doc = store.doc
  const made = new Set<Id>()
  const fresh = (): Id => {
    const id = newId((candidate) => idTaken(doc, candidate) || made.has(candidate))
    made.add(id)
    return id
  }
  const selection = room ? { blocks: [], here: room } : chosenWhole(store)
  const ops = (doc.kind === 'board' ? stepsOf(store, text, fresh) : undefined) ?? answerOps(doc, selection, text, fresh)
  if (ops.length === 0) return false
  store.apply(ops, { origin: 'toolbar' })
  return true
}

/** On a board, the board point in the middle of what the person is looking at; none while no board is on the screen. */
const boardMiddle = (store: EditorStore): { x: number; y: number } | undefined => (store.doc.kind === 'board' ? boardScreen()?.middle() : undefined)

/**
 * A flowchart made, as a board's steps and links where the person is looking, as board.draw draws one, or as a canvas's
 * cards and arrows; none when it is not a flowchart a board reads, which then goes in as a diagram.
 */
function stepsOf(store: EditorStore, text: string, fresh: () => Id): Op[] | undefined {
  const page = store.doc.pages[0]
  const src = /^```mermaid\n([\s\S]*)\n```$/u.exec(text.trim())?.[1]
  if (page === undefined || src === undefined) return undefined
  try {
    const chart = readFlowchart(src)
    return chart.nodes.length > 0 ? (store.doc.canvas ? mapOps : chartOps)(store.doc, page, chart, fresh, boardMiddle(store)).ops : undefined
  } catch {
    return undefined
  }
}

/** On a board, room for a thing made where the person is looking, moved aside until clear: 120 mm wide. */
function boardRoom(store: EditorStore): Room | undefined {
  const page = store.doc.pages[0]
  if (page === undefined) return undefined
  const size = { w: 12_000, h: 6000 }
  return { page, ...emptySpot(store.doc, page, size, boardMiddle(store)), ...size }
}

/** Room below the page's last block for a thing made, at least: 40 mm. */
const ROOM_LEAST = 4000
/** A room's height where a page has no foot (a note's long page): 80 mm. */
const ROOM_MOST = 8000

/**
 * Where a thing made goes when nothing is chosen in the note: the empty part of the page in view, below its last
 * block as drawn (a text frame's height is its text's), within the margins; none when that page is full. On a board,
 * where the person is looking; on a note's long page, the first free room in its column from the top of the view down.
 */
export function emptyPartInView(store: EditorStore): Room | undefined {
  if (store.doc.kind === 'board') return boardRoom(store)
  let best: { sheet: HTMLElement; seen: number } | undefined
  for (const sheet of document.querySelectorAll<HTMLElement>('.nw-page[data-page]')) {
    const box = sheet.getBoundingClientRect()
    const seen = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0)
    if (seen > 0 && (!best || seen > best.seen)) best = { sheet, seen }
  }
  const page = best && sizedPage(store.doc.page[best.sheet.dataset.page ?? ''])
  if (!best || !page) return undefined
  const box = best.sheet.getBoundingClientRect()
  if (isLong(page)) {
    const top = Math.max(MARGIN, Math.round((-box.top / box.height) * shownSize(store.doc, page).h))
    const spot = freeSpace(store.doc, page.id, MARGIN, top, page.w - 2 * MARGIN, ROOM_MOST)
    return spot && { page: page.id, x: spot.x, y: spot.y, w: spot.w, h: spot.h }
  }
  let bottom = MARGIN
  const texts = textsDrawnOn(store.doc, page.id, best.sheet).map((text) => text.rect)
  const things = [...best.sheet.querySelectorAll<HTMLElement>(':scope > .nw-free:not(.nw-frame), :scope > * > .nw-free:not(.nw-frame)')].map((block) => block.getBoundingClientRect())
  for (const drawn of [...texts, ...things]) {
    if (drawn.height > 0) bottom = Math.max(bottom, Math.round(((drawn.bottom - box.top) / box.height) * page.h))
  }
  const y = bottom + 500
  const h = page.h - MARGIN - y
  return h >= ROOM_LEAST ? { page: page.id, x: MARGIN, y, w: page.w - 2 * MARGIN, h } : undefined
}

/**
 * A room at a point dropped on a page: from there to the paper's right margin (40 mm at least), 80 mm down at most. A
 * note's long page has no foot, and endless across, it reaches as far right as it is drawn.
 */
export function roomAt(store: EditorStore, page: Id, x: number, y: number): Room | undefined {
  const p = sizedPage(store.doc.page[page])
  if (!p) return undefined
  const drawn = shownSize(store.doc, p)
  const foot = isLong(p) ? Infinity : p.h
  const left = Math.max(MARGIN, Math.min(drawn.w - MARGIN - 4000, Math.round(x)))
  const top = Math.max(MARGIN, Math.min(foot - MARGIN - 2000, Math.round(y)))
  return { page, x: left, y: top, w: Math.max(4000, p.w - MARGIN - left), h: Math.min(ROOM_MOST, foot - MARGIN - top) }
}
