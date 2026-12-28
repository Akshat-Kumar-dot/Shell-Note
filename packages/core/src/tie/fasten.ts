// What a thing put down or moved in a note is fastened to (its `tie`), decided by where it lies and never by
// what it is: over words, to the first word it covers; beside a line, to that line; between two paragraphs, or close
// under the last, to the paragraph above it. Above the first words, well below the last or far to the side, the sheet is
// open paper: a thing there is fastened to nothing and stays where it was put.
//
// Things close to each other (within the 15 mm at which strokes join into one block) are one drawing: it hangs, whole, on
// what its topmost piece would, so that no change of the words ever pulls it apart. What lies over words is no part of
// that: each circle and underline goes with its own word. A text box is fastened by its top, and is no part of a
// drawing either; nor is a picture behind the text, whatever is written over it, and it is fastened by the line it lies
// at, so that the words run on over it as they are typed.
//
// On a note's pages only what lies over words is fastened; the rest of a page is paper, and what is put there stays
// there. So does a picture behind the text: the words lie over it.
import { longPageOf, sizedPage, tieOf, type Block, type Doc, type Frame, type FreeBlock, type Id, type InkBlock, type SizedPage, type Stroke, type Tie } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import type { Box } from '../ink/geometry.js'
import { JOIN_GAP } from '../ink/group.js'
import { inkBox, strokeBox } from '../ink/hit.js'
import { textsOn } from '../pages/run.js'
import { sameTie } from './carry.js'
import { tieProblem, tiesOn } from './check.js'
import { anchorOf, type WordPlaces } from './place.js'
import { shownWords, wordAt } from './words.js'

/** A word where it lies: the letter it begins with, and its box on its line, from its text box's top left corner. */
export interface WordBox {
  char: number
  left: number
  right: number
  top: number
  bottom: number
}

/** A block of a text where it lies, from the top of its text box: its first line's top and its last line's foot. */
export interface BlockSpan {
  id: Id
  top: number
  bottom: number
}

/** A note's words where they lie, with what a thing put down needs to find those it lies at. */
export interface TextWords extends WordPlaces {
  /** The blocks of a text that reach into the band from `top` to `bottom` of its box, in order, after the last one that ends above it. */
  band(text: Frame, top: number, bottom: number): BlockSpan[]
  /** The words of a paragraph, line by line; none for a block with no words of its own. */
  words(block: Id): WordBox[]
  /** How far down the text's words reach. */
  foot(text: Frame): number
}

/** The things a person puts on a page and moves about, a text box apart: the pieces of a drawing. A picture told to stay in its place is none. */
type Piece = Exclude<FreeBlock, { type: 'frame' | 'node' | 'area' | 'break' }>
const isPiece = (block: Block | undefined): block is Piece => block !== undefined && 'page' in block && (block.type === 'ink' || (block.type === 'image' && !block.fixed) || block.type === 'math' || block.type === 'diagram')

/** A picture that lies behind the text: fastened by itself, and part of no drawing. */
const isBehind = (block: Block | undefined): boolean => block?.type === 'image' && 'page' in block && block.behind === true

/** How far under a line's words something still lies on them, as part of the line's height: an underline does. */
const UNDER = 1 / 3
/** How far to the side of a text something still lies beside its lines: 50 mm. */
const BESIDE = 5000
/** The band of a text box that says where it lies: its first line, about. */
const HEAD = 600

/** Where something lies on the page. */
const boxOf = (block: Box): Box => ({ x: block.x, y: block.y, w: block.w, h: block.h })
const overlap = (a0: number, a1: number, b0: number, b1: number): number => Math.min(a1, b1) - Math.max(a0, b0)
/** How far apart two boxes lie, across and down: 0 where they touch. */
const apart = (a: Box, b: Box): number => Math.max(0, -overlap(a.x, a.x + a.w, b.x, b.x + b.w), -overlap(a.y, a.y + a.h, b.y, b.y + b.h))

/** What something hangs on: a fastening without how far it lies from there. */
type Hold = Pick<Tie, 'text' | 'at' | 'char' | 'word'>
const sameHold = (a: Hold, b: Hold): boolean => a.text === b.text && a.at === b.at && a.char === b.char && a.word === b.word

/** A text's word it hangs on, by the letter it begins with. */
function onWord(doc: Doc, text: Id, at: 'over' | 'beside', char: number | undefined): Hold {
  if (char === undefined) return { text, at }
  const word = wordAt(shownWords(doc.block.get(text)), char)
  return { text, at, char, ...(word === undefined ? {} : { word }) }
}

/** A word of a text, and the paragraph it is in. */
interface WordIn {
  id: Id
  word: WordBox
}

/**
 * The word a thing in `box` lies over, in a text's own measure: it lies level with lines of the text for at least half
 * its height, and covers words there. The line is the first it covers half of, or the one it covers most of; the word,
 * the first on that line it covers half of, or the one it covers most of: so a circle that laps into the line above,
 * or over the end of the word before, is on the word it goes round.
 */
function wordUnder(words: TextWords, text: Frame, box: Box): WordIn | undefined {
  const reach = (word: WordBox): number => word.bottom + (word.bottom - word.top) * UNDER
  const touches = (word: WordBox, bottom: number): boolean => overlap(box.x, box.x + box.w, word.left, word.right) > 0 && box.y < bottom && box.y + box.h > word.top
  const all = words.band(text, box.y - HEAD, box.y + box.h).flatMap(({ id }) => words.words(id).map((word) => ({ id, word })))
  let touched = all.filter(({ word }) => touches(word, word.bottom))
  // Under the words, touching none: the nearest line above it.
  if (touched.length === 0) touched = all.filter(({ word }) => touches(word, reach(word)))
  if (touched.length === 0) return undefined
  const lines: { top: number; bottom: number; words: typeof touched }[] = []
  for (const one of touched) {
    const line = lines.at(-1)
    if (line && line.top === one.word.top && line.words[0]!.id === one.id) line.words.push(one)
    else lines.push({ top: one.word.top, bottom: one.word.bottom, words: [one] })
  }
  const last = lines.at(-1)!
  if (overlap(box.y, box.y + box.h, lines[0]!.top, last.bottom + (last.bottom - last.top) * UNDER) * 2 < box.h) return undefined
  const covered = (line: { top: number; bottom: number }): number => overlap(box.y, box.y + box.h, line.top, line.bottom)
  const line = lines.find((one) => covered(one) * 2 >= one.bottom - one.top) ?? lines.reduce((best, one) => (covered(one) > covered(best) ? one : best))
  const across = ({ word }: (typeof touched)[number]): number => overlap(box.x, box.x + box.w, word.left, word.right)
  return line.words.find((one) => across(one) * 2 >= one.word.right - one.word.left) ?? line.words.reduce((best, one) => (across(one) > across(best) ? one : best))
}

/** What a thing in `box` hangs on by the word it lies over, in a text's own measure. */
function overWord(doc: Doc, words: TextWords, text: Frame, box: Box): Hold | undefined {
  const on = wordUnder(words, text, box)
  return on && onWord(doc, on.id, 'over', on.word.char)
}

/** The line, or the paragraph above it, that something in `box` lies beside or under, in a text's own measure. */
function atLine(doc: Doc, words: TextWords, text: Frame, box: Box): Hold | undefined {
  const foot = words.foot(text)
  const aside = -overlap(box.x, box.x + box.w, 0, text.w)
  if (box.y >= foot) {
    const last = text.kids.at(-1)
    return last === undefined || box.y - foot > JOIN_GAP || aside > JOIN_GAP ? undefined : { text: last, at: 'below' }
  }
  if (aside > BESIDE) return undefined
  let above: Id | undefined
  for (const block of words.band(text, box.y, box.y + Math.max(1, box.h))) {
    if (block.bottom <= box.y) {
      above = block.id
      continue
    }
    if (block.top >= box.y + Math.max(1, box.h)) break
    const own = words.words(block.id)
    if (own.length === 0) return onWord(doc, block.id, 'beside', doc.block.get(block.id)?.type === 'text' ? 0 : undefined)
    // The first line it is level with, for half of the line's height or of its own.
    let line = own[0]!
    for (const word of own) {
      if (word.top <= line.top) continue
      if (overlap(box.y, box.y + box.h, line.top, line.bottom) * 2 >= Math.min(box.h, line.bottom - line.top) && box.y < line.bottom) break
      line = word
    }
    return onWord(doc, block.id, 'beside', line.char)
  }
  return above === undefined ? undefined : { text: above, at: 'below' }
}

/**
 * The texts of the page a thing may be fastened to. For a text box, those that begin above it, or level with it on its
 * left, and are not fastened, in the end, to it: so of two side by side the second goes with the first, never each with
 * the other.
 */
function textsFor(blocks: { get(id: Id): Block | undefined }, page: SizedPage, thing: Id): Frame[] {
  const at = blocks.get(thing) as FreeBlock
  return page.free.flatMap((id) => {
    const block = blocks.get(id)
    if (block?.type !== 'frame' || id === thing || block.kids.length === 0) return []
    if (at.type !== 'frame') return [block]
    if (block.y > at.y || (block.y === at.y && block.x >= at.x)) return []
    return tieProblem(at, { text: block.kids[0]!, at: 'below', dx: 0, dy: 0 }, blocks, 'all') ? [] : [block]
  })
}

/** A box on the page in a text's own measure, `down` how far down it that page begins. */
const inText = (text: Frame, box: Box, down = 0): Box => ({ x: box.x - text.x, y: box.y + down - text.y, w: box.w, h: box.h })

/**
 * The texts with words on a page, back to front, each with how far down its own measure the page begins: 0, but for a
 * text that runs on to it from a page before.
 */
export function textsAt(doc: Doc, id: Id): { text: Frame; down: number }[] {
  const page = sizedPage(doc.page[id])
  if (!page) return []
  return textsOn(doc, id).flatMap(({ frame }) => (frame.kids.length === 0 ? [] : [{ text: frame, down: frame.page === id ? 0 : (doc.pages.indexOf(id) - doc.pages.indexOf(frame.page)) * page.h }]))
}

/**
 * Whether a stroke just drawn on `block`'s page is a mark on a word of its own, and so begins a drawing of its own though
 * it came right after that block's last stroke: it covers at least half of a word, begins and ends at that word's line,
 * and lies on no line of words the block or its last stroke lies on. Written on beside the last stroke, level with it, it
 * goes on from it. So each underline and circle goes with its own word, and a handwritten word stays one, dots and
 * crossings too, as does an arrow from a word to a note beside it. Told by where it lies alone.
 */
export function marksOwnWord(doc: Doc, words: TextWords, block: InkBlock, stroke: Stroke): boolean {
  const box = strokeBox(stroke)
  const before = block.strokes.at(-1)
  if (!before) return false
  const inBlock = strokeBox(before)
  const last: Box = { ...inBlock, x: inBlock.x + block.x, y: inBlock.y + block.y }
  if (overlap(box.y, box.y + box.h, last.y, last.y + last.h) * 2 >= Math.min(box.h, last.h)) return false
  const texts = textsAt(doc, block.page).reverse()
  const under = (one: Box): (WordIn & { x: number }) | undefined => {
    for (const { text, down } of texts) {
      const on = wordUnder(words, text, inText(text, one, down))
      if (on) return { ...on, x: text.x }
    }
    return undefined
  }
  const on = under(box)
  if (!on) return false
  const { left, right, top, bottom } = on.word
  if (overlap(box.x - on.x, box.x - on.x + box.w, left, right) * 2 < right - left) return false
  if (Math.abs(stroke.pts[1]! - stroke.pts.at(-2)!) > bottom - top) return false
  return ![last, inkBox(block)].some((one) => {
    const there = under(one)
    return there?.id === on.id && there.word.top === top
  })
}

/** What a thing in `box` hangs on: the words it lies over, or else the nearest text it lies beside or close under. */
function holdFor(doc: Doc, words: TextWords, texts: readonly Frame[], box: Box, over: boolean): Hold | undefined {
  if (over) {
    // The text on top first, as it is what shows there.
    for (const text of [...texts].reverse()) {
      const hold = overWord(doc, words, text, inText(text, box))
      if (hold) return hold
    }
  }
  let best: { hold: Hold; far: number } | undefined
  for (const text of texts) {
    const own = inText(text, box)
    if (own.y + Math.max(1, own.h) <= 0) continue
    const hold = atLine(doc, words, text, own)
    if (!hold) continue
    const far = Math.max(0, -overlap(own.x, own.x + own.w, 0, text.w)) + (own.y >= words.foot(text) ? own.y - words.foot(text) : 0)
    if (!best || far < best.far) best = { hold, far }
  }
  return best?.hold
}

/** The pieces of the page near one another, to find those within 15 mm of one quickly: by the squares of the page they lie in. */
class Nearby {
  private readonly squares = new Map<string, Id[]>()

  constructor(private readonly boxes: ReadonlyMap<Id, Box>) {
    for (const [id, box] of boxes) this.over(box, (key) => void (this.squares.get(key)?.push(id) ?? this.squares.set(key, [id])))
  }

  private over(box: Box, each: (key: string) => void): void {
    const size = 2 * JOIN_GAP
    for (let x = Math.floor(box.x / size); x <= Math.floor((box.x + box.w) / size); x++) for (let y = Math.floor(box.y / size); y <= Math.floor((box.y + box.h) / size); y++) each(`${x},${y}`)
  }

  /** The drawing `id` is a piece of: it, what lies within 15 mm of it, and so on. */
  drawing(id: Id): Id[] {
    const all = [id]
    const seen = new Set(all)
    for (const one of all) {
      const box = this.boxes.get(one)!
      this.over({ x: box.x - JOIN_GAP, y: box.y - JOIN_GAP, w: box.w + 2 * JOIN_GAP, h: box.h + 2 * JOIN_GAP }, (key) => {
        for (const other of this.squares.get(key) ?? []) {
          if (seen.has(other) || apart(box, this.boxes.get(other)!) > JOIN_GAP) continue
          seen.add(other)
          all.push(other)
        }
      })
    }
    return all
  }
}

/**
 * The drawings of a note's long page: asked for a thing, what it moves as one with, by the name of one of them. A
 * drawing is the pieces within 15 mm of each other, and so on; a text box, a page break and what lies over words are
 * each by themselves. `was` gives how far down some things lay before they went with their words: what is one drawing is
 * told by how it lay then.
 */
export function drawingsOf(doc: Doc, was: ReadonlyMap<Id, number> = new Map()): (id: Id) => Id {
  const pieces = new Map<Id, Box>()
  for (const id of longPageOf(doc)?.free ?? []) {
    const block = doc.block.get(id)
    if (isPiece(block) && !isBehind(block) && tieOf(block)?.at !== 'over') pieces.set(id, { ...boxOf(block), y: was.get(id) ?? block.y })
  }
  let nearby: Nearby | undefined
  const names = new Map<Id, Id>()
  return (id) => {
    if (!pieces.has(id)) return id
    if (!names.has(id)) for (const one of (nearby ??= new Nearby(pieces)).drawing(id)) names.set(one, id)
    return names.get(id)!
  }
}

/** Whether anything in a note may be fastened to words: on its long page or its pages, unless it is a sketch. */
export function mayFasten(doc: Doc): boolean {
  return doc.kind !== 'sketch' && tiesOn(doc.page[doc.pages[0]!]) !== undefined
}

/** fastenOps on a note's pages: each thing by itself, to the word it lies over, or to nothing. */
function overOps(doc: Doc, words: TextWords, things: Iterable<Id>): Op[] {
  const ops: Op[] = []
  const texts = new Map<Id, ReturnType<typeof textsAt>>()
  for (const id of new Set(things)) {
    const block = doc.block.get(id)
    if (!isPiece(block)) continue
    if (!texts.has(block.page)) texts.set(block.page, textsAt(doc, block.page).reverse())
    let tie: Tie | undefined
    const now = tieOf(block)
    for (const { text, down } of isBehind(block) ? [] : texts.get(block.page)!) {
      const box = inText(text, boxOf(block), down)
      const hold = overWord(doc, words, text, box)
      const anchor = hold && anchorOf({ ...hold, dx: 0, dy: 0 }, words)
      if (!anchor) continue
      // Held as before, it lies as far from there as it did.
      tie = now && sameHold(hold, now) ? now : { ...hold, dx: Math.round(box.x - anchor.x), dy: Math.round(box.y - anchor.y) }
      break
    }
    if (!sameTie(now, tie)) ops.push({ op: 'update', id, set: { tie: tie ?? null } })
  }
  return ops
}

/**
 * The operations that fasten these things, just put down or changed, and the rest of the drawings they are pieces of, to
 * the words they lie at: for each whose fastening changes, its new one. A sketch is a drawing through and through, and
 * nothing in it is fastened; nor is anything on a board. Things lie where the note says (their places worked out first),
 * and `words` says where the words are.
 */
export function fastenOps(doc: Doc, words: TextWords, things: Iterable<Id>): Op[] {
  if (!mayFasten(doc)) return []
  const page = longPageOf(doc)
  if (!page) return overOps(doc, words, things)
  const texts = page.free.some((id) => doc.block.get(id)?.type === 'frame')
  const ops: Op[] = []
  // Text boxes fastened here already count for the next one: none ever goes round.
  const boxed = new Map<Id, Block>()
  const blocks = { get: (id: Id): Block | undefined => boxed.get(id) ?? doc.block.get(id) }
  const fasten = (block: FreeBlock, hold: Hold | undefined): void => {
    const now = tieOf(block)
    // Held as before, it lies as far from there as it did.
    if (hold && now && sameHold(hold, now)) return
    const text = hold && doc.block.get(hold.text)
    const box = text && 'parent' in text ? (doc.block.get(text.parent) as Frame) : undefined
    const anchor = hold && box ? anchorOf({ ...hold, dx: 0, dy: 0 }, words) : undefined
    const tie = anchor && box ? { ...hold!, dx: Math.round(block.x - box.x - anchor.x), dy: Math.round(block.y - box.y - anchor.y) } : undefined
    if (sameTie(now, tie)) return
    ops.push({ op: 'update', id: block.id, set: { tie: tie ?? null } })
    if (block.type === 'frame') boxed.set(block.id, { ...block, ...(tie ? { tie } : {}) })
  }

  let pieces: Map<Id, Box> | undefined
  let nearby: Nearby | undefined
  const over = new Map<Id, Hold | undefined>()
  /** What a piece lies over, worked out for those of the page as they are asked for. */
  const overOf = (piece: Piece): Hold | undefined => {
    if (!over.has(piece.id)) {
      const box = boxOf(piece)
      let hold: Hold | undefined
      for (const text of texts ? [...textsFor(blocks, page, piece.id)].reverse() : []) if ((hold = overWord(doc, words, text, inText(text, box)))) break
      over.set(piece.id, hold)
    }
    return over.get(piece.id)
  }

  const done = new Set<Id>()
  for (const id of things) {
    const block = doc.block.get(id)
    if (done.has(id) || !block || !('page' in block) || block.page !== page.id) continue
    done.add(id)
    if (block.type === 'frame') {
      fasten(block, holdFor(doc, words, textsFor(blocks, page, id), { x: block.x, y: block.y, w: block.w, h: Math.min(block.h, HEAD) }, false))
      continue
    }
    if (!isPiece(block)) continue
    const on = overOf(block)
    if (on) {
      fasten(block, on)
      continue
    }
    if (!pieces) {
      pieces = new Map()
      for (const other of page.free) {
        const piece = doc.block.get(other)
        // A piece over words is on its own word, not one of a drawing's.
        if (isPiece(piece) && !isBehind(piece) && (piece.id === id || (tieOf(piece) ? tieOf(piece)!.at !== 'over' : !overOf(piece)))) pieces.set(other, boxOf(piece))
      }
      nearby = new Nearby(pieces)
    }
    const drawing = pieces.has(id) ? nearby!.drawing(id) : [id]
    const top = drawing.reduce((best, one) => {
      const a = pieces!.get(one) ?? boxOf(block)
      const b = pieces!.get(best) ?? boxOf(block)
      return a.y < b.y || (a.y === b.y && (a.x < b.x || (a.x === b.x && one < best))) ? one : best
    })
    let hold = texts ? holdFor(doc, words, textsFor(blocks, page, top), pieces.get(top) ?? boxOf(block), false) : undefined
    // Under a paragraph's foot, a picture behind the text would go down before the words typed there.
    if (hold?.at === 'below' && isBehind(block)) hold = onWord(doc, hold.text, 'beside', doc.block.get(hold.text)?.type === 'text' ? 0 : undefined)
    for (const one of drawing) {
      done.add(one)
      fasten(doc.block.get(one) as FreeBlock, hold)
    }
  }
  return ops
}
