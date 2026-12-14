// The size a note's long page is drawn at (version 8). It is never stored: the long page is as tall as what lies on
// it, with room under the lowest thing to go on writing, and never shorter than its paper; endless across (every way),
// it is as wide as what lies on it, with room right of the furthest thing and left of the furthest left, and never
// narrower than its paper. So it grows as things are put near its foot or its sides, and shrinks again as they are
// taken away. Its top is the paper's: it never grows up. As wide as its paper, it keeps no room at its sides, but still
// reaches as far as anything lying past the paper's edges, so nothing is hidden. Any other page is drawn at its own
// size.
import { isLong, type Doc, type SizedPage } from '../schema/doc.js'

/** The room kept under the lowest thing on a long page, and beside the furthest left and right when it is endless across: a third of the paper's height, or of its width. */
export const ROOM_SHARE = 3

/**
 * A page's size as it is drawn, in 0.01 mm: from the paper's left edge, `w` across and `h` down. A long page that
 * reaches left of its paper's edge begins `left` from it (less than 0; left out when it begins at the paper's edge).
 */
export interface DrawnSize {
  w: number
  h: number
  left?: number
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
  let from = Number.POSITIVE_INFINITY
  for (const id of page.free) {
    const block = doc.block.get(id)
    if (!block || !('page' in block)) continue
    foot = Math.max(foot, block.y + block.h)
    // A page break lies across the paper at a height: it makes the page no wider.
    if (block.type === 'break') continue
    reach = Math.max(reach, block.x + block.w)
    from = Math.min(from, block.x)
  }
  const room = page.wide ? Math.round(page.w / ROOM_SHARE) : 0
  const left = Math.min(0, from - room)
  const size: DrawnSize = {
    w: Math.max(page.w, reach + room),
    h: Math.max(page.h, foot + Math.round(page.h / ROOM_SHARE)),
    ...(left < 0 ? { left } : {}),
  }
  if (own) sizes.set(doc, size)
  return size
}
