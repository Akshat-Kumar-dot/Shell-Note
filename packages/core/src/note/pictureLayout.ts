// How a picture lies in a note, as Word's layout options: in its text on a line of its own; at one side of the text,
// the words running beside it; or on the page, behind the words or in front of them. A picture goes from the text to the
// page where it is drawn, at the size it is drawn, and from the page into the text nearest it, at the height it lies.
import { pictureSize } from '../pages/estimate.js'
import { partsOf, textsOn, type Lay } from '../pages/run.js'
import { BESIDE_WIDTH, MIN_PICTURE, sizedPage, type Block, type Doc, type Frame, type Id } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import { SHARE_TOTAL } from '../shares.js'
import { MARGIN } from '../units.js'

export const PICTURE_LAYOUTS = ['text', 'left', 'right', 'behind', 'front'] as const
export type PictureLayout = (typeof PICTURE_LAYOUTS)[number]

type Picture = Extract<Block, { type: 'image' }>

/** Where a thing lies on a page. */
export interface OnPage {
  page: Id
  x: number
  y: number
  w: number
  h: number
}

/** A picture put at one side of its text is at most so wide, in thousandths of the text; a wider one is made BESIDE_WIDTH, to leave the words room. */
const MOST_AT_SIDE = 600

/** How a picture lies now. */
export const pictureLayoutOf = (picture: Picture): PictureLayout => ('parent' in picture ? (picture.wrap ?? 'text') : picture.behind ? 'behind' : 'front')

/** Where a picture in a text lies on its page, worked out from where its text's blocks lie (`lay`). */
export function placeInText(doc: Doc, id: Id, lay: Lay): OnPage | undefined {
  const picture = doc.block.get(id)
  if (picture?.type !== 'image' || !('parent' in picture)) return undefined
  const frame = doc.block.get(picture.parent)
  const top = frame?.type === 'frame' ? lay(frame).get(id)?.top : undefined
  if (frame?.type !== 'frame' || top === undefined) return undefined
  const { w, h } = pictureSize(picture, doc.asset[picture.asset], frame.w)
  const across = picture.wrap === 'left' ? 0 : picture.wrap === 'right' ? frame.w - w : (frame.w - w) / 2
  // Down its text's parts, page by page, to the one it lies on.
  const parts = partsOf(doc, frame)
  let down = top
  let i = 0
  while (i < parts.length - 1 && down >= parts[i]!.h) down -= parts[i++]!.h
  return { page: parts[i]!.page, x: Math.round(frame.x + across), y: Math.round(parts[i]!.y + down), w: Math.round(w), h: Math.round(h) }
}

/** The text a picture on a page goes into, the nearest one, and which of its blocks it goes before. */
function spotInText(doc: Doc, at: OnPage, lay: Lay): { frame: Frame; at: number } | undefined {
  let best: { frame: Frame; y: number; from: number; away: number } | undefined
  for (const { frame, part } of textsOn(doc, at.page)) {
    const across = Math.max(frame.x - at.x - at.w, 0, at.x - frame.x - frame.w)
    const down = Math.max(part.y - at.y - at.h, 0, at.y - part.y - part.h)
    const away = Math.hypot(across, down)
    if (best && away >= best.away) continue
    let from = 0
    for (const one of partsOf(doc, frame)) {
      if (one.page === at.page) break
      from += one.h
    }
    best = { frame, y: part.y, from, away }
  }
  if (!best) return undefined
  const { frame } = best
  const top = at.y - best.y + best.from
  const lies = lay(frame)
  const before = frame.kids.findIndex((kid) => {
    const lie = lies.get(kid)
    return lie !== undefined && top < (lie.top + lie.bottom) / 2
  })
  return { frame, at: before === -1 ? frame.kids.length : before }
}

/**
 * The changes that lay a picture so; none when it lies so already. `place`: where it is drawn, for one that leaves its
 * text (else worked out from `lay`). `fresh`: a new id, for a text made where its page has none, or for the empty
 * paragraph left in a text whose only block it was, to type in.
 */
export function layoutOps(doc: Doc, id: Id, layout: PictureLayout, lay: Lay, fresh: () => Id, place?: OnPage): Op[] {
  const picture = doc.block.get(id)
  if (picture?.type !== 'image' || pictureLayoutOf(picture) === layout) return []
  const side = layout === 'left' || layout === 'right' ? layout : undefined
  if (layout === 'behind' || layout === 'front') {
    const behind = layout === 'behind' ? true : null
    if ('page' in picture) return [{ op: 'update', id, set: { behind } }]
    const at = place ?? placeInText(doc, id, lay)
    const page = at && sizedPage(doc.page[at.page])
    if (!at || !page) return []
    const text = doc.block.get(picture.parent) as Frame
    // Left of the paper's edge only where its text is, on a sheet endless every way.
    const to = { page: page.id, x: Math.max(Math.min(0, text.x), at.x), y: Math.max(0, at.y), w: Math.max(1, at.w), h: Math.max(1, at.h) }
    return [
      { op: 'move', id, to },
      ...(behind ? [{ op: 'update' as const, id, set: { behind } }] : []),
      ...(text.kids.length === 1 ? [{ op: 'add' as const, block: { id: fresh(), r: 0, type: 'text', parent: text.id, role: 'p', indent: 0, md: '' } as Block, at: 0 }] : []),
    ]
  }
  if ('parent' in picture) return [{ op: 'update', id, set: { wrap: side ?? null, ...(side && (picture.width ?? 0) > MOST_AT_SIDE ? { width: BESIDE_WIDTH } : {}) } }]
  const page = sizedPage(doc.page[picture.page])
  if (!page) return []
  const spot = spotInText(doc, picture, lay)
  const wide = spot?.frame.w ?? page.w - 2 * MARGIN
  const share = Math.round((picture.w / wide) * SHARE_TOTAL)
  const width = side && share > MOST_AT_SIDE ? BESIDE_WIDTH : Math.min(SHARE_TOTAL, Math.max(MIN_PICTURE, share))
  const set: Op = { op: 'update', id, set: { width, ...(side ? { wrap: side } : {}) } }
  if (spot) return [{ op: 'move', id, to: { parent: spot.frame.id, at: spot.at } }, set]
  const text = fresh()
  return [{ op: 'add', block: { id: text, r: 0, type: 'frame', page: page.id, x: MARGIN, y: picture.y, w: wide, h: 0, kids: [] } as Block }, { op: 'move', id, to: { parent: text, at: 0 } }, set]
}
