// The folds between a note's pages: the bottom margin of one page and the top margin of the next, where they hold
// nothing. The seamless view folds them away, so typed lines run on and the page line is never seen; the join
// (join.ts) takes them out as it puts the pages one below another on a long page. Where something lies in a margin,
// that much of it stays, so nothing is ever hidden, and nothing comes to lie on something else. A text that runs on over
// pages is one box whose lines go on from page to page at even gaps (run.ts), so between the pages it goes through, all
// fold as much as the one that can fold least.
import { sized, type Doc, type Id } from '../schema/doc.js'
import { partsOf, runningTexts } from './run.js'
import { bodyOf, isPlacedBlock, marginOf } from './settle.js'

/** How much of a page's top and bottom is folded away, in its units. */
export interface Fold {
  top: number
  bottom: number
}

/** How tall a video's mark on a page is taken to be, so a fold never hides one: 6 mm. */
export const MARK_HEIGHT = 600

/** The folds of each page, in page order: all of each margin between two pages that holds nothing, none at the ends. */
export function foldsOf(doc: Doc): Fold[] {
  const last = doc.pages.length - 1
  const texts = runningTexts(doc)
  /** The parts of texts that ran on to a page from a page before. */
  const onto = new Map<Id, { y: number; h: number }[]>()
  for (const text of texts) for (const part of partsOf(doc, text).slice(1)) onto.set(part.page, [...(onto.get(part.page) ?? []), part])
  const folds = doc.pages.map((id, i) => {
    const page = sized(doc.page[id]!)
    const margin = marginOf(page)
    let top = i === 0 ? 0 : margin
    let bottom = i === last ? 0 : margin
    const keep = (y: number, h: number): void => {
      top = Math.min(top, Math.max(0, y))
      bottom = Math.min(bottom, Math.max(0, page.h - (y + h)))
    }
    for (const blockId of page.free) {
      const block = doc.block.get(blockId)
      if (!block || !('page' in block)) continue
      const box = isPlacedBlock(block) ? bodyOf(block) : block.type === 'frame' ? partsOf(doc, block)[0]! : block
      keep(box.y, box.h)
    }
    for (const part of onto.get(id) ?? []) keep(part.y, part.h)
    for (const clip of doc.clips ?? []) if (clip.page === id) keep(clip.y, MARK_HEIGHT)
    return { top, bottom }
  })
  // Two texts side by side can go through some of the same pages, so once more until nothing changes.
  for (let again = texts.length > 0; again; ) {
    again = false
    for (const text of texts) {
      const first = doc.pages.indexOf(text.page)
      const through = folds.slice(first, first + partsOf(doc, text).length)
      const bottom = Math.min(...through.slice(0, -1).map((fold) => fold.bottom))
      const top = Math.min(...through.slice(1).map((fold) => fold.top))
      for (const fold of through.slice(0, -1)) if (fold.bottom !== bottom) again = ((fold.bottom = bottom), true)
      for (const fold of through.slice(1)) if (fold.top !== top) again = ((fold.top = top), true)
    }
  }
  return folds
}
