// What a note's page leaves as it goes: the changes made since the note was last kept, as operations and what undoes
// them. A page that closes or loads again may write only a little, and only at once, so the changes are left rather than
// the note, and go into it when it is next opened.
//
// The note may be another by then: a write under way as the page went may have come to its end after all, and another
// tab or device may have changed the note. So the changes are left in steps, one for each write not known to have ended,
// and those the note holds already are not put in again; words changed in both places are merged as two devices' are
// (merge.ts), so that nothing either wrote is lost.
import { z } from 'zod'
import { apply, type Applied } from '../apply.js'
import { settleMerged } from '../pages/settle.js'
import type { Doc, Id } from '../schema/doc.js'
import { Op } from '../schema/ops.js'
import { become, difference, sameContent } from './diff.js'
import { merge } from './merge.js'

/**
 * The changes a note's page left, in steps: what makes each, and what undoes it. A stroke has no id of its own, so one
 * rubbed out leaves nothing to tell whether it has been: `strokes` says how many each block of ink whose strokes changed
 * has after the step (null when it is gone).
 */
export const Unkept = z.strictObject({
  steps: z.array(z.strictObject({ ops: z.array(Op), back: z.array(Op), strokes: z.record(z.string(), z.number().nullable()).optional() })),
})
export type Unkept = z.infer<typeof Unkept>

/** How many strokes a block of ink has; null when there is no such block. */
function strokesOf(doc: Doc, id: Id): number | null {
  const block = doc.block.get(id)
  return block?.type === 'ink' ? block.strokes.length : null
}

/**
 * What has changed in a note since it was kept: `versions` are the note as it was last known to be kept, then as each
 * write not known to have ended would keep it, then as it is now. Undefined when nothing has.
 */
export function unkept(versions: readonly Doc[]): Unkept | undefined {
  const steps: Unkept['steps'] = []
  const inks = new Set<Id>()
  for (let at = 1; at < versions.length; at++) {
    const [from, to] = [versions[at - 1]!, versions[at]!]
    const ops = difference(from, to, to.block.changedFrom(from.block))
    if (ops.length === 0) continue
    for (const op of ops) if (op.op === 'stroke') inks.add(op.id)
    steps.push({ ops, back: apply(from, ops).inverse, ...(inks.size > 0 ? { strokes: Object.fromEntries([...inks].map((id) => [id, strokesOf(to, id)])) } : {}) })
  }
  return steps.length > 0 ? { steps } : undefined
}

/** What a transaction comes to, or undefined when the note does not take it. */
function tried(doc: Doc, ops: Op[]): Applied | undefined {
  try {
    return apply(doc, ops)
  } catch {
    return undefined
  }
}

/** Every step undone, the last first. */
const undone = (doc: Doc, steps: Unkept['steps']): Doc | undefined => tried(doc, [...steps].reverse().flatMap((step) => step.back))?.doc

/** Whether a note holds these changes already: undone and made again, they give the very same note. */
function holds(doc: Doc, steps: Unkept['steps']): boolean {
  if (Object.entries(steps.at(-1)?.strokes ?? {}).some(([id, count]) => strokesOf(doc, id) !== count)) return false
  const without = undone(doc, steps)
  const again = without && tried(without, steps.flatMap((step) => step.ops))
  return again !== undefined && sameContent(again.doc, doc)
}

/**
 * A note with what its page left put in, as one change; undefined when it holds it all already. What stands in the way
 * of a change, such as a paragraph taken out elsewhere since, leaves that change out and no other.
 */
export function withUnkept(doc: Doc, { steps }: Unkept): Doc | undefined {
  let had = steps.length
  while (had > 0 && !holds(doc, steps.slice(0, had))) had--
  const missing = steps.slice(had)
  const ops = missing.flatMap((step) => step.ops)
  if (ops.length === 0) return undefined
  const whole = tried(doc, ops)
  if (!whole) return changed(doc, ops.reduce((now, op) => tried(now, [op])?.doc ?? now, doc))
  // The note as it was before both: what was left undone again. Not the note as it is when what the changes touch was
  // changed elsewhere since.
  const before = undone(whole.doc, missing)
  if (!before || sameContent(before, doc)) return whole.doc
  return changed(doc, settleMerged(whole.doc, merge(whole.doc, doc, { base: before, first: 'mine' }).doc))
}

/** A note made to hold what `target` does, as one change; undefined when it does already. */
const changed = (doc: Doc, target: Doc): Doc | undefined => (sameContent(target, doc) ? undefined : become(doc, target).doc)
