// The pages of a note that is one long page (version 8), worked out whenever they are wanted (the pages view, printing,
// the AI's page numbers) and never stored. The long page is cut into pages from the top down: each takes as much of it
// as its writing area holds, the first from the top of its paper (the long page begins with that page's top margin),
// each after it from its top margin, so the margins between two pages come back on paper. A page break ends a page
// where it lies, and the pages from there on are of its paper.
//
// Where a page would end across something, the page rule: a thing placed on the page (a picture, a formula, a diagram,
// a video's mark) goes whole to the next page, and all that lies lower goes with it; a text ends the page between two
// of its lines, with at least two lines of a paragraph on each side, and a heading kept with what follows it; a formula,
// picture, diagram or table in a text goes whole, a picture with words beside it with the lines beside it, and one
// taller than a page goes on between its lines. Handwriting is
// judged a whole line at a time, the line being what lies level with it: a line most of which is on the page stays on
// it, what hangs below printing in the bottom margin, when it ends above the paper's foot; else the whole line begins
// the next page. So one word's tail across the end no longer moves its line. Only what is taller than a page is cut,
// where the page ends; and what a page begins with stays whole on it when it fits, even where a text beside it would
// have the page end higher. Across a page break, what begins the page goes whole to the page after the break, and
// leaves its page blank. So what lay in the margins between two pages of a note joined into a long page (join.ts)
// begins the page below, and what follows on that page comes as much lower.
//
// The whole note prints at one size: when something lies past the paper's sides, the long page is printed
// smaller, by as much as makes what lies furthest left and right go across the paper, a margin beside each; each page
// then takes as much more of the long page, and everything keeps its place to everything else. What fits across the
// paper but lies past one side is only moved across, never made smaller; nothing is ever made larger.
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

/** Lines of a text no page ends between, line `from` to line `to`: one alone, or a picture's with those beside it. */
export interface LinesTogether {
  top: number
  bottom: number
  from: number
  to: number
}

/**
 * A text's lines as a page may end between them, in their order: each alone, but a picture with words beside it goes
 * from page to page whole, its caption and every line beside it with it.
 */
export function linesTogether(doc: Doc, lines: readonly TextLine[]): LinesTogether[] {
  const beside = (line: TextLine): boolean => {
    const block = doc.block.get(line.block)
    return block?.type === 'image' && 'parent' in block && block.wrap !== undefined
  }
  const out: (LinesTogether & { picture: boolean })[] = []
  lines.forEach((line, i) => {
    const now = { top: line.top, bottom: line.bottom, from: i, to: i, picture: beside(line) }
    // A picture's caption lies under it, not beside it, and is the picture's.
    let caption = now.picture && lines[i - 1]?.block === line.block
    for (let last = out.at(-1); last?.picture && (now.top < last.bottom || caption); last = out.at(-1)) {
      Object.assign(now, { top: Math.min(now.top, last.top), bottom: Math.max(now.bottom, last.bottom), from: last.from, picture: true })
      out.pop()
      caption = false
    }
    out.push(now)
  })
  return out.map(({ top, bottom, from, to }) => ({ top, bottom, from, to }))
}

/** One page of a long page. */
export interface CutPage {
  /** Where its part of the long page begins, and where the next page's begins (on the last page, the foot of all). */
  from: number
  to: number
  /** Where `from` comes on the page, in the long page's units: 0 on the first page, whose top margin is on the long page; else its top margin. */
  top: number
  /** The paper it prints on: its size and style. */
  w: number
  h: number
  bg: SizedPage['bg']
  /**
   * The whole note's fit, the same on every page: the long page printed this much smaller (less than 1), so that what
   * lies furthest left and right goes across the paper, each page taking as much more of it. Left out at full size.
   */
  fit?: number
  /** Where the paper's left edge comes on the long page, when the note is moved across to print. Left out at 0. */
  left?: number
  /** Handwriting printed whole on this page though it reaches past where the page ends: into its bottom margin. */
  over?: Id[]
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

/** A thing placed on the long page: handwriting has its block's id. */
interface Thing extends Span {
  ink?: Id
}

/** A line of handwriting: what lies level with handwriting across a page's end, from the top of all of it to its foot. */
interface InkLine extends Span {
  members: Thing[]
}

/** Something's reach across, for the fit: from its left edge to its right, and the width of the paper it lies on. */
interface Reach {
  left: number
  right: number
  top: number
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
  const lines = linesTogether(doc, drawn).map(({ top, bottom, from }) => ({ block: drawn[from]!.block, top: frame.y + top, bottom: frame.y + bottom }))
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
export function pageIndexAt(pages: readonly CutPage[], y: number): number {
  let lo = 0
  let hi = pages.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (pages[mid]!.from <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * How much smaller the long page prints, and where the paper's left edge comes on it: at full size, where it lies,
 * when nothing lies past the sides of the paper it lies on; else moved across when what lies furthest left and right
 * fits across the paper with a margin beside each, or made smaller until it does.
 */
function fitOf(long: SizedPage, reach: readonly Reach[], paperAt: (y: number) => Paper): { fit: number; left: number } {
  let lo = Number.POSITIVE_INFINITY
  let hi = Number.NEGATIVE_INFINITY
  let outside = false
  for (const one of reach) {
    lo = Math.min(lo, one.left)
    hi = Math.max(hi, one.right)
    if (one.left < 0 || one.right > paperAt(one.top).w) outside = true
  }
  if (!outside) return { fit: 1, left: 0 }
  const margin = marginOf(long)
  const span = hi - lo + 2 * margin
  if (span <= long.w) return { fit: 1, left: lo < 0 ? lo - margin : hi + margin - long.w }
  return { fit: long.w / span, left: lo - margin }
}

/** The pages of a note that is one long page, worked out by the page rule. None for any other note: its pages are its own. */
export function cutPages(doc: Doc, lines: TextLines): CutPage[] {
  const long = longPageOf(doc)
  if (!long) return []

  // What lies on the long page: things placed on it, texts and breaks; and how far across it all reaches.
  const things: Thing[] = []
  const texts: Text[] = []
  const marks: BreakBlock[] = []
  const reach: Reach[] = []
  /** The foot of the texts, an empty one's top. */
  let textsFoot = 0
  for (const id of long.free) {
    const block = doc.block.get(id)
    if (!block || !('page' in block)) continue
    if (block.type === 'break') {
      marks.push(block)
    } else if (block.type === 'frame') {
      const text = textOn(doc, block, lines(block))
      if (text) texts.push(text)
      textsFoot = Math.max(textsFoot, block.y, text?.bottom ?? block.y)
      reach.push({ left: block.x, right: block.x + block.w, top: block.y })
    } else if (isPlacedBlock(block)) {
      const body = bodyOf(block)
      things.push({ top: body.y, bottom: body.y + body.h, ...(block.type === 'ink' ? { ink: id } : {}) })
      reach.push({ left: body.x, right: body.x + body.w, top: body.y })
    }
  }
  for (const clip of doc.clips ?? []) {
    if (clip.page !== long.id) continue
    things.push({ top: clip.y, bottom: clip.y + MARK_HEIGHT })
  }
  things.sort((a, b) => a.top - b.top)
  texts.sort((a, b) => a.top - b.top)
  // Breaks from the top down; at one height, in the order they lie on the page.
  marks.sort((a, b) => a.y - b.y)

  // The paper at a height: the long page's, or the last break's above it that gives its own.
  const papers: { y: number; paper: Paper }[] = []
  let last: Paper = { w: long.w, h: long.h, bg: long.bg }
  for (const mark of marks) {
    last = paperFrom(last, mark)
    papers.push({ y: mark.y, paper: last })
  }
  const paperAt = (y: number): Paper => {
    let found: Paper = { w: long.w, h: long.h, bg: long.bg }
    for (const one of papers) {
      if (one.y > y) break
      found = one.paper
    }
    return found
  }
  const { fit, left } = fitOf(long, reach, paperAt)
  /** How much of the long page a page of this paper takes from top to foot: more when the note prints smaller. */
  const tall = (paper: Paper): number => (fit === 1 ? paper.h : Math.floor(paper.h / fit))

  // The foot of all that is still to go on a page: what the pages so far printed whole is not.
  const done = new Set<Thing>()
  const footOf = (): number => {
    let foot = textsFoot
    for (const mark of marks) foot = Math.max(foot, mark.y)
    for (const thing of things) if (!done.has(thing)) foot = Math.max(foot, thing.bottom)
    return foot
  }
  let foot = footOf()

  // What lies about the page being cut: what begins above the lowest it may end, and ends below where it begins.
  let near: Thing[] = []
  let nearTexts: Text[] = []
  let thingsIn = 0
  let textsIn = 0

  /** The lines of handwriting across `cut`: each across it, with what lies level with it, until nothing more does. */
  const inkLines = (cut: number): InkLine[] => {
    const ink = near.filter((thing) => thing.ink !== undefined)
    const taken = new Set<Thing>()
    const out: InkLine[] = []
    for (const seed of ink) {
      if (taken.has(seed) || seed.top >= cut || seed.bottom <= cut) continue
      const line: InkLine = { top: seed.top, bottom: seed.bottom, members: [seed] }
      taken.add(seed)
      for (let grew = true; grew; ) {
        grew = false
        for (const thing of ink) {
          if (taken.has(thing)) continue
          // Level with the line: as tall again as half of the lower of the two, side by side.
          const overlap = Math.min(line.bottom, thing.bottom) - Math.max(line.top, thing.top)
          if (overlap < 0 || overlap * 2 < Math.min(thing.bottom - thing.top, line.bottom - line.top)) continue
          taken.add(thing)
          line.members.push(thing)
          line.top = Math.min(line.top, thing.top)
          line.bottom = Math.max(line.bottom, thing.bottom)
          grew = true
        }
      }
      out.push(line)
    }
    return out
  }
  /** Whether a line of handwriting across `cut` stays on the page: most of it above, and none of it past the paper's foot. */
  const stays = (line: InkLine, cut: number, paperFoot: number): boolean => (cut - line.top) * 2 >= line.bottom - line.top && line.bottom <= paperFoot

  /**
   * Where a page that would end at `at` ends by the rule: as high as it must for nothing to lie across its end but
   * what is taller than the next page holds (`room`), and handwriting that stays; never above `floor`.
   */
  const ending = (at: number, floor: number, room: number, paperFoot: number): number => {
    let cut = at
    for (;;) {
      let higher = cut
      for (const thing of near) {
        if (thing.ink !== undefined) continue
        if (thing.top < cut && thing.bottom > cut && thing.top >= floor && thing.bottom - thing.top <= room) higher = Math.min(higher, thing.top)
      }
      for (const line of inkLines(cut)) {
        if (!stays(line, cut, paperFoot) && line.top >= floor && line.bottom - line.top <= room) higher = Math.min(higher, line.top)
      }
      for (const text of nearTexts) higher = Math.min(higher, lineEnd(text, cut, floor, room))
      if (higher === cut) return cut
      cut = higher
    }
  }

  const pages: CutPage[] = []
  const scaled = { ...(fit === 1 ? {} : { fit }), ...(left === 0 ? {} : { left }) }
  let paper: Paper = { w: long.w, h: long.h, bg: long.bg }
  let start = 0
  let top = 0
  let begins: Id | undefined
  let next = 0
  while (pages.length < MOST_PAGES) {
    // Nothing left to go on a page but what the pages so far printed whole, and no break to begin one: no page more.
    if (pages.length > 0 && begins === undefined && next >= marks.length && foot <= start) break
    const limit = start + tall(paper) - marginOf(paper) - top
    const mark = marks[next]
    const ends = mark !== undefined && mark.y <= limit
    const page: Omit<CutPage, 'to'> = { from: start, top, ...paper, ...scaled, ...(begins === undefined ? {} : { break: begins }) }
    if (!ends && limit >= foot) {
      pages.push({ ...page, to: Math.max(start, foot) })
      break
    }
    while (thingsIn < things.length && things[thingsIn]!.top < limit) near.push(things[thingsIn++]!)
    while (textsIn < texts.length && texts[textsIn]!.top < limit) nearTexts.push(texts[textsIn++]!)
    near = near.filter((thing) => thing.bottom > start && !done.has(thing))
    nearTexts = nearTexts.filter((text) => text.bottom > start)
    const after = ends ? paperFrom(paper, mark) : paper
    // A page with no break to end it takes something, so the pages go on down; and what it begins with, it keeps whole
    // when it fits. A break ends a page that takes nothing, when what begins it lies across the break.
    let floor = start
    if (!ends) {
      floor = start + 1
      for (const thing of near) if (thing.top <= start && thing.bottom <= limit) floor = Math.max(floor, thing.bottom)
    }
    // Handwriting may stay below where the page ends, down to the paper's foot; never past a break.
    const paperFoot = ends ? Number.NEGATIVE_INFINITY : limit + marginOf(paper)
    // A break above where the page begins (above the long page's top) ends it where it begins: a blank page.
    const cut = ending(ends ? Math.max(start, mark.y) : limit, floor, tall(after) - 2 * marginOf(after), paperFoot)
    // In the order they lie on the long page, from the top down.
    const over = ends ? [] : inkLines(cut).filter((line) => stays(line, cut, paperFoot)).flatMap((line) => line.members)
    over.sort((a, b) => things.indexOf(a) - things.indexOf(b))
    for (const thing of over) done.add(thing)
    if (over.length > 0) foot = footOf()
    pages.push({ ...page, to: cut, ...(over.length > 0 ? { over: over.map((thing) => thing.ink!) } : {}) })
    if (ends) next++
    start = cut
    top = marginOf(after)
    paper = after
    begins = ends ? mark.id : undefined
  }
  return pages
}

/**
 * The page each block of a long note lies on, counted from 1, as `pages` were cut: a break's is the page it begins, a
 * block in a text the page its first line is on, any other block's the page its top is on. A block in a text with no
 * line of its own is on the page of the block before it, or of its text. A picture with words beside it, which stands a
 * little lower than their first line, is on the page of that line.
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
    block.kids.reduceRight<Id | undefined>((next, kid) => {
      const picture = doc.block.get(kid)
      const [own, beside] = [tops.get(kid), next === undefined ? undefined : tops.get(next)]
      if (picture?.type === 'image' && 'parent' in picture && picture.wrap !== undefined && own !== undefined && beside !== undefined) tops.set(kid, Math.min(own, beside))
      return kid
    }, undefined)
    for (const kid of block.kids) {
      const lineTop = tops.get(kid)
      if (lineTop !== undefined) now = at(block.y + lineTop)
      out.set(kid, now)
    }
  }
  return out
}
