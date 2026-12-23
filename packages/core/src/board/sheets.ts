// A board as it prints (the Board, step 3): each of its areas on a sheet of A4 of its own, turned the way the area is
// longer, fitted inside a margin of 10 mm, in the order the board is read (top to bottom, then left to right); only
// those chosen when some are; a board with no area whole on one sheet. What prints is what lies in the area, cut at its
// edge; the area's own outline and name never print. A canvas's groups are part of it, not what prints: it prints whole on
// one sheet, or a sheet for each group chosen, with room above for the names over its groups and its cards. Units are
// 0.01 mm.
import type { Box } from '../ink/geometry.js'
import { isEndless, type AreaBlock, type Doc, type Id } from '../schema/doc.js'

/** A sheet of A4, upright. */
export const A4 = { w: 21000, h: 29700 } as const
/** The margin round what a sheet prints: 10 mm. */
export const SHEET_MARGIN = 1000
/** Room left round a whole board printed on one sheet, so nothing at its edge is cut: 5 mm. */
const WHOLE_ROOM = 500
/** Room kept on the paper above what a canvas prints, for the names over its groups and cards, the same size at any scale: 6 mm. */
const NAMES_ROOM = 600

export interface PrintSheet {
  /** The sheet's size: A4, turned the way what it prints is longer. */
  size: { w: number; h: number }
  /** What it prints, on the board. */
  region: Box
  /** How the board is drawn on it: its size on the sheet for each unit of the board. */
  scale: number
  /** Where the region's top-left corner lies on the sheet: what it prints, in the middle of the sheet's margin. */
  at: { x: number; y: number }
  /** The area it prints; none for a board printed whole. */
  area?: Id
}

/** A sheet that prints `region`, made to fit inside the margin of A4 turned to suit it, `over` of the paper kept above it. */
export function sheetFor(inside: Box, area?: Id, over = 0): PrintSheet {
  let region = inside
  const across = region.w > region.h
  const size = across ? { w: A4.h, h: A4.w } : { w: A4.w, h: A4.h }
  const room = { w: size.w - 2 * SHEET_MARGIN, h: size.h - 2 * SHEET_MARGIN }
  const scale = region.w > 0 && region.h > 0 ? Math.min(room.w / region.w, (room.h - over) / region.h) : 1
  if (over > 0) region = { ...region, y: region.y - over / scale, h: region.h + over / scale }
  const at = { x: (size.w - region.w * scale) / 2, y: (size.h - region.h * scale) / 2 }
  return { size, region, scale, at, ...(area === undefined ? {} : { area }) }
}

/**
 * The sheets a board prints on: the areas chosen in `chosen`, or every area when none of them is, in reading order;
 * with no area, the whole board on one sheet; an empty board, one empty sheet. A canvas is one sheet, or one for each
 * group chosen. A note that is no board has none.
 */
export function boardSheets(doc: Doc, chosen: readonly Id[] = []): PrintSheet[] {
  const pageId = doc.pages[0]
  const page = pageId === undefined ? undefined : doc.page[pageId]
  if (!page || !isEndless(page)) return []
  const areas: { area: AreaBlock; stack: number }[] = []
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  page.free.forEach((id, stack) => {
    const block = doc.block.get(id)
    if (!block || !('page' in block)) return
    if (block.type === 'area') areas.push({ area: block, stack })
    if (block.type !== 'area' || doc.canvas) {
      left = Math.min(left, block.x)
      top = Math.min(top, block.y)
      right = Math.max(right, block.x + block.w)
      bottom = Math.max(bottom, block.y + block.h)
    }
  })
  const wanted = new Set(chosen)
  const picked = areas.some(({ area }) => wanted.has(area.id)) ? areas.filter(({ area }) => wanted.has(area.id)) : doc.canvas ? [] : areas
  const over = doc.canvas ? NAMES_ROOM : 0
  if (picked.length === 0) {
    if (left === Infinity) return [sheetFor({ x: 0, y: 0, w: A4.w - 2 * SHEET_MARGIN, h: A4.h - 2 * SHEET_MARGIN })]
    return [sheetFor({ x: left - WHOLE_ROOM, y: top - WHOLE_ROOM, w: right - left + 2 * WHOLE_ROOM, h: bottom - top + 2 * WHOLE_ROOM }, undefined, over)]
  }
  // Top to bottom, then left to right; two on the very same spot in the order the board holds them.
  picked.sort((a, b) => a.area.y - b.area.y || a.area.x - b.area.x || a.stack - b.stack)
  // A group's own edge prints, so there is room round it too.
  const room = doc.canvas ? WHOLE_ROOM : 0
  return picked.map(({ area }) => sheetFor({ x: area.x - room, y: area.y - room, w: area.w + 2 * room, h: area.h + 2 * room }, area.id, over))
}
