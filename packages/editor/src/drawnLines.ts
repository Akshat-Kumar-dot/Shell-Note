// Where a text's lines lie as the browser drew them, for working out a long note's pages (core's pages/cut.ts): each
// line from the top of its text, in 0.01 mm, each block's lines together, top to bottom. A paragraph's lines are found
// from the boxes the browser gives its words: boxes that lie level with each other are one line. The first line begins
// where the paragraph's words begin, the last ends where they end, and two lines meet halfway between their words, so
// that a page ending between two lines cuts no letter of either. A picture is a line and its caption's lines under it,
// a table a line for each row and its caption's, a formula or a diagram one line.
import type { Id, TextLine } from '@shellnote/core'

/** A CSS pixel, in 0.01 mm. */
const PX = 2540 / 96

/** From a top down to a foot. */
export interface Span {
  top: number
  bottom: number
}

/** A text's lines as drawn, and where each of its blocks lies, all from the text's top. */
export interface DrawnText {
  /** Each block's lines together, top to bottom, as core's page rule takes them. */
  lines: TextLine[]
  /** Each block's box, from its top to its foot, without the room kept above it. */
  blocks: Map<Id, Span>
}

/**
 * The lines of a paragraph's words, from the boxes the browser gives them (in any one unit): boxes that overlap by more
 * than half the shorter one's height are on one line. The first line begins at `top` and the last ends at `bottom`,
 * where the paragraph's words begin and end; two lines meet halfway between their words. With no box, one line from
 * `top` to `bottom`.
 */
export function linesOfBoxes(boxes: Iterable<Span>, top: number, bottom: number): Span[] {
  const sorted = [...boxes].filter((box) => box.bottom > box.top).sort((a, b) => a.top - b.top || a.bottom - b.bottom)
  const rows: Span[] = []
  for (const box of sorted) {
    const row = rows.at(-1)
    if (row) {
      const overlap = Math.min(row.bottom, box.bottom) - Math.max(row.top, box.top)
      if (overlap > Math.min(row.bottom - row.top, box.bottom - box.top) / 2) {
        row.top = Math.min(row.top, box.top)
        row.bottom = Math.max(row.bottom, box.bottom)
        continue
      }
    }
    rows.push({ top: box.top, bottom: box.bottom })
  }
  if (rows.length === 0) return [{ top, bottom }]
  return rows.map((row, i) => ({
    top: i === 0 ? top : (rows[i - 1]!.bottom + row.top) / 2,
    bottom: i === rows.length - 1 ? bottom : (row.bottom + rows[i + 1]!.top) / 2,
  }))
}

/** An element's box, from its top to its foot. */
function spanOf(el: Element): Span {
  const box = el.getBoundingClientRect()
  return { top: box.top, bottom: box.bottom }
}

/** The lines of the words in an element, between its padding: the browser's boxes for them, made into lines. */
function wordLines(el: HTMLElement, range: Range): Span[] {
  const box = el.getBoundingClientRect()
  const style = getComputedStyle(el)
  const top = box.top + Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop)
  const bottom = box.bottom - Number.parseFloat(style.borderBottomWidth) - Number.parseFloat(style.paddingBottom)
  range.selectNodeContents(el)
  return linesOfBoxes(
    [...range.getClientRects()].map((rect) => ({ top: rect.top, bottom: rect.bottom })),
    top,
    Math.max(top, bottom),
  )
}

/** A block's lines, in the browser's pixels. */
export function blockLines(el: HTMLElement, range: Range): Span[] {
  if (el.classList.contains('nw-text')) return wordLines(el, range)
  const caption = el.querySelector<HTMLElement>('.nw-caption')
  const under = caption ? wordLines(caption, range) : []
  if (el.classList.contains('nw-table')) {
    const rows = [...el.querySelectorAll('tr')]
    if (rows.length > 0) return [...rows.map(spanOf), ...under]
  }
  if (el.classList.contains('nw-image')) {
    const picture = el.querySelector('.nw-image-pic')
    if (picture) return [spanOf(picture), ...under]
  }
  return [spanOf(el)]
}

/**
 * A text's lines and blocks as the browser drew them: `frame` is the text's box, `holder` what holds its blocks (the box
 * itself, read-only; the editor's own element, in the editor). Its blocks are the holder's children that name one.
 */
export function drawnText(frame: HTMLElement, holder: HTMLElement = frame): DrawnText {
  const box = frame.getBoundingClientRect()
  // From the browser's pixels, through any zoom the text is shown at, to CSS pixels; then to 0.01 mm from its top.
  const scale = frame.offsetWidth > 0 && box.width > 0 ? box.width / frame.offsetWidth : 1
  const at = (y: number): number => Math.round(((y - box.top) / scale) * PX)
  const range = document.createRange()
  const lines: TextLine[] = []
  const blocks = new Map<Id, Span>()
  for (const el of holder.children) {
    const id = el instanceof HTMLElement ? el.dataset.id : undefined
    if (id === undefined) continue
    const own = spanOf(el)
    blocks.set(id, { top: at(own.top), bottom: at(own.bottom) })
    for (const line of blockLines(el as HTMLElement, range)) lines.push({ block: id, top: at(line.top), bottom: at(line.bottom) })
  }
  return { lines, blocks }
}
