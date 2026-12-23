// The note's words and steps, for the status line. A note is counted whole once; then each version of it the store
// gives is counted from the one before, by the blocks its change changed, so a change on a note of 50,000 blocks counts
// the few blocks it changed rather than walking all of them.
import { holdsInk, parseInline, plainText, textOf, type Block, type Doc, type Id } from '@shellnote/core'

export interface Counts {
  /** The words of every block, a board's steps among them. */
  readonly words: number
  /** How many steps a board has; a canvas's cards. */
  readonly steps: number
}

/** Each block's words, counted once for each version of it: a block not changed keeps its count (blocks are never changed in place). */
const counted = new WeakMap<Block, number>()

/** How many words a block holds. */
export function wordsIn(block: Block | undefined): number {
  if (!block) return 0
  let count = counted.get(block)
  if (count === undefined) {
    // A board's step holds words too.
    count = (block.type === 'node' ? plainText(parseInline(block.md)) : textOf(block)).match(/\S+/gu)?.length ?? 0
    counted.set(block, count)
  }
  return count
}

/** Each version of a note's counts, kept while that version is. */
const kept = new WeakMap<Doc, Counts>()

/** A note's counts: kept from its change, or counted whole. */
export function countsOf(doc: Doc): Counts {
  let counts = kept.get(doc)
  if (counts === undefined) {
    let words = 0
    let steps = 0
    const canvas = doc.canvas === true
    for (const block of doc.block.list()) {
      words += wordsIn(block)
      if (holdsInk(block, canvas)) steps++
    }
    counts = { words, steps }
    kept.set(doc, counts)
  }
  return counts
}

const blockIn = (doc: Doc, id: Id): Block | undefined => (doc.block.has(id) ? doc.block.get(id) : undefined)

/**
 * The counts of `after`, the note `before` became by a change, from those of `before`: each block the change named in
 * `changed` taken off as it was and put on as it is. Nothing when `before` was never counted: `after` is then counted
 * whole when it is shown.
 */
export function countChange(before: Doc, after: Doc, changed: Iterable<Id>): void {
  const was = kept.get(before)
  if (was === undefined || kept.has(after)) return
  let { words, steps } = was
  const canvas = after.canvas === true
  for (const id of changed) {
    const a = blockIn(before, id)
    const b = blockIn(after, id)
    if (a === b) continue
    words += wordsIn(b) - wordsIn(a)
    steps += Number(holdsInk(b, canvas)) - Number(holdsInk(a, canvas))
  }
  kept.set(after, { words, steps })
}
