// The pages of a note that is one long page (version 8), worked out whenever they are wanted (the pages view, printing,
// the AI's page numbers) and never stored. The long page is cut into pages from the top down: each takes as much of it
// as its writing area holds, the first from the top of its paper (the long page begins with that page's top margin),
// each after it from its top margin, so the margins between two pages come back on paper. A page break ends a page
// where it lies, and the pages from there on are of its paper.
//
// Where a page would end across something, the page rule: a thing placed on the page (handwriting, a picture, a
// formula, a diagram, a video's mark) goes whole to the next page, and all that lies lower goes with it; a text ends the
// page between two of its lines, with at least two lines of a paragraph on each side, and a heading kept with what
// follows it; a formula, picture, diagram or table in a text goes whole, and one taller than a page goes on between its
// lines. Only what is taller than a page is cut, where the page ends; and what a page begins with stays whole on it
// when it fits, even where a text beside it would have the page end higher. Across a page break, what begins the page
// goes whole to the page after the break, and leaves its page blank. So what lay in the margins between two pages of a
// note joined into a long page (join.ts) begins the page below, and what follows on that page comes as much lower.
//
// Where a text's lines lie comes from outside: the editor measures them as it draws, and what never draws a note (the
// MCP server) estimates them from the words (estimate.ts). The same note and the same lines always give the same pages.
import { longPageOf, type BreakBlock, type Doc, type Frame, type Id, type SizedPage } from '../schema/doc.js'
import { MARK_HEIGHT } from './folds.js'
import { bodyOf, isPlacedBlock, marginOf } from './settle.js'

/** One line of a text box, drawn or estimated: the block it is a line of, and where it lies from the top of the box. */
export interface TextLine {
  block: Id
  top: number
  bottom: number
}

/** A text box's lines from its top down, each block's lines together, in the order of the box's blocks. */
export type TextLines = (frame: Frame) => readonly TextLine[]

/** One page of a long page. */
export interface CutPage {
  /** Where its part of the long page begins, and where the next page's begins (on the last page, the foot of all). */
  from: number
  to: number
  /** Where `from` comes on the paper: 0 on the first page, whose top margin is on the long page; else its top margin. */
  top: number
  /** The page's size and style: its paper's, but as wide as what lies on it when the long page is endless across. */
  w: number
  h: number
  bg: SizedPage['bg']
  /** The page break it begins with. */
  break?: Id
}

/** At most this many pages, so that a note that would cut into more (none should) never holds the app. */
export const MOST_PAGES = 10_000

type Paper = Pick<CutPage, 'w' | 'h' | 'bg'>

/** Something on the long page, from its top to its foot. */
interface Span {
  top: number
  bottom: number
}

/** A text box's lines where they lie on the long page, from its first line's top to its last line's foot. */
interface Text extends Span {
  lines: TextLine[]
  /** For each line: the first and the last line of its block. */
  first: number[]
  last: number[]
  /** For each line: whether its block is a paragraph, which a page may end inside; and whether a heading. */
  paragraph: boolean[]
  heading: boolean[]
}

const HEADINGS: ReadonlySet<string> = new Set(['h1', 'h2', 'h3'])

/** The paper of the pages from a break on: its own size and style where it gives them, else the paper before it. */
function paperFrom(before: Paper, mark: BreakBlock): Paper {
  return { w: mark.paper?.w ?? before.w, h: mark.paper?.h ?? before.h, bg: mark.bg ?? before.bg }
}

/** A text box's lines on the long page, or none when it has no line. */
function textOn(doc: Doc, frame: Frame, drawn: readonly TextLine[]): Text | undefined {
  if (drawn.length === 0) return undefined
  const lines = drawn.map((line) => ({ block: line.block, top: frame.y + line.top, bottom: frame.y + line.bottom }))
  const text: Text = { top: lines[0]!.top, bottom: lines.at(-1)!.bottom, lines, first: [], last: [], paragraph: [], heading: [] }
  for (let i = 0; i < lines.length; ) {
    let j = i
    while (j + 1 < lines.length && lines[j + 1]!.block === lines[i]!.block) j++
    const block = doc.block.get(lines[i]!.block)
    const paragraph = block?.type === 'text'
    const heading = paragraph && HEADINGS.has(block.role)
    for (let k = i; k <= j; k++) {
      text.first.push(i)
      text.last.push(j)
      text.paragraph.push(paragraph)
      text.heading.push(heading)
    }
    i = j + 1
  }
  return text
}

/**
 * Where a page that would end at `cut` ends for a text, by the rule: at `cut` when no line of the text is across it,
 * or the text may end a page there; else at the top of the line the next page begins with. Never above `floor`: when
 * the rule would end the page higher, the next page begins with the line the cut is in, or the cut goes through it.
 */
function lineEnd(text: Text, cut: number, floor: number, room: number): number {
  const { lines } = text
  if (text.top >= cut || text.bottom <= cut) return cut
  // The first line not wholly above the cut: the next page begins with it, unless the rule ends the page higher.
  let lo = 0
  let hi = lines.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid]!.bottom <= cut) lo = mid + 1
    else hi = mid
  }
  const line = lines[lo]!
  // A line taller than a page is cut where the page ends.
  if (line.top < cut && line.bottom - line.top > room) return cut
  let first = text.first[lo]!
  let at = lo
  if (text.paragraph[lo]) {
    // At least two lines of a paragraph on each side of the page's end, or all of it on the next page.
    const count = text.last[lo]! - first + 1
    let stay = lo - first
    if (stay > 0 && count - stay < 2) stay = count - 2
    if (stay < 2) stay = 0
    at = first + stay
  } else if (lines[text.last[lo]!]!.bottom - lines[first]!.top <= room) {
    // A formula, picture, diagram or table goes whole; one taller than a page goes on between its lines.
    at = first
  }
  // A heading goes with what follows it.
  while (at === first && first > 0 && text.heading[first - 1] && lines[text.first[first - 1]!]!.top >= floor) {
    first = text.first[first - 1]!
    at = first
  }
  const top = lines[at]!.top
  if (top >= floor) return Math.min(cut, top)
  return line.top >= floor ? Math.min(cut, line.top) : cut
}

/** The index of the page that `y` lies on: the last page beginning at or above it, the first for what lies above all. */
function pageIndexAt(pages: readonly CutPage[], y: number): number {
  let lo = 0
  let hi = pages.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (pages[mid]!.from <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The pages of a note that is one long page, worked out by the page rule. None for any other note: its pages are its own. */
export function cutPages(doc: Doc, lines: TextLines): CutPage[] {
  const long = longPageOf(doc)
  if (!long) return []

  // What lies on the long page: things placed on it, texts and breaks; and the foot of all of it.
  const things: Span[] = []
  const texts: Text[] = []
  const marks: BreakBlock[] = []
  /** What reaches right, for a long page endless across: each thing's or text's right edge, from its top to its foot. */
  const reach: (Span & { right: number })[] = []
  let foot = 0
  for (const id of long.free) {
    const block = doc.block.get(id)
    if (!block || !('page' in block)) continue
    if (block.type === 'break') {
      marks.push(block)
      foot = Math.max(foot, block.y)
    } else if (block.type === 'frame') {
      const text = textOn(doc, block, lines(block))
      if (text) texts.push(text)
      const bottom = Math.max(block.y, text?.bottom ?? block.y)
      foot = Math.max(foot, bottom)
      reach.push({ top: block.y, bottom, right: block.x + block.w })
    } else if (isPlacedBlock(block)) {
      const body = bodyOf(block)
      things.push({ top: body.y, bottom: body.y + body.h })
      foot = Math.max(foot, body.y + body.h)
      reach.push({ top: body.y, bottom: body.y + body.h, right: body.x + body.w })
    }
  }
  for (const clip of doc.clips ?? []) {
    if (clip.page !== long.id) continue
    things.push({ top: clip.y, bottom: clip.y + MARK_HEIGHT })
    foot = Math.max(foot, clip.y + MARK_HEIGHT)
  }
  things.sort((a, b) => a.top - b.top)
  texts.sort((a, b) => a.top - b.top)
  // Breaks from the top down; at one height, in the order they lie on the page.
  marks.sort((a, b) => a.y - b.y)

  // What lies about the page being cut: what begins above the lowest it may end, and ends below where it begins.
  let near: Span[] = []
  let nearTexts: Text[] = []
  let thingsIn = 0
  let textsIn = 0

  /**
   * Where a page that would end at `at` ends by the rule: as high as it must for nothing to lie across its end but
   * what is taller than the next page holds (`room`), and never above `floor`.
   */
  const ending = (at: number, floor: number, room: number): number => {
    let cut = at
    for (;;) {
      let higher = cut
      for (const thing of near) {
        if (thing.top < cut && thing.bottom > cut && thing.top >= floor && thing.bottom - thing.top <= room) higher = Math.min(higher, thing.top)
      }
      for (const text of nearTexts) higher = Math.min(higher, lineEnd(text, cut, floor, room))
      if (higher === cut) return cut
      cut = higher
    }
  }

  const pages: CutPage[] = []
  let paper: Paper = { w: long.w, h: long.h, bg: long.bg }
  let start = 0
  let top = 0
  let begins: Id | undefined
  let next = 0
  while (pages.length < MOST_PAGES) {
    const limit = start + paper.h - marginOf(paper) - top
    const mark = marks[next]
    const ends = mark !== undefined && mark.y <= limit
    const page: Omit<CutPage, 'to'> = { from: start, top, ...paper, ...(begins === undefined ? {} : { break: begins }) }
    if (!ends && limit >= foot) {
      pages.push({ ...page, to: Math.max(start, foot) })
      break
    }
    while (thingsIn < things.length && things[thingsIn]!.top < limit) near.push(things[thingsIn++]!)
    while (textsIn < texts.length && texts[textsIn]!.top < limit) nearTexts.push(texts[textsIn++]!)
    near = near.filter((thing) => thing.bottom > start)
    nearTexts = nearTexts.filter((text) => text.bottom > start)
    const after = ends ? paperFrom(paper, mark) : paper
    // A page with no break to end it takes something, so the pages go on down; and what it begins with, it keeps whole
    // when it fits. A break ends a page that takes nothing, when what begins it lies across the break.
    let floor = start
    if (!ends) {
      floor = start + 1
      for (const thing of near) if (thing.top <= start && thing.bottom <= limit) floor = Math.max(floor, thing.bottom)
    }
    // A break above where the page begins (above the long page's top) ends it where it begins: a blank page.
    const cut = ending(ends ? Math.max(start, mark.y) : limit, floor, after.h - 2 * marginOf(after))
    pages.push({ ...page, to: cut })
    if (ends) next++
    start = cut
    top = marginOf(after)
    paper = after
    begins = ends ? mark.id : undefined
  }

  if (long.wide) {
    // Endless across: a page is as wide as what lies on it reaches, and its margin.
    for (const { top: from, bottom, right } of reach) {
      const last = pageIndexAt(pages, Math.max(from, bottom - 1))
      for (let i = pageIndexAt(pages, from); i <= last; i++) {
        const page = pages[i]!
        page.w = Math.max(page.w, right + marginOf(page))
      }
    }
  }
  return pages
}

/**
 * The page each block of a long note lies on, counted from 1, as `pages` were cut: a break's is the page it begins, a
 * block in a text the page its first line is on, any other block's the page its top is on. A block in a text with no
 * line of its own is on the page of the block before it, or of its text.
 */
export function pageNumbers(doc: Doc, pages: readonly CutPage[], lines: TextLines): Map<Id, number> {
  const out = new Map<Id, number>()
  const long = longPageOf(doc)
  if (!long || pages.length === 0) return out
  const at = (y: number): number => pageIndexAt(pages, y) + 1
  pages.forEach((page, i) => {
    if (page.break !== undefined) out.set(page.break, i + 1)
  })
  for (const id of long.free) {
    const block = doc.block.get(id)
    if (!block || !('page' in block) || out.has(id)) continue
    if (block.type !== 'frame') {
      out.set(id, at(bodyOf(block).y))
      continue
    }
    let now = at(block.y)
    out.set(id, now)
    const tops = new Map<Id, number>()
    for (const line of lines(block)) if (!tops.has(line.block)) tops.set(line.block, line.top)
    for (const kid of block.kids) {
      const lineTop = tops.get(kid)
      if (lineTop !== undefined) now = at(block.y + lineTop)
      out.set(kid, now)
    }
  }
  return out
}
