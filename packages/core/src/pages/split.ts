// A note that is one long page (version 8) made pages again, as it prints (cut.ts): each page takes the part of the
// long page the print gives it, on its own paper, and the whole note keeps the one size it prints at (pp8a). Every
// thing lies on its page where the print puts it; handwriting the print keeps whole on a page stays whole there, into
// its bottom margin. A text running on from page to page becomes a part on each page its paragraphs print on, joined
// by `next`, each paragraph on the page its first line prints on; what does not fit there as it is drawn is moved on
// by the pages' own rule (the editor's overflow). A page break goes: the page it began takes its id and its paper. The
// first page keeps the long page's id. Joined again (join.ts), the note is one long page once more.
//
// Made smaller, as a note wider than its paper is, every thing is made smaller by as much: handwriting's strokes about
// its corner, pictures, formulas and diagrams, and a text's width (its words keep their size and wrap again).
//
// A function of the note and its texts' lines alone: the same note always gives the same pages, ids and all.
import { Blocks } from '../blocks.js'
import { idTaken } from '../ids.js'
import { longPageOf, MAX_BLOCKS, type Block, type Doc, type FastenedBlock, type FreeBlock, type Frame, type Id, type SizedPage } from '../schema/doc.js'
import { idFrom } from '../sync/merge.js'
import { cutPages, pageIndexAt, type CutPage, type TextLines } from './cut.js'
import { scaledStroke } from './resize.js'
import { bodyOf, isPlacedBlock } from './settle.js'

/**
 * The note's long page made pages, as it prints. A note that is not one long page, and one that would then hold more
 * blocks than a note may, are given back as they are.
 */
export function splitLong(doc: Doc, lines: TextLines): Doc {
  const long = longPageOf(doc)
  if (!long) return doc
  const pages = cutPages(doc, lines)
  if (pages.length === 0) return doc
  const fit = pages[0]!.fit ?? 1
  const left = pages[0]!.left ?? 0

  const made = new Set<Id>()
  /** For each seed, the count its next id is tried from: each new id goes on from the last, however many are made. */
  const counts = new Map<string, number>()
  const fresh = (seed: string): Id => {
    for (let n = counts.get(seed) ?? 0; ; n++) {
      const id = idFrom(`${seed}:${n}`)
      if (!idTaken(doc, id) && !made.has(id)) {
        made.add(id)
        counts.set(seed, n + 1)
        return id
      }
    }
  }
  // The first page keeps the long page's id; a page that begins with a break takes the break's.
  const ids = pages.map((page, i) => (i === 0 ? long.id : (page.break ?? fresh(`${long.id}:page`))))
  const free = new Map<Id, Id[]>(ids.map((id) => [id, []]))
  /** Where a point of the long page comes on page `i`, as it prints. */
  const across = (x: number): number => Math.round((x - left) * fit)
  const down = (i: number, y: number): number => Math.round((pages[i]!.top + y - pages[i]!.from) * fit)
  const size = (n: number): number => Math.max(1, Math.round(n * fit))

  // Handwriting printed whole on a page goes on that page.
  const overOn = new Map<Id, number>()
  pages.forEach((page, i) => {
    for (const id of page.over ?? []) overOn.set(id, i)
  })
  const pageOf = (y: number): number => pageIndexAt(pages, y)

  const blocks: Block[] = []
  /** Each text part's paragraphs, once its text is split: the part, by the paragraph's id. */
  const partOf = new Map<Id, Id>()

  for (const id of long.free) {
    const block = doc.block.get(id) as FreeBlock | undefined
    if (!block || block.type === 'break') continue
    if (block.type === 'frame') {
      const aboveOf = (kid: Id): number => {
        const child = doc.block.get(kid)
        return child !== undefined && 'parent' in child ? (child.above ?? 0) : 0
      }
      for (const part of splitText(block, lines(block), pages, fresh, aboveOf)) {
        const i = part.page
        free.get(ids[i]!)!.push(part.id)
        for (const kid of part.kids) partOf.set(kid, part.id)
        const out: Record<string, unknown> = { ...block, id: part.id, page: ids[i], x: across(block.x), y: down(i, part.y), w: size(block.w), h: Math.max(0, Math.round(part.h * fit)), kids: part.kids }
        if (part.id !== block.id) out.r = 0
        delete out.tie
        if (part.next === undefined) delete out.next
        else out.next = part.next
        blocks.push(out as Block)
      }
      continue
    }
    if (!isPlacedBlock(block)) continue
    const i = overOn.get(id) ?? pageOf(bodyOf(block).y)
    free.get(ids[i]!)!.push(id)
    // On pages nothing is fastened to words: each thing lies on its page.
    const moved = { ...block, page: ids[i]!, x: across(block.x), y: down(i, block.y), w: size(block.w), h: size(block.h) } as Exclude<FastenedBlock, { type: 'frame' }>
    delete moved.tie
    if (moved.type === 'ink' && fit !== 1) moved.strokes = moved.strokes.map((stroke) => scaledStroke(stroke, fit))
    blocks.push(moved)
  }

  // The paragraphs, each in its part. Pages keep no room above a paragraph: one that had it begins a part, as low.
  for (const block of doc.block.list()) {
    if ('page' in block) continue
    const part = partOf.get(block.id) ?? block.parent
    if (part === block.parent && block.above === undefined) {
      blocks.push(block)
      continue
    }
    const out: Record<string, unknown> = { ...block, parent: part }
    delete out.above
    blocks.push(out as Block)
  }
  if (blocks.length > MAX_BLOCKS) return doc

  const page: Record<Id, SizedPage> = {}
  pages.forEach((one, i) => {
    page[ids[i]!] = { id: ids[i]!, w: one.w, h: one.h, bg: one.bg, free: free.get(ids[i]!)! }
  })
  const out: Doc = {
    ...doc,
    pages: ids,
    page,
    block: Blocks.from(blocks),
    ...(doc.clips
      ? {
          clips: doc.clips.map((clip) => {
            if (clip.page !== long.id) return clip
            const i = pageOf(clip.y)
            return { ...clip, page: ids[i]!, x: across(clip.x), y: down(i, clip.y) }
          }),
        }
      : {}),
  }
  // Shown as its pages.
  delete out.view
  return out
}

/** A part of a text on one page: its paragraphs, where it begins on the long page and how tall it is there. */
interface TextPart {
  id: Id
  page: number
  kids: Id[]
  y: number
  h: number
  next?: Id
}

/**
 * A text split by the pages its paragraphs print on, each paragraph on the page its first line is on (a paragraph with
 * no line of its own goes with the one before it). A paragraph with room kept above it (`aboveOf`) begins a part too,
 * as low as it was. The first part keeps the text's id, and its top unless it begins lower; each part's first line
 * lies as far below its top as the text's first line lies below the text's, so every line stays where it was.
 */
function splitText(frame: Frame, drawn: readonly { block: Id; top: number; bottom: number }[], pages: readonly CutPage[], fresh: (seed: string) => Id, aboveOf: (kid: Id) => number): TextPart[] {
  const first = new Map<Id, number>()
  const last = new Map<Id, number>()
  for (const line of drawn) {
    if (!first.has(line.block)) first.set(line.block, line.top)
    last.set(line.block, line.bottom)
  }
  const lead = frame.kids[0] === undefined ? 0 : Math.max(0, (first.get(frame.kids[0]) ?? 0) - aboveOf(frame.kids[0]))
  const parts: TextPart[] = []
  const top = pageIndexAt(pages, frame.y)
  let page = top
  for (const kid of frame.kids) {
    const line = first.get(kid)
    if (line !== undefined) page = Math.max(page, pageIndexAt(pages, frame.y + line))
    const part = parts.at(-1)
    const room = aboveOf(kid) > 0
    if (part && part.page === page && !room) {
      part.kids.push(kid)
    } else {
      const y = part === undefined && page === top && !room ? frame.y : line === undefined ? (part ? part.y + part.h : frame.y) : frame.y + Math.max(0, line - lead)
      parts.push({ id: part === undefined ? frame.id : fresh(`${frame.id}:part`), page, kids: [kid], y, h: 0 })
    }
    const now = parts.at(-1)!
    const foot = last.get(kid)
    if (foot !== undefined) now.h = Math.max(now.h, frame.y + foot - now.y)
  }
  if (parts.length === 0) return [{ id: frame.id, page, kids: [], y: frame.y, h: frame.h }]
  for (let i = 0; i + 1 < parts.length; i++) parts[i]!.next = parts[i + 1]!.id
  if (parts.length === 1 && parts[0]!.h === 0) parts[0]!.h = frame.h
  return parts
}
