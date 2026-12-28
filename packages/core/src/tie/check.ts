// What a fastening may point at (a block's `tie`), checked the same way as a note is opened (validate/refs.ts), as a
// change is made (apply.ts) and as two versions are merged (sync/merge.ts).
import type { ErrorCode } from '../validate/errors.js'
import { isEndless, isLong, tieOf, type Block, type FreeBlock, type Id, type Page, type Tie } from '../schema/doc.js'

/** Why a fastening does not hold: what it points at, and what to do instead. */
export interface TieProblem {
  code: ErrorCode
  what: string
  fix: string
}

/**
 * What on a page may be fastened to words. On a note's long page, whatever lies at them: over them, beside a line, below
 * a paragraph. On a page of paper, only what lies over them, as what is put anywhere else on paper stays there; and as a
 * text runs on from page to page, its words may be on another page than its box. On a board, nothing.
 */
export type TiesOn = 'all' | 'over' | undefined
export function tiesOn(page: Page | undefined): TiesOn {
  return !page || isEndless(page) ? undefined : isLong(page) ? 'all' : 'over'
}

/**
 * What is wrong with `thing` being fastened as `tie` says on a page such as its own (`on`, from tiesOn), if anything: it
 * names a block in a text, on a long page one of that page; and going from text box to text box by what each is fastened
 * to never comes back to it.
 */
export function tieProblem(thing: FreeBlock, tie: Tie, blocks: { get(id: Id): Block | undefined }, on: TiesOn): TieProblem | undefined {
  if (on === undefined) return { code: 'wrong_type', what: "and it lies on a board's page", fix: 'Nothing on a board is fastened to words: leave tie out.' }
  if (on === 'over' && tie.at !== 'over') return { code: 'wrong_type', what: `as what lies ${tie.at} its words, on a page of paper`, fix: 'On pages only what lies over words is fastened to them: leave tie out, and it stays where it lies on the paper.' }
  if (on === 'over' && thing.type === 'frame') return { code: 'wrong_type', what: 'and it is a text on a page of paper', fix: 'On pages a text box stays where it lies: leave tie out.' }
  const text = blocks.get(tie.text)
  if (!text) return { code: 'unknown_id', what: 'which does not exist', fix: 'Fasten it to a block of a text, by its id.' }
  if (!('parent' in text)) return { code: 'bad_ref', what: 'which is not in a text', fix: 'Fasten it to a block in a frame (a paragraph, a table, a picture), not to the frame or to a thing on the page.' }
  const seen = new Set<Id>()
  for (let frame = blocks.get(text.parent); frame?.type === 'frame' && !seen.has(frame.id); ) {
    if (frame.id === thing.id) return { code: 'bad_ref', what: 'and so, in the end, to itself', fix: 'Fasten a text box to a text that is not fastened to it.' }
    if (on === 'all' && frame.page !== thing.page) return { code: 'bad_ref', what: 'which is on another page', fix: 'Fasten it to a text on its own page.' }
    seen.add(frame.id)
    const next: Block | undefined = blocks.get(tieOf(frame)?.text ?? '')
    frame = next && 'parent' in next ? blocks.get(next.parent) : undefined
  }
  return undefined
}
