// Where a text box's lines would lie, estimated from its words, for what never draws a note (the MCP server), so that
// it can work out the note's pages (cut.ts) close to as the editor does. It takes the editor's type sizes, line heights
// and spacing (theme.css), every letter as wide as half its type size (a wide one, as in Chinese, as its whole size),
// and wraps the words as a browser does, at spaces, and anywhere in a word longer than a line. Pictures are as wide as
// the editor draws them, at most the text's width, and as tall as their shape makes them, with words beside one at one
// side of its text; formulas, diagrams and table
// rows of a usual height. Close, not exact: the editor's own measures, where it draws a note, are what it cuts by.
import { BESIDE_WIDTH, type Asset, type ChildBlock, type Doc, type Frame, type Id, type Role, type TableBlock, type TextBlock } from '../schema/doc.js'
import { SHARE_TOTAL } from '../shares.js'
import { shownWords } from '../tie/words.js'
import type { TextLine, TextLines } from './cut.js'

/** A point and a pixel, in 0.01 mm. */
const PT = 2540 / 72
const PX = 2540 / 96

/** A role's type: its size in points, its line height as a share of the size, and the room above and below it in ems. */
interface Type {
  size: number
  line: number
  above: number
  below: number
  /** Room at its left, in 0.01 mm: a list's marker, a quote's bar. */
  left: number
}

const BODY: Type = { size: 11, line: 1.45, above: 0, below: 0.35, left: 0 }
const LIST: Type = { ...BODY, below: 0.15, left: 600 }
const TYPES: Record<Role, Type> = {
  p: BODY,
  h1: { size: 20, line: 1.2, above: 0.2, below: 0.45, left: 0 },
  h2: { size: 15, line: 1.25, above: 0.3, below: 0.35, left: 0 },
  h3: { size: 12.5, line: 1.45, above: 0.3, below: 0.25, left: 0 },
  li: LIST,
  oli: LIST,
  todo: LIST,
  quote: { ...BODY, left: 480 },
}
/** The sizes a block's style may set, in points: they win over its role's. */
const SIZES = { s: 9, m: 11, l: 14, xl: 18 } as const
/** Each step of a block's indent, in 0.01 mm. */
const INDENT = 600

/** The room above and below a picture, a formula or a diagram in a text, and a table, in ems of the body's size. */
const FIGURE_ROOM = 0.4
/** The room between a picture at one side of a text and the words beside it. */
const BESIDE_ROOM = 400
/** The paragraphs with a mark or a bar at their left. */
const MARKED: ReadonlySet<string> = new Set(['li', 'oli', 'todo', 'quote'])
const TABLE_ROOM = 0.5
/** A formula's box, with its room inside; a diagram's, and a picture's whose size is not known. */
const MATH_HEIGHT = 1200
const DIAGRAM_HEIGHT = 6000
const PICTURE_HEIGHT = 6000
/** A caption: its type, and the room above it. */
const CAPTION: Type = { size: 9.5, line: 1.35, above: 0, below: 0, left: 0 }
const CAPTION_ROOM = 150
/** A table cell's room: above and below its words with the line between rows, and at its two sides. */
const CELL_ROOM = 230
const CELL_SIDES = 300

/** Letters wide as a whole em: the wide scripts of East Asia, and emoji. */
const WIDE = /[\u{1100}-\u{115f}\u{2e80}-\u{a4cf}\u{ac00}-\u{d7a3}\u{f900}-\u{faff}\u{fe30}-\u{fe4f}\u{ff00}-\u{ff60}\u{ffe0}-\u{ffe6}\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u

/** The words of inline Markdown as they are drawn, near enough: links and pictures as their words, without the marks. */
function wordsOf(md: string): string {
  return md
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/<[^>]*>/gu, '')
    .replace(/\\(.)/gu, '$1')
    .replace(/[*_~`]+/gu, '')
}

/** How wide words are, in half ems. */
export function widthOf(word: string): number {
  let width = 0
  for (const letter of word) width += WIDE.test(letter) ? 2 : 1
  return width
}

/**
 * The letter each line begins with, for words wrapped at spaces into lines `room` half ems wide (each line its own, by
 * its number, beside a picture), each line break starting a line, and a word longer than a line cut where the line is full.
 */
export function lineStarts(words: string, room: number | ((line: number) => number)): number[] {
  const starts: number[] = []
  const holds = (): number => Math.max(1, Math.floor(typeof room === 'number' ? room : room(starts.length - 1)))
  let at = 0
  for (const run of words.split('\n')) {
    starts.push(at)
    let used = 0
    for (const word of run.split(' ')) {
      let width = widthOf(word)
      const gap = used > 0 ? 1 : 0
      if (used + gap + width <= holds()) used += gap + width
      else {
        if (used > 0) starts.push(at)
        for (let from = at, full = holds(); width > full; full = holds()) {
          from = letterAfter(words, from, full)
          width -= full
          starts.push(from)
        }
        used = width
      }
      at += word.length + 1
    }
  }
  return starts
}

/** The letter `width` half ems after letter `from`. */
function letterAfter(words: string, from: number, width: number): number {
  let used = 0
  let at = from
  for (const letter of words.slice(from, from + width * 2)) {
    if (used >= width) break
    used += widthOf(letter)
    at += letter.length
  }
  return at
}

/** How many lines words take (lineStarts). */
export function lineCount(words: string, room: number | ((line: number) => number)): number {
  return lineStarts(words, room).length
}

/** One line of a block, as the room above it (a caption's, below its picture) and its height. */
interface Piece {
  gap: number
  height: number
}

/** `count` lines `height` tall, one below another, the first `gap` below what comes before. */
function lines(count: number, height: number, gap = 0): Piece[] {
  return Array.from({ length: count }, (_, i) => ({ gap: i === 0 ? gap : 0, height }))
}

/** A caption's lines under a picture or a table `width` wide, or none when it has no words. */
function captionOf(words: string, width: number): Piece[] {
  if (words.length === 0) return []
  const em = CAPTION.size * PT
  return lines(lineCount(words, width / (em / 2)), em * CAPTION.line, CAPTION_ROOM)
}

/** A text block's type: its role's, at its style's size when it sets one. */
function typeOf(block: TextBlock): Type {
  const type = TYPES[block.role]
  const size = block.style?.size
  return size === undefined ? type : { ...type, size: SIZES[size] }
}

/** How a paragraph's words are set in a text `width` wide: where they begin, how wide half an em is, and how many a line holds. */
export function typeAt(block: TextBlock, width: number): { left: number; half: number; room: number } {
  const type = typeOf(block)
  const left = block.indent * INDENT + type.left
  const half = (type.size * PT) / 2
  return { left, half, room: (width - left) / half }
}

/** A picture's size in a text `width` wide, as the editor draws it: its share of the text, or its own size at most as wide. */
export function pictureSize(picture: { width?: number | undefined; wrap?: string | undefined }, asset: Asset | undefined, width: number): { w: number; h: number } {
  const most = (width * (picture.width ?? (picture.wrap === undefined ? SHARE_TOTAL : BESIDE_WIDTH))) / SHARE_TOTAL
  if (!asset?.w || !asset.h) return { w: most, h: PICTURE_HEIGHT }
  const w = picture.width === undefined ? Math.min(most, asset.w * PX) : most
  return { w, h: (w * asset.h) / asset.w }
}

/** A picture at one side of its text: how much of the text's width it takes, the room beside it included, and down to where. */
interface AtSide {
  side: 'left' | 'right'
  across: number
  foot: number
}

/** How the words of a paragraph beside a picture are set: the letter each line begins with, and how far across it begins. */
export interface SetBeside {
  starts: number[]
  left: number[]
}

/** How wide each column of a table needs to be for its words on one line. */
export function columnNeeds(table: TableBlock): number[] {
  const half = (BODY.size * PT) / 2
  return (table.rows[0] ?? []).map((_, c) => Math.max(...table.rows.map((row) => widthOf(wordsOf(row[c] ?? '')) * half + CELL_SIDES)))
}

/** How tall each row of a table is in a text `width` wide: its tallest cell's lines, and the room about them. */
export function rowHeights(table: TableBlock, width: number): number[] {
  const line = BODY.size * PT * BODY.line
  const half = (BODY.size * PT) / 2
  const across = (width * (table.width ?? 1000)) / 1000
  const columns = table.rows[0]?.length ?? 1
  return table.rows.map((row, r) => {
    let most = 1
    row.forEach((cell, i) => {
      const share = table.cols?.[i] ?? 1000 / columns
      most = Math.max(most, lineCount(wordsOf(cell), ((across * share) / 1000 - CELL_SIDES) / half))
    })
    return Math.max(most * line + CELL_ROOM, table.heights?.[r] ?? 0)
  })
}

/**
 * A text box's lines, estimated: each block's from the top of the box, the room between two blocks the larger of the
 * room below the one and above the other, as a browser gives it. Room a block keeps above it is drawn as a gap of its
 * own between the two, so there the three are added: the room below the one, the gap, the room above the other. Words
 * after a picture at one side of the text go beside it down to its foot; what is no words begins below it.
 */
function estimate(doc: Doc, frame: Frame): Estimated {
  const out: TextLine[] = []
  const beside = new Map<Id, SetBeside>()
  let sides: AtSide[] = []
  const figure = FIGURE_ROOM * BODY.size * PT
  const table = TABLE_ROOM * BODY.size * PT
  const width = frame.w
  // Where the last block ended, and the room below it, unrounded: each line is rounded alone, so that none drifts.
  let y = 0
  let below = 0
  const from = (block: ChildBlock, above: number): number => y + (block.above ? below + block.above + above : Math.max(below, above))
  const put = (block: ChildBlock, top: number, pieces: readonly Piece[]): number => {
    let at = top
    for (const piece of pieces) {
      at += piece.gap
      out.push({ block: block.id, top: Math.round(at), bottom: Math.round(at + piece.height) })
      at += piece.height
    }
    return at
  }
  const place = (block: ChildBlock, above: number, after: number, pieces: readonly Piece[], top = Math.max(from(block, above), ...sides.map((one) => one.foot))): void => {
    y = put(block, top, pieces)
    below = after
  }
  /** How much of the text's width the pictures at one side take at a height. */
  const taken = (side: AtSide['side'], at: number): number => sides.reduce((most, one) => (one.side === side && one.foot > at ? Math.max(most, one.across) : most), 0)
  for (const id of frame.kids) {
    const block = doc.block.get(id)
    if (!block || !('parent' in block)) continue
    if (block.type === 'text') {
      const type = typeOf(block)
      const em = type.size * PT
      const top = from(block, type.above * em)
      sides = sides.filter((one) => one.foot > top)
      const { left, half, room } = typeAt(block, width)
      let count: number
      if (sides.length === 0) count = lineCount(shownWords(block), room)
      else {
        // Beside a picture down to its foot; a line with a mark or a bar at its left keeps it, all of it beside.
        const at = (line: number): number => top + (MARKED.has(block.role) && taken('left', top) > 0 ? 0 : line * em * type.line)
        const starts = lineStarts(shownWords(block), (line) => room - (taken('left', at(line)) + taken('right', at(line))) / half)
        beside.set(id, { starts, left: starts.map((_, line) => left + taken('left', at(line))) })
        count = starts.length
      }
      place(block, 0, type.below * em, lines(count, em * type.line), top)
    } else if (block.type === 'image') {
      const size = pictureSize(block, doc.asset[block.asset], width)
      const pieces = [{ gap: 0, height: size.h }, ...captionOf(wordsOf(block.caption ?? ''), block.wrap === undefined ? width : size.w)]
      if (block.wrap === undefined) place(block, figure, figure, pieces)
      else {
        // At one side: below the last on that side, and below one across from it that leaves it too little room.
        if (block.above) {
          y += below + block.above
          below = 0
        }
        const side = block.wrap
        const across = size.w + BESIDE_ROOM
        const top = Math.max(y + below, ...sides.filter((one) => one.side === side || one.across + across > width).map((one) => one.foot)) + figure
        sides.push({ side, across, foot: put(block, top, pieces) + figure })
      }
    } else if (block.type === 'math' || block.type === 'diagram') {
      place(block, figure, figure, [{ gap: 0, height: block.type === 'math' ? MATH_HEIGHT : DIAGRAM_HEIGHT }])
    } else if (block.type === 'table') {
      place(block, table, table, [...rowHeights(block, width).map((height) => ({ gap: 0, height })), ...captionOf(wordsOf(block.caption ?? ''), width)])
    }
  }
  return { lines: out, beside }
}

/** A text box's lines, estimated, and how the words of its paragraphs beside pictures are set. */
export interface Estimated {
  lines: TextLine[]
  beside: ReadonlyMap<Id, SetBeside>
}

/** A note's text boxes, estimated from their words, each once. */
export function estimated(doc: Doc): (frame: Frame) => Estimated {
  const made = new Map<Frame, Estimated>()
  return (frame) => {
    let text = made.get(frame)
    if (!text) {
      text = estimate(doc, frame)
      made.set(frame, text)
    }
    return text
  }
}

/** The lines of a note's text boxes, estimated from their words: for working out its pages where nothing draws it. */
export function estimatedLines(doc: Doc): TextLines {
  const texts = estimated(doc)
  return (frame) => texts(frame).lines
}
