// A step taken out of the middle of a chart: the links that ran into it run on to where it led, so that A → B → C
// becomes A → C. Only where that is clear, a step that led one way; a decision, with several ways out, leaves the links
// to it to go with it, as a step that led nowhere does. The same rule for every way a step is taken out (the Delete
// key, the command line, the app's AI), and for what an AI edit may change around what is chosen (ai/scope.ts).
import { linkingTo } from '../draft.js'
import type { Doc, Id, Link, NodeBlock } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'

/** A step taken out, as it was; undefined for a step that stays. */
export type Gone = (id: Id) => NodeBlock | undefined

/**
 * Where a link to a step taken out runs on to: where that step led, when it led one way, followed through other steps
 * taken out. Undefined when it led nowhere, more than one way, or round among steps taken out.
 */
function onward(id: Id, gone: Gone): Id | undefined {
  const seen = new Set<Id>()
  for (let at = id; ; ) {
    const step = gone(at)
    if (step === undefined) return at
    if (seen.has(at)) return undefined
    seen.add(at)
    const to = step.to ?? []
    if (to.length !== 1) return undefined
    at = to[0]!.node
  }
}

/**
 * The links of step `self` once the steps `gone` names are taken out. A link to a step that stays is kept. A link to a
 * step taken out runs on to where it led, with its own words and look, unless that is `self` or a step `self` already
 * links to; else it goes.
 */
export function linksPast(self: Id, links: readonly Link[], gone: Gone): Link[] {
  const linked = new Set(links.flatMap((link) => (gone(link.node) === undefined ? [link.node] : [])))
  return links.flatMap((link) => {
    if (gone(link.node) === undefined) return [link]
    const to = onward(link.node, gone)
    if (to === undefined || to === self || linked.has(to)) return []
    linked.add(to)
    return [{ ...link, node: to }]
  })
}

/** What taking steps out joins: the updates of the steps that stay, and each new link, from → to. */
export interface Joins {
  ops: Op[]
  joined: { from: Id; to: Id }[]
}

/**
 * The steps that stay, joined across the steps of `ids` taken out: an update of each step a link of which now runs on,
 * to go before the removal, so that one undo puts it all back. The removal itself takes the links that run on nowhere,
 * as it always has. Only the steps that led into those taken out are read, through what points to what.
 */
export function joinAcross(doc: Doc, ids: readonly Id[]): Joins {
  const going = new Set(ids)
  const gone: Gone = (id) => {
    const block = going.has(id) ? doc.block.get(id) : undefined
    return block?.type === 'node' ? block : undefined
  }
  const into = new Set<Id>()
  for (const id of going) if (gone(id) !== undefined) for (const from of linkingTo(doc.block, id)) if (!going.has(from)) into.add(from)
  const joins: Joins = { ops: [], joined: [] }
  for (const id of into) {
    const step = doc.block.get(id)
    if (step?.type !== 'node') continue
    const links = step.to ?? []
    const to = linksPast(id, links, gone)
    const made = to.filter((link) => !links.some((old) => old.node === link.node))
    if (made.length === 0) continue
    joins.ops.push({ op: 'update', id, set: { to } })
    for (const link of made) joins.joined.push({ from: id, to: link.node })
  }
  return joins
}
