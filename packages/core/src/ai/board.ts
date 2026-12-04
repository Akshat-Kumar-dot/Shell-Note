// What a request to the app's own AI shows of a board (protocol v1.2). What is chosen comes first; then the steps
// linked to it, nearest first (the steps it links to, then those linking to it, then theirs), until BOARD_SHOWN are
// shown in all; with nothing chosen, the steps in view, the nearest its middle first. Each is found through what
// points to what and the board's squares, never by looking at every block, so a request costs the same, in time and in
// what the model reads, on a board of 50 steps or 50,000.
//
// Also here: the requests on a board that code reads with no model (tier 0), a link between two steps and a new empty
// step, with the steps they name in words chosen with them.
import { SHAPE_NAMES, STEP_WORDS, stepsNamed } from '../board/named.js'
import { SHAPE_WORDS } from '../board/shape.js'
import { linkingTo, placedNear } from '../draft.js'
import type { Box } from '../ink/geometry.js'
import type { Block, Doc, Id, NodeBlock, NodeShape } from '../schema/doc.js'
import type { AiOp } from '../schema/protocol.js'
import type { Selection } from '../select/selection.js'
import type { Aliases } from './alias.js'

/** The most steps a request on a board shows the model, what is chosen among them. */
export const BOARD_SHOWN = 60

/** Where a block lies on the board, for putting what is chosen in order: its own place, or its text column's. */
function placeOf(doc: Doc, block: Block): { x: number; y: number } {
  if ('page' in block) return block
  const frame = doc.block.get(block.parent)
  return frame && 'page' in frame ? frame : { x: 0, y: 0 }
}

/**
 * What is chosen on a board, in reading order: top to bottom, then left to right, the words of a text column in its
 * own order. A text column chosen stands for its words, as a block of text chosen does; the blocks words are chosen
 * in come too. Only these are put in order, never the whole board.
 */
export function chosenInOrder(doc: Doc, selection: Selection): Id[] {
  const out: { id: Id; x: number; y: number; at: number }[] = []
  const seen = new Set<Id>()
  const take = (id: Id): void => {
    const block = doc.block.get(id)
    if (!block || seen.has(id)) return
    seen.add(id)
    if (block.type === 'frame') {
      for (const kid of block.kids) take(kid)
      return
    }
    const place = placeOf(doc, block)
    const frame = 'parent' in block ? doc.block.get(block.parent) : undefined
    out.push({ id, x: place.x, y: place.y, at: frame?.type === 'frame' ? frame.kids.indexOf(id) : 0 })
  }
  for (const id of selection.blocks) take(id)
  for (const piece of selection.words ?? (selection.range ? [selection.range] : [])) take(piece.block)
  return out.sort((a, b) => a.y - b.y || a.x - b.x || a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((entry) => entry.id)
}

/**
 * The steps a request on a board shows besides what is chosen (NEAR): the steps linked to the chosen steps, nearest
 * first, or with nothing chosen, the steps in `view`, nearest its middle first; BOARD_SHOWN at most with what is
 * chosen. None with nothing chosen and no view (a request from outside the board's screen).
 */
export function boardNear(doc: Doc, chosen: readonly Id[], view?: Box): Id[] {
  const shown = new Set(chosen)
  const room = BOARD_SHOWN - shown.size
  if (room <= 0) return []
  const near: Id[] = []
  const node = (id: Id): NodeBlock | undefined => {
    const block = doc.block.get(id)
    return block?.type === 'node' ? block : undefined
  }
  const inPlace = (a: Id, b: Id): number => {
    const [one, two] = [node(a)!, node(b)!]
    return one.y - two.y || one.x - two.x || (a < b ? -1 : a > b ? 1 : 0)
  }
  if (chosen.length > 0) {
    // Ring after ring of links, out and in, from the chosen steps.
    let ring = chosen.filter((id) => node(id) !== undefined)
    while (ring.length > 0 && near.length < room) {
      const next: Id[] = []
      for (const id of ring) {
        const out = (node(id)!.to ?? []).map((link) => link.node).filter((other) => node(other) !== undefined)
        const into = linkingTo(doc.block, id).filter((other) => node(other) !== undefined).sort(inPlace)
        for (const other of [...out, ...into]) {
          if (shown.has(other)) continue
          shown.add(other)
          near.push(other)
          next.push(other)
          if (near.length === room) return near
        }
      }
      ring = next
    }
    return near
  }
  const page = doc.pages[0]
  if (view === undefined || page === undefined) return []
  const middle = { x: view.x + view.w / 2, y: view.y + view.h / 2 }
  const away = (step: NodeBlock): number => Math.hypot(step.x + step.w / 2 - middle.x, step.y + step.h / 2 - middle.y)
  return placedNear(doc.block, page, view)
    .flatMap((id) => {
      const step = node(id)
      return step ? [{ id, away: away(step) }] : []
    })
    .sort((a, b) => a.away - b.away || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, room)
    .map((entry) => entry.id)
}

/**
 * One step as the model reads it: its shape, its words, then the steps it links to by their aliases, with the words
 * on each link, and how many it links to that are not shown: box Write the draft → b, c "no", 1 not shown.
 */
export function stepLine(step: NodeBlock, alias: (id: Id) => string | undefined, max: number): string {
  const one = (text: string, most: number): string => {
    const flat = text.replace(/\s*\n\s*/gu, ' ').trim()
    return flat.length > most ? `${flat.slice(0, most)}…` : flat
  }
  const links = step.to ?? []
  const named = links.flatMap((link) => {
    const to = alias(link.node)
    return to === undefined ? [] : [link.label === undefined ? to : `${to} "${one(link.label, 40).replace(/"/gu, "'")}"`]
  })
  const hidden = links.length - named.length
  const ways = [...named, ...(hidden > 0 ? [`${hidden} not shown`] : [])]
  return `${step.shape} ${one(step.md, max) || '(empty)'}${ways.length > 0 ? ` → ${ways.join(', ')}` : ''}`
}

/** The middle of what the person is looking at, where a new flowchart or step goes. */
export function middleOf(view: Box): { x: number; y: number } {
  return { x: Math.round(view.x + view.w / 2), y: Math.round(view.y + view.h / 2) }
}

// ----- what code reads on a board with no model ---------------------------------------------

/** Words that point at the chosen step: "this", "it", "this step". */
const POINTED = /^(?:it|this|that|this\s+one|(?:this|that)\s+(?:step|box|node|card|shape))$/u
/** "link these", "connect the two": the two steps chosen, the first in reading order to the second. */
const BOTH = /^(?:link|connect|join)\s+(?:up\s+)?(?:these|those|them|both|the\s+two)(?:\s+two)?(?:\s+(?:steps|boxes|nodes|cards))?(?:\s+(?:up|together))?$/u
/** "link this to Publish", "connect Draft and Review", "link to Publish". */
const LINK = /^(?:link|connect|join|point)\s+(?:up\s+)?(.+)$/u
/** "add an arrow from Draft to Publish". */
const ARROW = /^(?:add|draw|make|put)\s+(?:a|an)\s+(?:link|arrow|line|connection)\s+from\s+(.+)$/u
/** A kind of step a new one may be: any step, or one of a shape. */
const KINDS = [...STEP_WORDS, ...SHAPE_NAMES].filter((word) => word !== 'shape').sort((a, b) => b.length - a.length)
/** "add a step after this", "add a decision below Review", "add a step". */
const NEW_STEP = new RegExp(`^(?:add|insert|put|create|draw)\\s+(?:(?:a|an|another|one|more|new|empty|blank)\\s+)*(${KINDS.join('|')})(?:\\s+(?:(here)|(after|before|below|above|under|beneath|next\\s+to|following)\\s+(.+)))?$`, 'u')

/** A request as these readings take it: in small letters, without "please" or a full stop at its end. */
const asked = (instruction: string): string =>
  instruction
    .toLowerCase()
    .replace(/\b(?:please|pls|plz)\b/gu, ' ')
    .replace(/[\s.!]+$/u, '')
    .replace(/\s+/gu, ' ')
    .trim()

/** A link a request asks for: between the two steps chosen, or each way its words split into the step it leaves and the step it points to. */
type LinkAsked = 'both' | { from: string; to: string }[]

/** A link a request asks for, or undefined when it asks for none. */
export function linkAsked(instruction: string): LinkAsked | undefined {
  const text = asked(instruction)
  if (BOTH.test(text)) return 'both'
  const arrow = ARROW.exec(text)
  const rest = arrow?.[1] ?? LINK.exec(text)?.[1]
  if (rest === undefined) return undefined
  // "link to Publish": from the step chosen.
  const to = /^(?:to|with|at|onto)\s+(.+)$/u.exec(rest)
  if (to && !arrow) return [{ from: 'this', to: to[1]! }]
  const splits = [...rest.matchAll(arrow ? /\sto\s/gu : /\s(?:to|with|and|at|onto|into)\s/gu)].map((m) => ({ from: rest.slice(0, m.index), to: rest.slice(m.index + m[0].length) }))
  return splits.length > 0 ? splits : undefined
}

/** A new step a request asks for: where it goes, by the step it follows or comes before ("this" or its words), and its shape. */
interface StepAsked {
  at: 'after' | 'before' | 'here'
  place?: string
  shape?: NodeShape
}

/** A new empty step a request asks for, or undefined when it asks for none. */
export function stepAsked(instruction: string): StepAsked | undefined {
  const m = NEW_STEP.exec(asked(instruction))
  if (!m) return undefined
  const kind = m[1]!
  const shape = STEP_WORDS.has(kind) ? undefined : SHAPE_WORDS[kind]
  const at = m[2] ? 'here' : m[3] === undefined || !/^(?:before|above)$/u.test(m[3]) ? 'after' : 'before'
  return { at, ...(m[4] === undefined ? {} : { place: m[4] }), ...(shape === undefined ? {} : { shape }) }
}

const one = <T>(found: readonly T[]): T | undefined => (found.length === 1 ? found[0] : undefined)

/**
 * The two steps of a link, among `steps`, "this" being the step `chosen` holds (or with two chosen, the one the other
 * side does not name): the one way the words split whose sides each name one step. Undefined when none does, or when
 * more than one does and they differ: code never guesses.
 */
function linkSides(splits: readonly { from: string; to: string }[], steps: readonly NodeBlock[], chosen: readonly NodeBlock[]): { from: NodeBlock; to: NodeBlock } | undefined {
  const without = (all: readonly NodeBlock[], step: NodeBlock | undefined): NodeBlock[] => all.filter((each) => each !== step)
  const lone = chosen.length === 1 ? chosen[0] : undefined
  const found: { from: NodeBlock; to: NodeBlock }[] = []
  for (const split of splits) {
    const thisFrom = POINTED.test(split.from)
    const thisTo = POINTED.test(split.to)
    if (thisFrom && thisTo) continue
    let from: NodeBlock | undefined
    let to: NodeBlock | undefined
    if (thisFrom) {
      to = one(stepsNamed(without(steps, lone), split.to))
      from = lone ?? one(without(chosen, to))
    } else if (thisTo) {
      from = one(stepsNamed(without(steps, lone), split.from))
      to = lone ?? one(without(chosen, from))
    } else {
      to = one(stepsNamed(steps, split.to))
      from = one(stepsNamed(without(steps, to), split.from))
    }
    if (from && to && from !== to && !found.some((each) => each.from === from && each.to === to)) found.push({ from, to })
  }
  return one(found)
}

/** The steps among `ids`, in that order. */
function stepsOf(doc: Doc, ids: Iterable<Id>): NodeBlock[] {
  const out: NodeBlock[] = []
  for (const id of ids) {
    const block = doc.block.get(id)
    if (block?.type === 'node') out.push(block)
  }
  return out
}

/**
 * On a board, the steps a request to link steps, or to add one beside a step, names in words, chosen with what is: as
 * "all headings" chooses the headings (select/kind.ts), only the person's request widens a selection this way. Each is
 * found among what is chosen, the steps linked to it and the steps in `view`; one that two steps fit is not chosen.
 */
export function chooseNamed(doc: Doc, selection: Selection, instruction: string, view?: Box): Selection {
  if (doc.kind !== 'board') return selection
  const link = linkAsked(instruction)
  const step = link === undefined ? stepAsked(instruction) : undefined
  if (link === undefined && (step?.place === undefined || POINTED.test(step.place))) return selection
  if (link === 'both') return selection
  const ids = chosenInOrder(doc, selection)
  const page = doc.pages[0]
  const around = new Set([...ids, ...boardNear(doc, ids, view), ...(view && page !== undefined ? placedNear(doc.block, page, view) : [])])
  const steps = stepsOf(doc, around)
  const named = link ? Object.values(linkSides(link, steps, stepsOf(doc, ids)) ?? {}) : [one(stepsNamed(steps, step!.place!))]
  const more = named.flatMap((each) => (each && !ids.includes(each.id) ? [each.id] : []))
  return more.length === 0 ? selection : { ...selection, blocks: [...selection.blocks, ...more] }
}

/** The steps chosen whole, and with them the steps a request may name: those the model is shown (NEAR). */
function shownOf(doc: Doc, aliases: Aliases): { chosen: NodeBlock[]; steps: NodeBlock[] } {
  const chosen = stepsOf(doc, aliases.selected.filter((s) => s.words === undefined).map((s) => s.id))
  return { chosen, steps: [...chosen, ...stepsOf(doc, aliases.near.map((n) => n.id))] }
}

/**
 * A link a request asks for, in alias terms, when code can make it with no model: from a step chosen to a step the
 * request names, or between the two steps chosen ("link these"). Undefined to leave it to the model.
 */
export function linkOps(link: LinkAsked, doc: Doc, aliases: Aliases): AiOp[] | undefined {
  const { chosen, steps } = shownOf(doc, aliases)
  const sides = link === 'both' ? (aliases.selected.length === 2 && chosen.length === 2 ? { from: chosen[0]!, to: chosen[1]! } : undefined) : linkSides(link, steps, chosen)
  // The step a link leaves changes, so it must be chosen (ai/scope.ts).
  if (!sides || !chosen.includes(sides.from)) return undefined
  return [{ op: 'link', from: aliases.alias(sides.from.id)!, to: aliases.alias(sides.to.id)! }]
}

/**
 * A new empty step a request asks for, in alias terms, ready for its words: after or before the step chosen or the
 * step it names, or with nothing chosen where the person is looking. Undefined to leave it to the model.
 */
export function newStepOps(step: StepAsked, doc: Doc, aliases: Aliases): AiOp[] | undefined {
  const { chosen, steps } = shownOf(doc, aliases)
  const shape = step.shape === undefined ? {} : { shape: step.shape }
  if (step.at === 'here' || (step.place === undefined && aliases.selected.length === 0)) return [{ op: 'insert', kind: 'step', at: 'here', content: '', ...shape }]
  const lone = aliases.selected.length === 1 ? one(chosen) : undefined
  const place = step.place === undefined || POINTED.test(step.place) ? lone : one(stepsNamed(steps, step.place))
  if (!place) return undefined
  return [{ op: 'insert', kind: 'step', at: step.at, ref: aliases.alias(place.id)!, content: '', ...shape }]
}
