// Where the things fastened to a text's words lie (a block's `tie`): as far from the word, the line or the paragraph as
// when they were put there, wherever that is now. Where the words are comes from outside, as a text's lines do for its
// pages (pages/cut.ts): the editor says where it drew them; what never draws a note (the MCP server) estimates it from
// the words. So a tick beside a line is beside that line on every device, though their fonts differ. A thing's place on
// the page (x and y) is what a device last worked out from this: it is written in the note so that everything that reads
// where things lie finds it there, and it is no change to the note.
import type { TextLine } from '../pages/cut.js'
import { estimated, lineStarts, typeAt, widthOf } from '../pages/estimate.js'
import { longPageOf, tieOf, type Block, type Doc, type Frame, type Id, type Tie } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import type { BlockSpan, TextWords } from './fasten.js'
import { shownWords, wordsIn } from './words.js'

/** Where the words of a note's texts lie, each from the top left corner of its own text box, in 0.01 mm. */
export interface WordPlaces {
  /** Where letter `char` of a paragraph begins, and the top and the foot of its line. Undefined when that is not known. */
  at(text: Id, char: number): { x: number; top: number; bottom: number } | undefined
  /** A paragraph (or a table, a picture…): its text's left edge, its first line's top and its last line's foot. */
  of(text: Id): { left: number; top: number; bottom: number } | undefined
}

/** What a fastening is measured from, in its text box: the word, its line at the text's left edge, or the paragraph's foot. */
export function anchorOf(tie: Tie, words: WordPlaces): { x: number; y: number } | undefined {
  const text = words.of(tie.text)
  if (!text) return undefined
  if (tie.at === 'below') return { x: text.left, y: text.bottom }
  const word = tie.char === undefined ? undefined : words.at(tie.text, tie.char)
  if (tie.at === 'over') return word ? { x: word.x, y: word.top } : { x: text.left, y: text.top }
  return { x: text.left, y: word?.top ?? text.top }
}

/** A place on the page. */
export interface Spot {
  x: number
  y: number
}

/**
 * Where each fastened thing lies, by its words as `words` has them: those that lie elsewhere now than the note says. A
 * text box that is fastened is placed before what is fastened to the words in it.
 */
export function fastenedPlaces(doc: Doc, words: WordPlaces, near = 0): Map<Id, Spot> {
  const out = new Map<Id, Spot>()
  const known = new Map<Id, Spot | undefined>()
  const placeOf = (id: Id): Spot | undefined => {
    if (known.has(id)) return known.get(id)
    const block = doc.block.get(id)
    if (!block || !('page' in block)) return undefined
    const here = { x: block.x, y: block.y }
    // Set before looking further, so that nothing ever goes round (a note's fastenings never do).
    known.set(id, here)
    const tie = tieOf(block)
    const text = tie && doc.block.get(tie.text)
    const box = text && 'parent' in text ? placeOf(text.parent) : undefined
    const anchor = tie && box ? anchorOf(tie, words) : undefined
    if (!tie || !box || !anchor) return here
    const spot = { x: Math.round(box.x + anchor.x + tie.dx), y: Math.round(box.y + anchor.y + tie.dy) }
    // As good as where the note has it: left as it is.
    if (Math.abs(spot.x - here.x) <= near && Math.abs(spot.y - here.y) <= near) return here
    known.set(id, spot)
    out.set(id, spot)
    return spot
  }
  for (const id of longPageOf(doc)?.free ?? []) if (tieOf(doc.block.get(id))) placeOf(id)
  return out
}

/**
 * The note with each thing where `places` says: no change to the note (its `rev` and each block's `r` stay), since where
 * a fastened thing lies is worked out by each device from the words it hangs on.
 */
export function withPlaces(doc: Doc, places: ReadonlyMap<Id, Spot>): Doc {
  if (places.size === 0) return doc
  const blocks = doc.block.edit()
  for (const [id, { x, y }] of places) {
    const block = blocks.get(id)
    if (block && 'page' in block) blocks.set(id, { ...block, x, y })
  }
  return { ...doc, block: blocks.freeze() }
}

/**
 * The note with these things fastened as `ops` (fastenOps) say: for a note as it is opened, whose things an older app
 * left fastened to nothing. As with withPlaces, no change to the note: what it says is kept with the next one.
 */
export function withTies(doc: Doc, ops: readonly Op[]): Doc {
  if (ops.length === 0) return doc
  const blocks = doc.block.edit()
  for (const op of ops) {
    const block = op.op === 'update' ? blocks.get(op.id) : undefined
    const tie = op.op === 'update' ? (op.set as { tie?: Tie | null }).tie : undefined
    if (block && 'page' in block && tie) blocks.set(block.id, { ...block, tie } as Block)
  }
  return { ...doc, block: blocks.freeze() }
}

/** Where a note's words lie, estimated from the words themselves (pages/estimate.ts): for what never draws the note. */
export function estimatedWords(doc: Doc): TextWords {
  const estimates = estimated(doc)
  // Each text's lines, by block, worked out once a text.
  const texts = new Map<Id, Map<Id, TextLine[]>>()
  const linesIn = (frame: Frame): Map<Id, TextLine[]> => {
    let own = texts.get(frame.id)
    if (!own) {
      own = new Map()
      for (const line of estimates(frame).lines) {
        const block = own.get(line.block)
        if (block) block.push(line)
        else own.set(line.block, [line])
      }
      texts.set(frame.id, own)
    }
    return own
  }
  const frameOf = (id: Id): Frame | undefined => {
    const text = doc.block.get(id)
    const frame = text && 'parent' in text ? doc.block.get(text.parent) : undefined
    return frame?.type === 'frame' ? frame : undefined
  }
  const spanOf = (id: Id, own: readonly TextLine[]): BlockSpan => ({ id, top: own[0]!.top, bottom: own.at(-1)!.bottom })
  /** Where letters of a paragraph lie: where each of its lines begins, and how far along a line a letter is. */
  const lettersOf = (id: Id): ((char: number) => { x: number; top: number; bottom: number } | undefined) => {
    const text = doc.block.get(id)
    const frame = frameOf(id)
    if (text?.type !== 'text' || !frame) return () => undefined
    const own = linesIn(frame).get(id) ?? []
    const words = shownWords(text)
    const { left, half, room } = typeAt(text, frame.w)
    // Beside a picture each line has its own room, and begins past a picture at the left.
    const set = estimates(frame).beside.get(id)
    const starts = set?.starts ?? lineStarts(words, room)
    return (char) => {
      const i = Math.max(0, starts.findLastIndex((start) => start <= char))
      const line = own[i] ?? own.at(-1)
      return line && { x: Math.round((set?.left[i] ?? left) + widthOf(words.slice(starts[i], char)) * half), top: line.top, bottom: line.bottom }
    }
  }
  return {
    of: (id) => {
      const frame = frameOf(id)
      const own = frame && linesIn(frame).get(id)
      return own && { left: 0, top: own[0]!.top, bottom: own.at(-1)!.bottom }
    },
    at: (id, char) => lettersOf(id)(char),
    words: (id) => {
      const at = lettersOf(id)
      return wordsIn(shownWords(doc.block.get(id))).flatMap(({ at: char, word }) => {
        const from = at(char)
        const to = at(char + word.length - 1)
        return from && to ? [{ char, left: from.x, right: Math.max(from.x + 1, to.top === from.top ? to.x : from.x), top: from.top, bottom: from.bottom }] : []
      })
    },
    band: (frame, top, bottom) => {
      const own = linesIn(frame)
      const spans = frame.kids.flatMap((id) => (own.has(id) ? [spanOf(id, own.get(id)!)] : []))
      const first = spans.findIndex((span) => span.bottom > top)
      return spans.slice(Math.max(0, (first === -1 ? spans.length : first) - 1)).filter((span, i) => i === 0 || span.top < bottom)
    },
    foot: (frame) => Math.max(0, ...[...linesIn(frame).values()].map((own) => own.at(-1)!.bottom)),
  }
}
