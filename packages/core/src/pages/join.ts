// A note's pages joined into one long page (version 8). The pages are put one below another as the seamless view shows
// them, the empty margins between two pages folded away (folds.ts), so each thing stays where it was on the sheet, and
// its pages, worked out again, are the pages it had.
//
// A text that runs on through pages (run.ts) is one text box already, and its lines follow each other without the pages:
// the room it left at the foot of a page is folded away with the margin where nothing else lies in it, and else kept
// above the paragraph that began the next page, so that what was written beside its words still lies beside them.
//
// A text that ran over pages in a note made before (frames joined by `next`) becomes one text box: the paragraphs of
// each part move into the first, keeping their ids, and the parts go. Where a part began lower than the one before it ended (a paragraph that
// had been pushed whole onto the next page left room at the foot of the page above), that room is kept above the
// part's first paragraph (`above`), so the words below stay beside what was written by them. Parts moved apart (another
// x or width, an earlier page, or a page between) stay texts of their own, and so does a part on paper of another size
// or style than the page before: a page break starts that paper, and a break never lies inside a text box, where the
// text growing above it would leave it behind.
//
// A page that did not begin with text running on from the page before starts with a page break, as if the person had
// asked for one there; so does a page of other paper, the break carrying it. The break lies where the writing area of
// the page above ended, so what lay in the margins between the two pages begins the new page when the pages are worked
// out again (cut.ts). A break takes its old page's id, and the long page the first page's.
//
// A function of the note alone: the same note always gives the same long page, ids and all, so two devices that join
// it agree, and their later changes merge.
import { Blocks } from '../blocks.js'
import { isEndless, longPageOf, MAX_BLOCKS, sized, type Block, type BreakBlock, type Doc, type Frame, type Id, type SizedPage } from '../schema/doc.js'
import { foldsOf, MARK_HEIGHT } from './folds.js'
import { partsOf, runningTexts, type Feet } from './run.js'
import { bodyOf, isPlacedBlock, marginOf } from './settle.js'

/** Where a note's pages lie on the long page they make, one below another, the folds between them taken out. */
export interface Placing {
  /** For each page, in page order: the height on the long page where its first line not folded away lies. */
  offsets: number[]
  /** For each page, in page order: how much of its top is folded away. */
  tops: number[]
  /** For each page, in page order: the height on the long page where its writing area ends, above its bottom margin. */
  ends: number[]
  /** For each text that runs on through pages: how much room is kept at each page's foot it runs on from. */
  kept: Map<Id, number[]>
}

/** What a text leaves at its pages' feet when nobody has measured it: nothing. */
const FULL: Feet = () => []

/** Where each of a note's pages lies on the long page they make. */
export function placing(doc: Doc, feet: Feet = FULL): Placing {
  const folds = foldsOf(doc)
  const kept = new Map<Id, number[]>()
  // The room that texts running on from a page all leave at its foot goes with its margin, as far as nothing lies there.
  const texts = runningTexts(doc).map((text) => ({ text, first: doc.pages.indexOf(text.page), parts: partsOf(doc, text), feet: feet(text) }))
  const more = doc.pages.map((id, i) => {
    const on = texts.filter(({ first, parts }) => i >= first && i < first + parts.length - 1)
    const page = sized(doc.page[id]!)
    const margin = marginOf(page)
    if (on.length === 0 || folds[i]!.bottom < margin) return 0
    let room = Math.min(...on.map(({ first, feet }) => Math.max(0, feet[i - first]?.left ?? 0)))
    const clear = (foot: number): void => {
      room = Math.min(room, Math.max(0, page.h - margin - foot))
    }
    for (const { first, parts } of texts) if (first + parts.length - 1 === i) clear(parts.at(-1)!.y + parts.at(-1)!.h)
    for (const blockId of page.free) {
      const block = doc.block.get(blockId)
      if (!block || !('page' in block) || on.some(({ text }) => text.id === blockId)) continue
      const box = isPlacedBlock(block) ? bodyOf(block) : block
      clear(box.y + box.h)
    }
    for (const clip of doc.clips ?? []) if (clip.page === id) clear(clip.y + MARK_HEIGHT)
    return room
  })
  for (const { text, first, parts, feet } of texts) {
    kept.set(
      text.id,
      parts.slice(0, -1).map((_, k) => {
        const [i, page, next] = [first + k, sized(doc.page[parts[k]!.page]!), sized(doc.page[parts[k + 1]!.page]!)]
        return Math.max(0, feet[k]?.left ?? 0) - more[i]! + (marginOf(page) - folds[i]!.bottom) + (marginOf(next) - folds[i + 1]!.top)
      }),
    )
  }
  folds.forEach((fold, i) => (fold.bottom += more[i]!))
  const offsets: number[] = []
  const ends: number[] = []
  let below = 0
  doc.pages.forEach((id, i) => {
    const page = sized(doc.page[id]!)
    offsets.push(below)
    const next = below + page.h - folds[i]!.top - folds[i]!.bottom
    ends.push(Math.min(next, below + page.h - marginOf(page) - folds[i]!.top))
    below = next
  })
  return { offsets, tops: folds.map((fold) => fold.top), ends, kept }
}

/**
 * The note's pages joined into one long page. A board, a note that is one long page already, and a note that would
 * then hold more blocks than a note may are given back as they are. `feet`: what the texts that run on through its pages
 * leave at the pages' feet, as drawn.
 */
export function joinPages(doc: Doc, feet: Feet = FULL): Doc {
  if (doc.kind === 'board' || longPageOf(doc) || doc.pages.some((id) => isEndless(doc.page[id]!))) return doc
  const pages = doc.pages.map((id) => sized(doc.page[id]!))
  const { offsets, tops, ends, kept } = placing(doc, feet)
  const index = new Map(doc.pages.map((id, i) => [id, i] as const))
  const sheetY = (page: Id, y: number): number => {
    const i = index.get(page)!
    return offsets[i]! + y - tops[i]!
  }
  const first = pages[0]!
  const long: SizedPage = { id: first.id, w: first.w, h: first.h, bg: first.bg, free: [], long: true }
  /** Whether the page at `i` is of the same paper as the page before it: its size and its style. */
  const samePaper = (i: number): boolean => pages[i]!.w === pages[i - 1]!.w && pages[i]!.h === pages[i - 1]!.h && pages[i]!.bg === pages[i - 1]!.bg

  // Each text that ran over pages, part by part from its first.
  const continued = new Set<Id>()
  for (const block of doc.block.list()) if (block.type === 'frame' && block.next !== undefined) continued.add(block.next)
  /** A part taken into another frame, and that frame. */
  const into = new Map<Id, Id>()
  /** A frame that took parts: its paragraphs then, and its height. */
  const grown = new Map<Id, { kids: Id[]; h: number }>()
  /** The first paragraph of a part taken in, and the room kept above it. */
  const room = new Map<Id, number>()
  /** The pages that begin with a text running on from the page before. */
  const runOn = new Set<number>()
  for (const page of pages) {
    for (const id of page.free) {
      const head = doc.block.get(id)
      if (head?.type !== 'frame' || head.next === undefined || continued.has(head.id)) continue
      let text = head
      let kids = [...head.kids]
      let took = false
      // Where the text ends on the long page so far: the foot of its last part that holds anything.
      let end = sheetY(head.page, head.y + head.h)
      let before: Frame = head
      const close = (): void => {
        if (took) grown.set(text.id, { kids, h: end - sheetY(text.page, text.y) })
      }
      const seen = new Set([head.id])
      for (let part = doc.block.get(head.next); part?.type === 'frame' && !seen.has(part.id); part = part.next === undefined ? undefined : doc.block.get(part.next)) {
        seen.add(part.id)
        const gap = sheetY(part.page, part.y) - end
        const step = index.get(part.page)! - index.get(before.page)!
        if (part.x === text.x && part.w === text.w && gap >= 0 && (step === 0 || (step === 1 && samePaper(index.get(part.page)!)))) {
          into.set(part.id, text.id)
          took = true
          if (part.kids.length > 0) {
            if (gap > 0) room.set(part.kids[0]!, gap)
            kids.push(...part.kids)
            end = sheetY(part.page, part.y + part.h)
          }
          if (step === 1) runOn.add(index.get(part.page)!)
        } else {
          close()
          text = part
          kids = [...part.kids]
          took = false
          end = sheetY(part.page, part.y + part.h)
        }
        before = part
      }
      close()
    }
  }

  // A text that runs on through pages: as tall as its lines, one after another, with the room kept between some.
  for (const text of runningTexts(doc)) {
    const parts = partsOf(doc, text)
    const feetOf = feet(text)
    const first = index.get(text.page)!
    let h = text.h
    kept.get(text.id)!.forEach((left, k) => {
      h -= Math.max(0, feetOf[k]?.left ?? 0)
      const next = feetOf[k]?.next
      if (next !== undefined && left > 0) {
        room.set(next, left)
        h += left
      }
    })
    grown.set(text.id, { kids: text.kids, h: Math.max(1, Math.round(h)) })
    for (let k = 1; k < parts.length; k++) if (samePaper(first + k)) runOn.add(first + k)
  }

  // A page break where a page began fresh, or on paper other than the page before's (where no text runs on), at the
  // foot of the page before's writing area.
  const breakAt = new Map<number, BreakBlock>()
  pages.forEach((page, i) => {
    const last = pages[i - 1]
    if (!last || runOn.has(i)) return
    const resized = page.w !== last.w || page.h !== last.h
    const restyled = page.bg !== last.bg
    breakAt.set(i, { id: page.id, r: 0, type: 'break', page: long.id, x: 0, y: ends[i - 1]!, w: page.w, h: 0, ...(resized ? { paper: { w: page.w, h: page.h } } : {}), ...(restyled ? { bg: page.bg } : {}) })
  })
  // The long page's things, back to front: each page's after those of the pages above it, its break first.
  pages.forEach((page, i) => {
    const made = breakAt.get(i)
    if (made) long.free.push(made.id)
    for (const id of page.free) if (!into.has(id)) long.free.push(id)
  })

  /** A block where it lies on the long page. */
  const onLong = (block: Block): Block => {
    if ('page' in block) {
      const out: Record<string, unknown> = { ...block, page: long.id, y: sheetY(block.page, block.y) }
      if (block.type === 'frame') {
        delete out.next
        const joined = grown.get(block.id)
        if (joined) {
          out.kids = joined.kids
          out.h = joined.h
        }
      }
      return out as Block
    }
    const parent = into.get(block.parent)
    const above = room.get(block.id)
    if (parent === undefined && above === undefined) return block
    // Field by field, so that `above` comes where a file has it: after `parent`.
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(block)) {
      if (key === 'above') continue
      out[key] = key === 'parent' ? (parent ?? value) : value
      if (key === 'parent' && above !== undefined) out.above = above + (block.above ?? 0)
    }
    return out as Block
  }

  const blocks: Block[] = []
  for (const block of doc.block.list()) if (!into.has(block.id)) blocks.push(onLong(block))
  if (blocks.length + breakAt.size > MAX_BLOCKS) return doc
  blocks.push(...breakAt.values())

  return {
    ...doc,
    pages: [long.id],
    page: { [long.id]: long },
    block: Blocks.from(blocks),
    ...(doc.clips ? { clips: doc.clips.map((clip) => ({ ...clip, page: long.id, y: sheetY(clip.page, clip.y) })) } : {}),
  }
}
