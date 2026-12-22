// What a fastening may point at (a block's `tie`), checked the same way as a note is opened (validate/refs.ts), as a
// change is made (apply.ts) and as two versions are merged (sync/merge.ts).
import type { Block, FreeBlock, Id, Tie } from '../schema/doc.js'
import type { ErrorCode } from '../validate/errors.js'
import { tieOf } from '../schema/doc.js'

/** Why a fastening does not hold: what it points at, and what to do instead. */
export interface TieProblem {
  code: ErrorCode
  what: string
  fix: string
}

/**
 * What is wrong with `thing` being fastened as `tie` says, if anything: it lies on a note's long page, and names a block
 * in a text of that page; and going from text box to text box by what each is fastened to never comes back to it.
 */
export function tieProblem(thing: FreeBlock, tie: Tie, blocks: { get(id: Id): Block | undefined }, long: boolean): TieProblem | undefined {
  if (!long) return { code: 'wrong_type', what: 'and it does not lie on a long page', fix: "Only a thing on a note's endless sheet is fastened to words: leave tie out." }
  const text = blocks.get(tie.text)
  if (!text) return { code: 'unknown_id', what: 'which does not exist', fix: 'Fasten it to a block of a text, by its id.' }
  if (!('parent' in text)) return { code: 'bad_ref', what: 'which is not in a text', fix: 'Fasten it to a block in a frame (a paragraph, a table, a picture), not to the frame or to a thing on the page.' }
  const seen = new Set<Id>()
  for (let frame = blocks.get(text.parent); frame?.type === 'frame' && !seen.has(frame.id); ) {
    if (frame.id === thing.id) return { code: 'bad_ref', what: 'and so, in the end, to itself', fix: 'Fasten a text box to a text that is not fastened to it.' }
    if (frame.page !== thing.page) return { code: 'bad_ref', what: 'which is on another page', fix: 'Fasten it to a text on its own page.' }
    seen.add(frame.id)
    const next: Block | undefined = blocks.get(tieOf(frame)?.text ?? '')
    frame = next && 'parent' in next ? blocks.get(next.parent) : undefined
  }
  return undefined
}
