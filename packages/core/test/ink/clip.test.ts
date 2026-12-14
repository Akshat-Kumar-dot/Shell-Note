// The pen writes only on the paper: a stroke kept only where it lies inside the paper's edges.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { clipStroke, type Edges, type Stroke } from '../../src/index.js'

/** A plain-pen stroke through (x, y) points, pressure 128. */
const line = (...xy: number[]): Stroke => {
  const pts: number[] = []
  for (let i = 0; i + 1 < xy.length; i += 2) pts.push(xy[i]!, xy[i + 1]!, 128)
  return { pts, color: 'ink', width: 'm' }
}

const pairs = (stroke: Stroke): [number, number][] => {
  const out: [number, number][] = []
  for (let i = 0; i + 2 < stroke.pts.length; i += 3) out.push([stroke.pts[i]!, stroke.pts[i + 1]!])
  return out
}

const PAGE: Edges = { left: 0, top: 0, right: 21000, bottom: 29700 }

describe('clipStroke', () => {
  it('keeps a stroke that lies on the paper as it is, the very same stroke', () => {
    const stroke = line(1000, 1000, 5000, 3000, 9000, 1000)
    expect(clipStroke(stroke, PAGE)).toEqual([stroke])
    expect(clipStroke(stroke, PAGE)[0]).toBe(stroke)
  })

  it('drops a stroke drawn wholly off the paper', () => {
    expect(clipStroke(line(-5000, 1000, -1000, 3000), PAGE)).toEqual([])
    expect(clipStroke(line(-500, -500), PAGE)).toEqual([])
  })

  it('cuts a line carried off the right side where it meets the edge', () => {
    const [part, ...more] = clipStroke(line(19000, 1000, 23000, 1000), PAGE)
    expect(more).toEqual([])
    expect(pairs(part!)).toEqual([
      [19000, 1000],
      [21000, 1000],
    ])
  })

  it('keeps both parts of a stroke that leaves the paper and comes back, each ending on the edge', () => {
    const parts = clipStroke(line(1000, 2000, 1000, -2000, 3000, -2000, 3000, 2000), PAGE)
    expect(parts.map(pairs)).toEqual([
      [
        [1000, 2000],
        [1000, 0],
      ],
      [
        [3000, 0],
        [3000, 2000],
      ],
    ])
  })

  it('keeps the piece of a line that only passes across a corner of the paper, and nothing of one that only touches it', () => {
    const parts = clipStroke(line(-1000, 2000, 2000, -1000), PAGE)
    expect(parts.map(pairs)).toEqual([
      [
        [0, 1000],
        [1000, 0],
      ],
    ])
    expect(clipStroke(line(-1000, 1000, 1000, -1000), PAGE)).toEqual([])
  })

  it('leaves an open side open: an endless sheet is cut only at its top', () => {
    const sheet: Edges = { top: 0 }
    const stroke = line(-50000, 5000, 90000, 400000)
    expect(clipStroke(stroke, sheet)).toEqual([stroke])
    const [part] = clipStroke(line(-3000, 2000, -3000, -2000), sheet)
    expect(pairs(part!)).toEqual([
      [-3000, 2000],
      [-3000, 0],
    ])
  })

  it('gives the point on the edge the pressure and tilt between its neighbours, and drops the shape', () => {
    const stroke: Stroke = { pts: [20000, 1000, 100, 22000, 1000, 200], color: 'blue', width: 'l', tool: 'pencil', tilt: [10, 30], shape: { kind: 'line', key: [20000, 1000, 22000, 1000] } }
    const [part] = clipStroke(stroke, PAGE)
    expect(part).toEqual({ pts: [20000, 1000, 100, 21000, 1000, 150], color: 'blue', width: 'l', tool: 'pencil', tilt: [10, 20] })
  })

  it('keeps every point on the paper and none off it, whatever is drawn', () => {
    const point = fc.tuple(fc.integer({ min: -40000, max: 60000 }), fc.integer({ min: -40000, max: 60000 }), fc.integer({ min: 0, max: 255 }))
    fc.assert(
      fc.property(fc.array(point, { minLength: 1, maxLength: 40 }), (points) => {
        const stroke: Stroke = { pts: points.flat(), color: 'ink', width: 'm' }
        const parts = clipStroke(stroke, PAGE)
        const on = (x: number, y: number): boolean => x >= PAGE.left! && x <= PAGE.right! && y >= PAGE.top! && y <= PAGE.bottom!
        const within = (x: number, y: number): boolean => x > PAGE.left! && x < PAGE.right! && y > PAGE.top! && y < PAGE.bottom!
        if (parts.length === 1 && parts[0] === stroke) {
          expect(points.every(([x, y]) => on(x, y))).toBe(true)
          return
        }
        for (const part of parts) {
          expect(part.pts.length).toBeGreaterThanOrEqual(6)
          for (const [x, y] of pairs(part)) expect(on(x, y)).toBe(true)
        }
        // Each point drawn inside the paper (not on its very edge) is kept, in order.
        const kept = parts.flatMap(pairs).map(([x, y]) => `${x},${y}`)
        let at = 0
        for (const [x, y] of points) {
          if (!within(x, y)) continue
          const found = kept.indexOf(`${x},${y}`, at)
          expect(found).toBeGreaterThanOrEqual(0)
          at = found
        }
      }),
    )
  })
})
