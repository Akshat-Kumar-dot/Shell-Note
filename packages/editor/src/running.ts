// A text that runs on through a note's pages (core's pages/run.ts), on the screen. It is one box, with one editor, whose
// lines the browser itself puts in rows, one to a page, as tall as the page's writing area, the gap between two rows as
// wide as the margins and the gap between the two pages: so its lines break from page to page as a book's do, two lines
// of a paragraph or more on each side and a heading kept with what follows, and ↑, ↓ and a selection go through the
// pages as through any text. It is drawn from its own page, over the papers of the pages after it and under what lies
// on them (PageView.tsx). A browser that has no such rows yet has its text pushed over the pages' feet (pushed.ts).
import { estimatedLay, isLong, MARGIN, partsOf, runsOn, sized, sizedPage, textsOn, writingArea, writingHeight, type AnyColor, type Doc, type Feet, type Fold, type Frame, type Id, type Lay } from '@shellnote/core'
import type { CSSProperties } from 'react'
import { inkColour } from './colours.js'
import { mm, PAGE_GAP, unitsPerPx } from './geometry.js'
import { sheetOfSpare } from './seamless.js'

/** The gap between a text's rows: the bottom margin of one page and the top margin of the next, and nothing between. */
export const PAGES_APART = mm(2 * MARGIN)

/**
 * The gap between the rows of a text that runs on, as its pages lie: `folds`, in the seamless view, says how much of
 * their margins is folded away; as pages, there is the desk's gap between two, which is as wide at any zoom.
 */
export function rowGap(doc: Doc, frame: Frame, zoom: number, folds?: readonly Fold[]): string {
  const page = sized(doc.page[frame.page]!)
  const { top, bottom } = writingArea(page)
  const margins = top + page.h - bottom
  if (!folds) return `calc(${mm(margins)} + ${PAGE_GAP / zoom}px)`
  const at = doc.pages.indexOf(frame.page)
  return mm(Math.max(0, margins - folds[at]!.bottom - (folds[at + 1]?.top ?? 0)))
}

/** The room a picture as tall as it can be in a text on pages leaves of a page's writing area, for its caption: 14 mm. */
const CAPTION_ROOM = 1400

/** The attributes a card of a canvas is drawn by (theme.css, `[data-card]`). */
export interface CardMarks {
  'data-card': ''
  'data-coloured'?: '' | undefined
}

/** How a card of a canvas looks: its edge and its ground, in its colour when it has one. */
export function cardLook(color: AnyColor | undefined): { marks: CardMarks; style: CSSProperties } {
  if (color === undefined) return { marks: { 'data-card': '' }, style: {} }
  return { marks: { 'data-card': '', 'data-coloured': '' }, style: { '--nw-card-colour': inkColour(color) } as CSSProperties }
}

/** How a text box is placed on its page; for one that runs on, its rows too (theme.css, `[data-run]`); on a canvas, its look as a card. */
export interface FrameLook {
  style: CSSProperties
  run: boolean
  card?: CardMarks
}

export function frameStyle(doc: Doc, frame: Frame, gap = PAGES_APART): FrameLook {
  const page = sizedPage(doc.page[frame.page])
  const placed = { left: mm(frame.x), top: mm(frame.y), width: mm(frame.w) }
  if (doc.canvas) {
    const look = cardLook(frame.color)
    return { style: { ...placed, minHeight: mm(frame.least ?? 0), ...look.style }, run: false, card: look.marks }
  }
  if (!page || isLong(page)) return { style: placed, run: false }
  const most = { '--nw-most': mm(Math.max(1000, writingHeight(page) - CAPTION_ROOM)) }
  if (!runsOn(doc, frame)) return { style: { ...placed, ...most } as CSSProperties, run: false }
  const { top } = writingArea(page)
  const style = { ...most, left: mm(frame.x), top: mm(top), width: mm(frame.w), '--nw-run-start': mm(frame.y - top), '--nw-run-tall': mm(writingHeight(page)), '--nw-run-gap': gap } as CSSProperties
  return { style, run: true }
}

/** A text's rows as drawn: how tall one is, and how far it is from the top of one to the top of the next, in pixels. */
interface Rows {
  /** The top of the box's first row on the screen. */
  top: number
  tall: number
  pitch: number
  /** How far down its first row the text begins. */
  start: number
  /** Units to a pixel. */
  per: number
}

/** The element a text box is drawn in, when it is. */
export const frameElement = (id: Id): HTMLElement | null => document.querySelector<HTMLElement>(`.nw-frame[data-id="${CSS.escape(id)}"]`)

/** The sheet a page is drawn on, when it is. */
export const sheetOf = (id: Id): HTMLElement | null => document.querySelector<HTMLElement>(`.nw-page[data-page="${CSS.escape(id)}"]`)

/** The rows of a text that runs on, as drawn; undefined for one that does not. */
export function rowsIn(doc: Doc, frame: Frame, element: HTMLElement): Rows | undefined {
  const rows = rowsOf(doc, frame, element)
  return rows?.pitch === Infinity ? undefined : rows
}

function rowsOf(doc: Doc, frame: Frame, element: HTMLElement): Rows | undefined {
  const page = sizedPage(doc.page[frame.page])
  const sheet = element.closest('.nw-page')
  if (!page || !sheet) return undefined
  const per = unitsPerPx(doc, page, sheet)
  if (!Number.isFinite(per) || per <= 0) return undefined
  const tall = writingHeight(page)
  const { top } = writingArea(page)
  const rect = element.getBoundingClientRect()
  if (element.dataset.run === undefined) return { top: rect.top, tall: Infinity, pitch: Infinity, start: 0, per }
  // The gap as it is laid out, before the zoom's scale: 96 pixels to the inch, 2540 units.
  const gap = (Number.parseFloat(getComputedStyle(element).rowGap) * 2540) / 96
  return { top: rect.top, tall: tall / per, pitch: (tall + gap) / per, start: (frame.y - top) / per, per }
}

/** A height on the screen, as far down a text's box as it is: counted through its rows, the gaps between them left out. */
function downText(rows: Rows, y: number): number {
  const from = y - rows.top
  if (rows.pitch === Infinity) return from * rows.per
  // A foot on the very line where a row ends is that row's.
  const row = Math.max(0, Math.ceil((from - 0.5) / rows.pitch) - 1)
  // The first row begins above the writing area when its box was put there.
  return (row * rows.tall + Math.min(rows.tall, Math.max(row === 0 ? rows.start : 0, from - row * rows.pitch)) - rows.start) * rows.per
}

/** The last block a text shows, its editor's own marks left out. */
function lastShown(element: HTMLElement): Element | undefined {
  const root = element.querySelector('.ProseMirror') ?? element
  for (let child = root.lastElementChild; child; child = child.previousElementSibling) {
    if (!child.matches('.ProseMirror-gapcursor, .ProseMirror-separator, .ProseMirror-trailingBreak, .nw-above, .nw-push, .nw-last-caret')) return child
  }
  return undefined
}

/**
 * How tall a text is as it is drawn, as its box's height counts it (through the writing areas of its pages), and
 * where its last line ends, counted so. `element`: where it is drawn, for one drawn out of sight. Undefined when it is not.
 */
export function drawnText(doc: Doc, frame: Frame, element: HTMLElement | null | undefined = frameElement(frame.id)): { h: number; foot: number } | undefined {
  const rows = element && rowsOf(doc, frame, element)
  if (!element || !rows) return undefined
  const last = lastShown(element)
  const rects = last ? [...last.getClientRects()].filter((rect) => rect.height > 0) : []
  // A picture at one side of the text may reach lower than the words beside it.
  for (const picture of element.querySelectorAll(':scope > .nw-image[data-wrap], :scope > .ProseMirror > .nw-image[data-wrap]')) rects.push(picture.getBoundingClientRect())
  const foot = rects.length === 0 ? 0 : downText(rows, Math.max(...rects.map((rect) => rect.bottom)))
  return { h: element.dataset.run === undefined ? element.getBoundingClientRect().height * rows.per : foot, foot }
}

/** Where each block of a text lies in it as it is drawn (core's Lay); estimated from its words where it is not drawn. */
export function drawnLay(doc: Doc): Lay {
  const estimated = estimatedLay(doc)
  return (frame) => {
    const element = frameElement(frame.id)
    const rows = element && rowsOf(doc, frame, element)
    if (!element || !rows) return estimated(frame)
    const lies = new Map<Id, { top: number; bottom: number }>()
    for (const kid of frame.kids) {
      const rects = [...(element.querySelector(`[data-id="${CSS.escape(kid)}"]`)?.getClientRects() ?? [])].filter((rect) => rect.height > 0)
      if (rects.length === 0) continue
      lies.set(kid, { top: Math.round(downText(rows, Math.min(...rects.map((rect) => rect.top)) + 1)), bottom: Math.round(downText(rows, Math.max(...rects.map((rect) => rect.bottom)))) })
    }
    return lies
  }
}

/** Where a block of a text that runs on lies in its rows, the first row 0: the row it begins in and how far down it, and the row it ends in and how far down it. */
export interface InRows {
  first: number
  top: number
  last: number
  foot: number
  /** The room that pushed it down to a page's top, in a browser with no rows of its own (pushed.ts), less the gap between the pages; below 0 where the room under the block above reaches past the page's foot. */
  push?: number
}

/** Where the blocks of a text drawn in rows lie in them, by id. */
export function inRows(doc: Doc, frame: Frame, element: HTMLElement): Map<Id, InRows> {
  const rows = rowsOf(doc, frame, element)
  const out = new Map<Id, InRows>()
  if (!rows) return out
  let push: number | undefined
  for (const child of (element.querySelector('.ProseMirror') ?? element).children) {
    if (child.classList.contains('nw-push')) push = (child.getBoundingClientRect().height - rows.pitch + rows.tall) * rows.per
    const id = (child as HTMLElement).dataset.id
    const rects = id === undefined ? [] : [...child.getClientRects()].filter((rect) => rect.height > 0)
    if (id === undefined || rects.length === 0) continue
    const top = Math.min(...rects.map((rect) => rect.top)) - rows.top
    const foot = Math.max(...rects.map((rect) => rect.bottom)) - rows.top
    if (rows.pitch === Infinity) {
      out.set(id, { first: 0, top: top * rows.per, last: 0, foot: foot * rows.per })
      continue
    }
    const first = Math.max(0, Math.floor((top + 0.5) / rows.pitch))
    const last = Math.max(first, Math.ceil((foot - 0.5) / rows.pitch) - 1)
    out.set(id, { first, top: (first === 0 ? top : Math.max(0, top - first * rows.pitch)) * rows.per, last, foot: (foot - last * rows.pitch) * rows.per, ...(push === undefined ? {} : { push }) })
    push = undefined
  }
  return out
}

/** What a text drawn in rows leaves at the foot of each page it runs on from (core's Feet). */
export function drawnFeet(doc: Doc, frame: Frame, element: HTMLElement): ReturnType<Feet> {
  const rows = rowsOf(doc, frame, element)
  if (!rows || rows.pitch === Infinity) return []
  const lies = inRows(doc, frame, element)
  const range = document.createRange()
  const feet: { left: number; next?: Id }[] = []
  for (let row = 0; row + 1 < partsOf(doc, frame).length; row++) {
    const top = rows.top + row * rows.pitch
    let foot = top
    for (const [id, at] of lies) {
      if (at.first > row || at.last < row) continue
      const block = element.querySelector(`[data-id="${CSS.escape(id)}"]`)!
      // A paragraph that goes on across is drawn as far as the page's foot whatever its last line there: its lines say.
      if (at.last > row) range.selectNodeContents(block)
      for (const rect of (at.last > row ? range : block).getClientRects()) if (rect.top < top + rows.tall && rect.height > 0) foot = Math.max(foot, rect.bottom)
    }
    const next = [...lies].find(([, at]) => at.first === row + 1)
    const across = [...lies.values()].some((at) => at.first <= row && at.last > row)
    feet.push({ left: Math.max(0, Math.round((top + rows.tall - foot) * rows.per)), ...(next && !across ? { next: next[0] } : {}) })
  }
  return feet
}

/** A text's part on a page, on the screen: its lines there, from the sheet the page is drawn on. */
export function partRect(doc: Doc, frame: Frame, page: Id, sheet: Element): DOMRect | undefined {
  const part = partsOf(doc, frame).find((one) => one.page === page)
  const size = sizedPage(doc.page[page])
  if (!part || !size) return undefined
  const rect = sheet.getBoundingClientRect()
  const per = unitsPerPx(doc, size, sheet)
  return new DOMRect(rect.left + frame.x / per, rect.top + part.y / per, frame.w / per, part.h / per)
}

/** The texts with a part on a page, each with its box there on the screen, when the page is drawn. */
export function textsDrawnOn(doc: Doc, page: Id, sheet: Element): { frame: Frame; element: HTMLElement; rect: DOMRect }[] {
  return textsOn(doc, page).flatMap(({ frame }) => {
    const element = frameElement(frame.id)
    if (!element) return []
    const rect = element.dataset.run === undefined ? element.getBoundingClientRect() : partRect(doc, frame, page, sheet)
    return rect ? [{ frame, element, rect }] : []
  })
}

/**
 * The sheet a press is on: the page it lies on. A text that runs on is drawn from its own page over the pages after it,
 * so for a press on its words it is the page at the pointer's height; the paper drawn behind it stands for its page, and
 * the room under the last page of the seamless view for that page.
 */
export function sheetAt(target: Element, y: number): HTMLElement | null {
  const paper = target.closest<HTMLElement>('.nw-page-slot')
  if (target.closest('.nw-paper')) return paper?.querySelector<HTMLElement>('.nw-page') ?? null
  const own = target.closest<HTMLElement>('.nw-page')
  if (!own) return sheetOfSpare(target)
  if (!target.closest('.nw-frame[data-run]')) return own
  let best: { sheet: HTMLElement; far: number } | undefined
  for (const slot of paper?.parentElement?.querySelectorAll<HTMLElement>(':scope > .nw-page-slot[data-shown]') ?? []) {
    const rect = slot.getBoundingClientRect()
    const far = Math.max(rect.top - y, 0, y - rect.bottom)
    const sheet = slot.querySelector<HTMLElement>('.nw-page')
    if (sheet && (!best || far < best.far)) best = { sheet, far }
  }
  return best?.sheet ?? own
}
