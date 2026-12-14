// The pen writes only on the paper: a stroke kept only where it lies inside the paper's edges, and what was drawn past
// them dropped. Nothing is moved in. Where the line crosses an edge, the point on the edge ends one part and begins the
// next, so each part meets the edge exactly; a stroke that leaves the paper and comes back keeps both parts. A part is
// no longer the shape the stroke was snapped to, so it keeps no shape; it keeps everything else.
import type { Stroke } from '../schema/doc.js'

/** The paper's edges, in the stroke's units; a side left out is open there (an endless sheet grows that way). */
export interface Edges {
  left?: number | undefined
  top?: number | undefined
  right?: number | undefined
  bottom?: number | undefined
}

/** One point of a stroke, with its tilt when it has one. */
interface Point {
  x: number
  y: number
  p: number
  t: number | undefined
}

const inside = (point: Point, edges: Edges): boolean =>
  (edges.left === undefined || point.x >= edges.left) &&
  (edges.right === undefined || point.x <= edges.right) &&
  (edges.top === undefined || point.y >= edges.top) &&
  (edges.bottom === undefined || point.y <= edges.bottom)

/** The point a share `f` of the way from `a` to `b`, in whole units. */
function between(a: Point, b: Point, f: number): Point {
  if (f <= 0) return a
  if (f >= 1) return b
  return {
    x: Math.round(a.x + (b.x - a.x) * f),
    y: Math.round(a.y + (b.y - a.y) * f),
    p: Math.round(a.p + (b.p - a.p) * f),
    t: a.t === undefined || b.t === undefined ? undefined : Math.round(a.t + (b.t - a.t) * f),
  }
}

/**
 * The share of the way from `a` to `b` where it comes inside the edges and where it leaves them (Liang and Barsky's
 * clipping of a line, 1984); undefined when no part of it is inside.
 */
function within(a: Point, b: Point, edges: Edges): { from: number; to: number } | undefined {
  let from = 0
  let to = 1
  const dx = b.x - a.x
  const dy = b.y - a.y
  // Each edge as p·f ≤ q: the share f along the way must keep the point on the paper's side of it.
  const sides: [number, number | undefined][] = [
    [-dx, edges.left === undefined ? undefined : a.x - edges.left],
    [dx, edges.right === undefined ? undefined : edges.right - a.x],
    [-dy, edges.top === undefined ? undefined : a.y - edges.top],
    [dy, edges.bottom === undefined ? undefined : edges.bottom - a.y],
  ]
  for (const [p, q] of sides) {
    if (q === undefined) continue
    if (p === 0) {
      if (q < 0) return undefined
      continue
    }
    const f = q / p
    if (p < 0) from = Math.max(from, f)
    else to = Math.min(to, f)
    if (from > to) return undefined
  }
  return { from, to }
}

const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y && a.p === b.p && a.t === b.t

/** The parts of `stroke` that lie inside `edges`, in order; the stroke itself when all of it does; none when none does. */
export function clipStroke(stroke: Stroke, edges: Edges): Stroke[] {
  const { pts, tilt } = stroke
  const points: Point[] = []
  for (let i = 0; i + 2 < pts.length; i += 3) points.push({ x: pts[i]!, y: pts[i + 1]!, p: pts[i + 2]!, t: tilt?.[i / 3] })
  if (points.every((point) => inside(point, edges))) return [stroke]
  if (points.length === 1) return []

  const parts: Point[][] = []
  let part: Point[] | undefined
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    const span = within(a, b, edges)
    if (!span) {
      part = undefined
      continue
    }
    const enter = between(a, b, span.from)
    const leave = between(a, b, span.to)
    if (!part || span.from > 0) {
      part = [enter]
      parts.push(part)
    }
    if (!samePoint(part[part.length - 1]!, leave)) part.push(leave)
    if (span.to < 1) part = undefined
  }

  // A part that only touches an edge, at one point, draws nothing.
  return parts.filter((kept) => kept.length > 1).map((kept) => made(stroke, kept))
}

/** A part of `stroke` along `points`: all the stroke keeps but its shape, which the part no longer is. */
function made(stroke: Stroke, points: readonly Point[]): Stroke {
  const out: Stroke = { ...stroke, pts: points.flatMap((point) => [point.x, point.y, point.p]) }
  delete out.shape
  if (stroke.tilt) out.tilt = points.map((point) => point.t ?? 0)
  return out
}
