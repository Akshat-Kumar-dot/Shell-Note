// What changed on a board's page from one version of its note to the next: what a flowchart's links and a canvas's
// arrows, kept from one version to the next, are worked out again by. Only the parts of the note that the change
// touched are looked at (blocks.ts), so it costs the same on a board of ten steps and on one of 50,000.
import type { Block, Doc, FreeBlock, Id, Page } from '../schema/doc.js'

/** A block of the page as it was before a change and as it is now: none where it came with the change, or went with it. */
export interface Change {
  readonly was?: FreeBlock | undefined
  readonly now?: FreeBlock | undefined
}

/** A block, when it lies on a page itself (not in a text box there). */
export const freeOn = (block: Block | undefined, pageId: Id): FreeBlock | undefined => (block && 'page' in block && block.page === pageId ? block : undefined)

/**
 * The blocks of a page that changed, came or went, from one version of a note to the next: none (undefined) when the
 * page's list holds the same blocks in another order.
 */
export function pageChanges(before: Doc, doc: Doc, pageId: Id, was: Page, now: Page): Map<Id, Change> | undefined {
  const out = new Map<Id, Change>()
  for (const id of doc.block.changedFrom(before.block)) {
    const change = { was: freeOn(before.block.get(id), pageId), now: freeOn(doc.block.get(id), pageId) }
    if (change.was || change.now) out.set(id, change)
  }
  if (was.free === now.free) return out
  const [a, b] = [was.free, now.free]
  let [i, j] = [0, 0]
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++
      j++
      continue
    }
    const [went, came] = [i < a.length ? out.get(a[i]!) : undefined, j < b.length ? out.get(b[j]!) : undefined]
    if (went && !went.now) i++
    else if (came && !came.was) j++
    else return undefined
  }
  return out
}
