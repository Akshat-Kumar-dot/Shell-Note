// What a stroke of the pen becomes on a board as it lifts, after a scratch-out (which erases ink, as on any page), in
// this order: a shape the pen was held still for becomes a step of that shape; a stroke from a step to another step,
// lying mostly outside the two, becomes a link from the step it began on to the one it ended on, unless an arrow's head
// says the other way; a stroke begun on a step and lying mostly on it is that step's ink, which moves and goes with it;
// anything else is ink on the board. Nothing of the stroke is kept by what it becomes: a step is drawn by its own
// outline, a link runs as every link does (route.ts), from the middle of a side code chooses. No stroke is ever sorted
// into words, drawing or junk: a step comes only from a shape asked for by a pause at the end, a link only from where a
// stroke began and ended, and writing on a step stays ink, never read into words. On a canvas a stroke from a card to
// another becomes an arrow between the sides it began and ended at, one written on a card is that card's ink, and a held
// shape stays the shape. Units are 0.01 mm.
import { boxOf, pathLength, respace, type Box } from '../ink/geometry.js'
import { drawShape } from '../ink/shapes.js'
import type { Doc, FreeBlock, Id, NodeBlock, NodeShape, ShapeKind } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import { cardUnder, drawArrowOps, sideNear } from './canvas.js'
import { insideShape, nodeAt } from './hit.js'
import { drawnBox, joinOps } from './making.js'

type XY = { x: number; y: number }

/** A stroke lifted on a board, as the pen gives it. */
export interface PenStroke {
  /** Its points on the board: as drawn, or as the shape it was held into, stretched by the pen. */
  points: readonly XY[]
  /** The shape the pen was held still into at its end, asked for by that pause: its kind and its key points. */
  held?: { kind: ShapeKind; key: readonly number[] } | undefined
  /** Where an arrow's head points, when the stroke is an arrow: the end a link leads to. Asked only of a stroke that joins two steps. */
  head?: (() => XY | undefined) | undefined
}

/** What a stroke on a board becomes. */
export type PenOnBoard =
  /** A shape held still for: a step of that shape over the box it was drawn in, with no words yet. */
  | { kind: 'step'; shape: NodeShape; box: Box }
  /** A stroke from a step to another: the change that joins them, none when they are joined that way already. */
  | { kind: 'link'; from: Id; to: Id; ops: Op[] }
  /** Written on a step: that step's ink. */
  | { kind: 'on'; step: Id }
  /** Anything else: ink on the board, as in a sketch. */
  | { kind: 'ink' }

/**
 * The least a closed shape held still is drawn across, on the screen, to become a step: 8 mm. Smaller, it is a letter
 * written with a rest at its end (an o, a 0, a D), and stays as written. The pen gives it in the board's units, at the
 * zoom it was drawn at.
 */
export const LEAST_STEP = 800

/** A share of a stroke's length, past which it lies mostly somewhere. */
const MOSTLY = 0.5
/** How far apart the points are that measure how much of a stroke lies where: 0.5 mm. */
const MEASURE = 50

/**
 * What a stroke lifted on a board's page becomes. `reach`: how close an end of a stroke may come to a step, outside its
 * outline, to count as on it for a link. `free`: a step made from a shape keeps its middle where it was drawn, off the
 * dots of the paper (Alt held). `least`: how far across a held shape must be to become a step, in the board's units
 * (LEAST_STEP at the zoom it was drawn at).
 */
export function penOnBoard(doc: Doc, page: Id, stroke: PenStroke, options: { reach?: number; free?: boolean; least?: number } = {}): PenOnBoard {
  const made = stroke.held && !doc.canvas && heldStep(stroke.held, options.free ?? false, options.least ?? 0)
  if (made) return { kind: 'step', ...made }
  const link = doc.canvas ? (stroke.held && stroke.held.kind !== 'arrow' && stroke.held.kind !== 'line' ? undefined : arrowOf(doc, page, stroke, options.reach ?? 0)) : linkOf(doc, page, stroke, options.reach ?? 0)
  if (link) return link
  const on = writtenOn(doc, page, stroke.points)
  return on ? { kind: 'on', step: on } : { kind: 'ink' }
}

/**
 * The step a stroke is written on: the one in front whose outline holds the point it began at, when most of its length
 * lies inside that outline. Only ink written so is a step's: nothing becomes a step's by being dragged onto it, nor by a
 * step drawn round it afterwards.
 */
export function writtenOn(doc: Doc, page: Id, points: readonly XY[]): Id | undefined {
  const first = points[0]
  const step = first && (doc.canvas ? cardOn(doc, page, first) : nodeAt(doc, page, first.x, first.y))
  return step && shareInside(points, [step]) > MOSTLY ? step.id : undefined
}

/** A link from a stroke that begins on one step and ends on another, lying mostly outside the two. */
function linkOf(doc: Doc, page: Id, stroke: PenStroke, reach: number): PenOnBoard | undefined {
  const first = stroke.points[0]
  const last = stroke.points.at(-1)
  if (!first || !last) return undefined
  const began = stepNear(doc, page, first, reach)
  const ended = began && stepNear(doc, page, last, reach, began.id)
  if (!began || !ended || shareInside(stroke.points, [began, ended]) > MOSTLY) return undefined
  // An arrow's head says the way, wherever the pen began: the link leads to the step its head is nearer.
  const head = stroke.head?.()
  const [from, to] = head && away(head, began) < away(head, ended) ? [ended, began] : [began, ended]
  return { kind: 'link', from: from.id, to: to.id, ops: joinOps(doc, from.id, to.id) }
}

/** The card in front at a point: a group is none. */
function cardOn(doc: Doc, page: Id, point: XY): FreeBlock | undefined {
  const card = cardUnder(doc, page, point.x, point.y)
  return card?.type === 'area' ? undefined : card
}

/** An arrow of a canvas from a stroke that begins on one card and ends on another, lying mostly outside the two. */
function arrowOf(doc: Doc, page: Id, stroke: PenStroke, reach: number): PenOnBoard | undefined {
  const first = stroke.points[0]
  const last = stroke.points.at(-1)
  if (!first || !last) return undefined
  const began = cardUnder(doc, page, first.x, first.y, reach)
  const ended = began && cardUnder(doc, page, last.x, last.y, reach, began.id)
  if (!began || !ended || began.type === 'area' || ended.type === 'area' || shareInside(stroke.points, [began, ended]) > MOSTLY) return undefined
  const head = stroke.head?.()
  const back = head !== undefined && away(head, began) < away(head, ended)
  const [from, to] = back ? [ended, began] : [began, ended]
  // The sides the stroke crossed: where it left the one and came to the other.
  const [out, into] = [crossing(stroke.points, began), crossing([...stroke.points].reverse(), ended)]
  return { kind: 'link', from: from.id, to: to.id, ops: drawArrowOps(doc, from.id, back ? into : out, to.id, back ? out : into) }
}

/** The side of a card a stroke begun on it leaves it by: where its first point outside lies. */
const crossing = (points: readonly XY[], card: FreeBlock) => sideNear(card, points.find((pt) => away(pt, card) > 0) ?? points[0]!)

/** The step in front at a point: one whose outline holds it, or else one whose outline lies within `reach` of it. */
function stepNear(doc: Doc, page: Id, point: XY, reach: number, except?: Id): NodeBlock | undefined {
  const not = except === undefined ? undefined : new Set([except])
  const on = nodeAt(doc, page, point.x, point.y, not)
  if (on || reach <= 0) return on
  const free = doc.page[page]?.free ?? []
  for (let i = free.length - 1; i >= 0; i--) {
    const block = doc.block.get(free[i]!)
    if (block?.type !== 'node' || block.id === except) continue
    if (insideShape(block.shape, { x: block.x - reach, y: block.y - reach, w: block.w + 2 * reach, h: block.h + 2 * reach }, point.x, point.y)) return block
  }
  return undefined
}

/** How far a point lies from a step's box: 0 inside it. */
function away(point: XY, step: Box): number {
  const dx = Math.max(0, step.x - point.x, point.x - (step.x + step.w))
  const dy = Math.max(0, step.y - point.y, point.y - (step.y + step.h))
  return Math.hypot(dx, dy)
}

/** How much of a stroke's length lies inside the outlines of some steps: 0 to 1. A dot is all in or all out. */
function shareInside(points: readonly XY[], steps: readonly FreeBlock[]): number {
  const even = respace(
    points.map((pt) => ({ x: pt.x, y: pt.y, p: 0 })),
    MEASURE,
  )
  const inside = even.filter((pt) => steps.some((step) => insideShape(step.type === 'node' ? step.shape : 'box', step, pt.x, pt.y))).length
  return pathLength(even) === 0 ? (inside > 0 ? 1 : 0) : inside / even.length
}

// ----- a held shape, as a step ---------------------------------------------------

/** How far a rectangle may lean, from level, and still be a box: further, it stands on a corner, a diamond. */
const LEVEL_MOST = Math.PI / 6
/** A four-sided shape's top and bottom corners lie within this share of its height of its top and its bottom. */
const EDGE_BAND = 0.2
/** Its sides lean when their ends lie this share of its width apart across. */
const LEAN = 0.08
/** It is wider below than above, or above than below, by this share of its width. */
const WIDER = 0.12
/** A diamond's corners lie at the middles of its box's sides, within this share of the box either way. */
const MIDDLE = 0.25

/**
 * The step a shape held still for becomes, over the box it was drawn in (in whole millimetres, at least the usual size
 * of its shape, its middle on the nearest dot unless `free`): rectangle and square a box (a square standing on a corner a
 * diamond), the rhombus a diamond, circle and ellipse a circle, six corners a hexagon, a leaning four-sided shape a
 * slant (leaning back, a slant back), one wider below a trapezoid and wider above a trapezoid upside down. A triangle,
 * a star, a heart, a cloud, a bubble, an arc, a line and the rest are no step: they stay ink. So does a shape not
 * `least` across, either way: a letter written with a rest at its end.
 */
export function heldStep(held: { kind: ShapeKind; key: readonly number[] }, free = false, least = 0): { shape: NodeShape; box: Box } | undefined {
  const { kind, key } = held
  if (least > 0) {
    const drawn = boxOf(drawShape(kind, key))
    if (Math.max(drawn.w, drawn.h) < least) return undefined
  }
  const over = (shape: NodeShape, box: Box): { shape: NodeShape; box: Box } => ({ shape, box: drawnBox(shape, { x: box.x, y: box.y }, { x: box.x + box.w, y: box.y + box.h }, free) })
  switch (kind) {
    case 'rect':
    case 'square': {
      const corners = cornersOf(key)
      if (corners.length !== 4) return undefined
      const [a, b, c] = corners as [XY, XY, XY, XY]
      const along = Math.atan2(b.y - a.y, b.x - a.x)
      // How far it leans from level, 0 to 45°.
      const lean = Math.abs(along - Math.round(along / (Math.PI / 2)) * (Math.PI / 2))
      if (lean > LEVEL_MOST) return over('diamond', boxOf(corners))
      // A box of the rectangle's own size, about its middle: its side nearer level is its width.
      const across = Math.hypot(b.x - a.x, b.y - a.y)
      const down = Math.hypot(c.x - b.x, c.y - b.y)
      const [w, h] = Math.abs(Math.cos(along)) >= Math.abs(Math.sin(along)) ? [across, down] : [down, across]
      const middle = boxMiddle(boxOf(corners))
      return over('box', { x: middle.x - w / 2, y: middle.y - h / 2, w, h })
    }
    case 'rhombus': {
      const corners = cornersOf(key)
      return corners.length === 4 ? over(fourSided(corners) ?? 'diamond', boxOf(corners)) : undefined
    }
    case 'polygon': {
      const corners = cornersOf(key)
      // Only a closed shape: an open one, a zigzag of lines, has its ends apart.
      if (key.length < 4 || key[0] !== key.at(-2) || key[1] !== key.at(-1)) return undefined
      if (corners.length === 6) return over('hexagon', boxOf(corners))
      const shape = corners.length === 4 ? fourSided(corners) : undefined
      return shape && over(shape, boxOf(corners))
    }
    case 'circle': {
      const [cx, cy, r] = key as [number, number, number]
      return over('circle', { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r })
    }
    case 'ellipse': {
      const [cx, cy, rx, ry, angle] = key as [number, number, number, number, number]
      const turn = angle / 1000
      const hw = Math.hypot(rx * Math.cos(turn), ry * Math.sin(turn))
      const hh = Math.hypot(rx * Math.sin(turn), ry * Math.cos(turn))
      return over('circle', { x: cx - hw, y: cy - hh, w: 2 * hw, h: 2 * hh })
    }
    default:
      return undefined
  }
}

/** A shape's corners from its key, a closed shape's first corner once. */
function cornersOf(key: readonly number[]): XY[] {
  const corners: XY[] = []
  for (let i = 0; i + 1 < key.length; i += 2) corners.push({ x: key[i]!, y: key[i + 1]! })
  const [first, last] = [corners[0], corners.at(-1)]
  if (corners.length > 1 && first && last && first.x === last.x && first.y === last.y) corners.pop()
  return corners
}

const boxMiddle = (box: Box): XY => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })

/**
 * The step a four-sided shape is, by where its corners lie in its box: two along its top and two along its bottom, a
 * box, a slant or a trapezoid by how its sides lean; one corner at the middle of each side of its box, a diamond. None
 * for another, such as a box leaning far over.
 */
function fourSided(corners: readonly XY[]): NodeShape | undefined {
  const box = boxOf(corners)
  if (box.w <= 0 || box.h <= 0) return undefined
  const at = corners.map((pt) => ({ u: (pt.x - box.x) / box.w, v: (pt.y - box.y) / box.h }))
  const byHeight = [...at].sort((a, b) => a.v - b.v)
  const top = byHeight.slice(0, 2).sort((a, b) => a.u - b.u)
  const bottom = byHeight.slice(2).sort((a, b) => a.u - b.u)
  if (top.every((pt) => pt.v <= EDGE_BAND) && bottom.every((pt) => pt.v >= 1 - EDGE_BAND)) {
    const [tl, tr] = top as [(typeof at)[number], (typeof at)[number]]
    const [bl, br] = bottom as [(typeof at)[number], (typeof at)[number]]
    const wider = br.u - bl.u - (tr.u - tl.u)
    if (wider > WIDER) return 'trapezoid'
    if (wider < -WIDER) return 'trapezoid-down'
    // About as wide above as below: both sides lean the same way, or stand up.
    const left = tl.u - bl.u
    const right = tr.u - br.u
    if (left > LEAN && right > LEAN) return 'slant'
    if (left < -LEAN && right < -LEAN) return 'slant-back'
    return Math.abs(left) <= LEAN && Math.abs(right) <= LEAN ? 'box' : undefined
  }
  // A diamond: its highest and lowest corners about the middle across, its leftmost and rightmost about the middle down.
  const near = (value: number): boolean => Math.abs(value - 0.5) <= MIDDLE
  const highest = byHeight[0]!
  const lowest = byHeight[3]!
  const byWidth = [...at].sort((a, b) => a.u - b.u)
  const leftmost = byWidth[0]!
  const rightmost = byWidth[3]!
  const four = new Set([highest, lowest, leftmost, rightmost]).size === 4
  return four && near(highest.u) && near(lowest.u) && near(leftmost.v) && near(rightmost.v) ? 'diamond' : undefined
}
