// What a hand does on a board, by the board's kind: a flowchart's steps joined by links code runs from side to side, or
// a canvas's cards and groups joined by arrows from the very sides they are drawn from and let go at. The board's view
// (BoardView.tsx) takes the presses and draws; what they mean is said here, once for each kind.
import {
  alongWith, apply, arrowRoute, CARD, cardAt, cardUnder, drawArrowOps, facing, isLinked, joinNewOps, joinOps, LEAST_CARD, linkRoute, moveArrowOps, moveCardOps, moveEndOps, moveOps, newCardOps, nodeSize,
  portOf, routeLink, sideNear, sidePoint, type Box, type Doc, type DrawnLink, type FreeBlock, type Id, type LinkedBlock, type NodeBlock, type Op, type Point, type Route, type Side,
} from '@shellnote/core'
import { toDot } from './camera.js'
import { boxOf, type Drawing } from './near.js'

/** A link being drawn, from a side of a step or a card when it began at one of its points, or one of its ends moved. */
export type Joining = { kind: 'link'; from: Id; side?: Side | undefined } | { kind: 'end'; link: { from: Id; to: Id }; end: 'from' | 'to' }

/** The step or the card a link in hand keeps: the one it leaves, or the one at the end that stays. */
export const fixedOf = (joining: Joining): Id => (joining.kind === 'link' ? joining.from : joining.end === 'to' ? joining.link.from : joining.link.to)

/** What is made at the bare end of a link: its operations, and the step or the card made. */
export interface Made {
  ops: Op[]
  id: Id
}

export interface Hand {
  /** What a link joins under a press: the step or the card pressed, or the one the ink pressed is on. */
  joins(doc: Doc, block: FreeBlock | undefined): LinkedBlock | undefined
  /** What a link let go at a point joins. `reach`: how far from it a card or a group's edge may lie. */
  under(drawing: Drawing, doc: Doc, page: Id, point: Point, reach: number, except: Id): LinkedBlock | undefined
  /** Where one of the four points where links join lies. */
  port(block: FreeBlock, box: Box, side: Side): Point
  /** The blocks that go along when some are moved: they are drawn where they are going. */
  along(doc: Doc, owners: readonly FreeBlock[]): ReadonlySet<Id>
  moves(doc: Doc, owners: readonly FreeBlock[], dx: number, dy: number): Op[]
  /** A drag's way taken to the dots of the paper: `lead`, the block pressed. */
  toDots(owners: readonly FreeBlock[], lead: Box, dx: number, dy: number): [number, number]
  /** The smallest a corner makes a block; undefined when only its width is sized. */
  least(block: FreeBlock): { w: number; h: number } | undefined
  /** A link's path with its ends' boxes where a drag is taking them. */
  route(doc: Doc, link: DrawnLink, from: Box | undefined, to: Box | undefined): Route
  /** The point a link let go on a block would join it by; none when nothing would be joined. */
  lands(doc: Doc, joining: Joining, onto: LinkedBlock, point: Point): Point | undefined
  /** The change that joins them. */
  join(doc: Doc, joining: Joining, onto: LinkedBlock, point: Point): Op[]
  /** A link let go on the bare board: a new step or card there, joined. `free`: off the dots. */
  joinNew(doc: Doc, page: Id, joining: Extract<Joining, { kind: 'link' }>, point: Point, free: boolean, fresh: () => Id): Made | undefined
}

const stepOf = (doc: Doc, block: FreeBlock | undefined): NodeBlock | undefined => {
  if (block?.type === 'node') return block
  if (block?.type !== 'ink' || block.on === undefined) return undefined
  const on = doc.block.get(block.on)
  return on?.type === 'node' ? on : undefined
}

/** The smallest a corner makes a picture: 5 mm on its shorter side. */
const MIN_SIDE = 500

/** A flowchart: steps, their middles on the dots, and links whose sides code chooses. */
export const chartHand: Hand = {
  joins: stepOf,
  under: (drawing, doc, _page, point, _reach, except) => drawing.stepAt(doc, point.x, point.y, new Set([except])),
  port: (block, box, side) => portOf(block.type === 'node' ? block.shape : 'box', box, side),
  along: (_doc, owners) => new Set(owners.map((owner) => owner.id)),
  // A step with the ink on it, the rest as they are.
  moves: (doc, owners, dx, dy) => {
    if (dx === 0 && dy === 0) return []
    const steps = new Set(owners.filter((block) => block.type === 'node').map((block) => block.id))
    const ops = moveOps(doc, steps, dx, dy)
    for (const block of owners) {
      if (block.type === 'node' || (block.type === 'ink' && block.on !== undefined && steps.has(block.on))) continue
      ops.push({ op: 'move', id: block.id, to: { page: block.page, x: block.x + dx, y: block.y + dy } })
    }
    return ops
  },
  toDots: (owners, _lead, dx, dy) => {
    const step = owners.find((owner) => owner.type === 'node')
    if (!step) return [dx, dy]
    const [x, y] = [step.x + step.w / 2, step.y + step.h / 2]
    return [toDot(x + dx) - x, toDot(y + dy) - y]
  },
  // A text box is sized across: its words fill its height.
  least: (block) => (block.type === 'node' ? nodeSize(block.shape, block.md) : block.type === 'frame' ? undefined : { w: MIN_SIDE, h: MIN_SIDE }),
  route: (doc, link, a, b) => {
    const [from, to] = [doc.block.get(link.from) as NodeBlock, doc.block.get(link.to) as NodeBlock]
    return routeLink({ shape: from.shape, box: a ?? from }, { shape: to.shape, box: b ?? to }, link.flow, link.link.path)
  },
  lands: (doc, joining, onto) => {
    if (joining.kind === 'link') return linkRoute(doc, joining.from, onto.id)?.points.at(-1)
    const { link, end } = joining
    const ops = moveEndOps(doc, link.from, link.to, end, onto.id)
    if (ops.length === 0) return undefined
    try {
      const after = apply(doc, ops).doc
      return end === 'to' ? linkRoute(after, link.from, onto.id)?.points.at(-1) : linkRoute(after, onto.id, link.to)?.points[0]
    } catch {
      return undefined
    }
  },
  join: (doc, joining, onto) => (joining.kind === 'link' ? joinOps(doc, joining.from, onto.id) : moveEndOps(doc, joining.link.from, joining.link.to, joining.end, onto.id)),
  joinNew: (doc, _page, joining, point, free, fresh) => {
    const id = fresh()
    const ops = joinNewOps(doc, joining.from, point, free, id)
    return ops && { ops, id }
  },
}

/** A box with its top-left corner on the nearest dot. */
export const onDots = (box: Box): Box => ({ ...box, x: toDot(box.x), y: toDot(box.y) })

/** A box with each of its edges on the nearest dot. */
export function edgesOnDots(box: Box): Box {
  const [x, y] = [toDot(box.x), toDot(box.y)]
  return { x, y, w: toDot(box.x + box.w) - x, h: toDot(box.y + box.h) - y }
}

/** The side an arrow leaves its card by: the one it was drawn from, or the one that faces where it is going. */
const outOf = (doc: Doc, joining: Extract<Joining, { kind: 'link' }>, point: Point): Side => joining.side ?? sideNear(boxOf(doc.block.get(joining.from) as FreeBlock), point)

/** A canvas: cards and groups, their corners on the dots, and arrows between the sides a hand chose. */
export const canvasHand: Hand = {
  joins: (doc, block) => {
    if (isLinked(block, true)) return block
    const on = block?.type === 'ink' && block.on !== undefined ? doc.block.get(block.on) : undefined
    return isLinked(on, true) ? on : undefined
  },
  under: (_drawing, doc, page, point, reach, except) => cardUnder(doc, page, point.x, point.y, reach, except),
  port: (_block, box, side) => sidePoint(box, side),
  along: (doc, owners) => alongWith(doc, owners.map((owner) => owner.id)),
  moves: (doc, owners, dx, dy) => moveCardOps(doc, owners.map((owner) => owner.id), dx, dy),
  toDots: (_owners, lead, dx, dy) => [toDot(lead.x + dx) - lead.x, toDot(lead.y + dy) - lead.y],
  least: (block) => (block.type === 'image' || block.type === 'math' ? { w: MIN_SIDE, h: MIN_SIDE } : LEAST_CARD),
  route: (doc, link, a, b) => arrowRoute(a ?? (doc.block.get(link.from) as FreeBlock), b ?? (doc.block.get(link.to) as FreeBlock), link.link),
  lands: (doc, joining, onto, point) => (canvasHand.join(doc, joining, onto, point).length === 0 ? undefined : sidePoint(boxOf(onto), sideNear(boxOf(onto), point))),
  join: (doc, joining, onto, point) => {
    const side = sideNear(boxOf(onto), point)
    return joining.kind === 'link' ? drawArrowOps(doc, joining.from, outOf(doc, joining, point), onto.id, side) : moveArrowOps(doc, joining.link.from, joining.link.to, joining.end, onto.id, side)
  },
  joinNew: (doc, page, joining, point, free, fresh) => {
    const from = doc.block.get(joining.from)
    if (!isLinked(from, true)) return undefined
    const out = outOf(doc, joining, point)
    const into = facing(boxOf(from), out, point)
    const box = cardAt(point, into, CARD)
    const [id, words] = [fresh(), fresh()]
    const card = newCardOps(page, free ? box : onDots(box), id, words)
    return { ops: [...card, ...drawArrowOps(apply(doc, card).doc, from.id, out, id, into)], id }
  },
}

export const handOf = (doc: Doc): Hand => (doc.canvas ? canvasHand : chartHand)
