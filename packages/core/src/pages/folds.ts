// The folds between a note's pages: the bottom margin of one page and the top margin of the next, where they hold
// nothing. The seamless view folds them away, so typed lines run on and the page line is never seen; the join
// (join.ts) takes them out as it puts the pages one below another on a long page. Where something lies in a margin,
// that much of it stays, so nothing is ever hidden, and nothing comes to lie on something else.
import { sized, type Doc } from '../schema/doc.js'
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
  return doc.pages.map((id, i) => {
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
      const box = isPlacedBlock(block) ? bodyOf(block) : block
      keep(box.y, box.h)
    }
    for (const clip of doc.clips ?? []) if (clip.page === id) keep(clip.y, MARK_HEIGHT)
    return { top, bottom }
  })
}
