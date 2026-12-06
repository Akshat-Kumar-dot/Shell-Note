// The size a note's long page is drawn at (version 8). It is never stored: the long page is as tall as what lies on
// it, with room under the lowest thing to go on writing, and never shorter than its paper; endless across, it is as
// wide as what lies on it, with room right of the furthest thing, and never narrower than its paper. So it grows as
// things are put near its foot, or its right edge, and shrinks again as they are taken away. As wide as its paper, it
// keeps no room to the right, but still reaches as far as anything lying past the paper's edge, so nothing is hidden.
// Any other page is drawn at its own size.
import { isLong, type Doc, type SizedPage } from '../schema/doc.js'

/** The room kept under the lowest thing on a long page, and right of the furthest when it is endless across: a third of the paper's height, or of its width. */
export const ROOM_SHARE = 3

/** A page's size as it is drawn, in 0.01 mm. */
export interface DrawnSize {
  w: number
  h: number
}

// A note never changes (apply makes a new one), so its long page's size is worked out once.
const sizes = new WeakMap<Doc, DrawnSize>()

/** The size `page`, a page of `doc`, is drawn at. */
export function drawnSize(doc: Doc, page: SizedPage): DrawnSize {
  if (!isLong(page)) return page
  const own = doc.page[page.id] === page
  const kept = own ? sizes.get(doc) : undefined
  if (kept) return kept
  let foot = 0
  let reach = 0
  for (const id of page.free) {
    const block = doc.block.get(id)
    if (!block || !('page' in block)) continue
    foot = Math.max(foot, block.y + block.h)
    // A page break lies across the paper at a height: it makes the page no wider.
    if (block.type !== 'break') reach = Math.max(reach, block.x + block.w)
  }
  const size = {
    w: Math.max(page.w, reach + (page.wide ? Math.round(page.w / ROOM_SHARE) : 0)),
    h: Math.max(page.h, foot + Math.round(page.h / ROOM_SHARE)),
  }
  if (own) sizes.set(doc, size)
  return size
}
