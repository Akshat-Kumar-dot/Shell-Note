// Words beside a picture in a text. A picture that stands at one side of its text (`wrap`, file format version 10) has
// the words after it beside it, down to its foot; so where those words break depends on the picture, and where the
// picture lies on the words above it. What draws only some of a text's blocks (a page of a print) draws them from the
// last block that lies clear of every picture: then all of them break and lie just as they did in the whole text.
import type { Block, Doc, Id } from '@shellnote/core'

/** The room a picture keeps below it, in units: 0.4 of the text's 11 pt type (theme.css). */
const BELOW = 155

/** Whether a block is a picture at one side of its text. */
export const atSide = (block: Block | undefined): boolean => block?.type === 'image' && 'parent' in block && block.wrap !== undefined

/**
 * For each block of a text, by its number, the number of the block to draw from: itself, when no picture lies beside
 * it, else the last block above that has none beside it. `lies` gives where a block lies down its text, or nothing.
 */
export function drawnFrom(doc: Doc, kids: readonly Id[], lies: (id: Id) => { top: number; bottom: number } | undefined): number[] {
  const out: number[] = []
  let from = 0
  /** How far down the pictures so far reach. */
  let foot = -Infinity
  kids.forEach((id, i) => {
    const at = lies(id)
    const side = atSide(doc.block.get(id))
    if (at && !side && at.top >= foot) from = i
    if (at && side) foot = Math.max(foot, at.bottom + BELOW)
    out.push(from)
  })
  return out
}
