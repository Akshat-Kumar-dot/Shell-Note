// Where the things fastened to a text's words lie (a block's `tie`): as far from the word, the line or the paragraph as
// when they were put there, wherever that is now. Where the words are comes from outside, as a text's lines do for its
// pages (pages/cut.ts): the editor says where it drew them; what never draws a note (the MCP server) estimates it from
// the words. So a tick beside a line is beside that line on every device, though their fonts differ. A thing's place on
// the page (x and y) is what a device last worked out from this: it is written in the note so that everything that reads
// where things lie finds it there, and it is no change to the note.
import type { TextLine } from '../pages/cut.js'
import { estimatedLines, lineStarts, typeAt, widthOf } from '../pages/estimate.js'
import { tieOf, type Doc, type Id, type Tie } from '../schema/doc.js'
import { shownWords } from './words.js'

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
  doc.block.forEach((block) => {
    if (tieOf(block)) placeOf(block.id)
  })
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

/** Where a note's words lie, estimated from the words themselves (pages/estimate.ts): for what never draws the note. */
export function estimatedWords(doc: Doc): WordPlaces {
  const lines = estimatedLines(doc)
  const linesOf = (id: Id): TextLine[] => {
    const text = doc.block.get(id)
    const frame = text && 'parent' in text ? doc.block.get(text.parent) : undefined
    return frame?.type === 'frame' ? lines(frame).filter((line) => line.block === id) : []
  }
  return {
    of: (id) => {
      const own = linesOf(id)
      return own.length === 0 ? undefined : { left: 0, top: own[0]!.top, bottom: own.at(-1)!.bottom }
    },
    at: (id, char) => {
      const text = doc.block.get(id)
      const frame = text && 'parent' in text ? doc.block.get(text.parent) : undefined
      if (text?.type !== 'text' || frame?.type !== 'frame') return undefined
      const own = linesOf(id)
      const words = shownWords(text)
      const { left, half, room } = typeAt(text, frame.w)
      const starts = lineStarts(words, room)
      const i = Math.max(0, starts.findLastIndex((start) => start <= char))
      const line = own[i] ?? own.at(-1)
      if (!line) return undefined
      return { x: Math.round(left + widthOf(words.slice(starts[i], char)) * half), top: line.top, bottom: line.bottom }
    },
  }
}
