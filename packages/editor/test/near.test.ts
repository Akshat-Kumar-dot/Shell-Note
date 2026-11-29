// What a board's screen draws near its view (near.ts): the area drawn holds the view and half of it again on every
// side, and stays the same while the view moves a little; the blocks and links found in an area through the board's
// squares are those that lie there, in the page's order and in reading order, after any change; and the step under a
// point is the one core's nodeAt finds. Random boards and changes, from a seed, so a failure comes back the same.
import { apply, boardLinks, createDoc, nodeAt, nodeSize, overlaps, routeBox, type Block, type Box, type Doc, type DrawnLink, type FreeBlock, type Link, type Op } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { boxOf, drawnArea, Drawing, nextArea } from '../src/board/near.js'

/** Numbers that look random, the same from the same seed. */
function randomFrom(seed: number): (most: number) => number {
  let state = seed
  return (most) => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * (most + 1))
  }
}

const grownBy = (box: Box, by: number): Box => ({ x: box.x - by, y: box.y - by, w: box.w + 2 * by, h: box.h + 2 * by })
const holds = (outer: Box, inner: Box): boolean => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h

describe('the area a board’s screen draws', () => {
  it('holds the view and half of it again on every side, and not much more', () => {
    const random = randomFrom(7)
    for (let i = 0; i < 2000; i++) {
      const view = { x: random(20_000_000) - 10_000_000, y: random(20_000_000) - 10_000_000, w: 100 + random(900_000), h: 100 + random(900_000) }
      const area = drawnArea(view)
      const most = Math.max(view.w, view.h)
      expect(holds(area, grownBy(view, most / 2))).toBe(true)
      expect(holds(grownBy(view, 2 * most), area)).toBe(true)
    }
  })

  it('stays the same while the view moves a little', () => {
    const view = { x: 1000, y: 1000, w: 40000, h: 30000 }
    expect(drawnArea({ ...view, x: 1500, y: 700 })).toEqual(drawnArea(view))
    expect(drawnArea({ ...view, x: 41000 })).not.toEqual(drawnArea(view))
  })

  it('is kept while it holds the view with a quarter of it round it, zoomed in or moved a little, and made again when not', () => {
    const view = { x: 1000, y: 1000, w: 40000, h: 30000 }
    const area = nextArea(undefined, view)
    expect(area).toEqual(drawnArea(view))
    // Moved a little, and zoomed in a little: the same.
    expect(nextArea(area, { ...view, x: 9000 })).toBe(area)
    expect(nextArea(area, { x: 6000, y: 4000, w: 30000, h: 22500 })).toBe(area)
    // Moved to its edge, zoomed out, or zoomed far in: made again round the view.
    for (const now of [{ ...view, x: 60000 }, { x: -20000, y: -15000, w: 80000, h: 60000 }, { x: 20000, y: 15000, w: 4000, h: 3000 }]) expect(nextArea(area, now)).toEqual(drawnArea(now))
    // Whatever it is given, it holds the view with a quarter of it round it.
    const random = randomFrom(3)
    let drawn: Box | undefined
    for (let i = 0; i < 2000; i++) {
      const w = 1000 + random(90000)
      const now = { x: random(200000) - 100000, y: random(200000) - 100000, w, h: Math.round(w * 0.75) }
      drawn = nextArea(drawn, now)
      expect(holds(drawn, grownBy(now, Math.max(now.w, now.h) / 4))).toBe(true)
      expect(Math.max(drawn.w, drawn.h)).toBeLessThanOrEqual(4 * Math.max(now.w, now.h))
    }
  })
})

/** A board of steps on a coarse grid with links between them, some text boxes and ink on its first step. */
function boardOf(random: (most: number) => number): Doc {
  const doc = createDoc({ board: true })
  const page = doc.pages[0]!
  const count = 1 + random(19)
  const to = new Map<number, Link[]>()
  for (let k = random(30); k > 0; k--) {
    const [from, target] = [random(count - 1), random(count - 1)]
    const list = to.get(from) ?? []
    if (from === target || list.some((link) => link.node === `n${target}`) || list.length >= 3) continue
    list.push({ node: `n${target}`, ...(random(2) === 0 ? { label: 'yes' } : {}) })
    to.set(from, list)
  }
  const ops: Op[] = Array.from({ length: count }, (_, i) => {
    const size = nodeSize('box', `Step ${i}`)
    return { op: 'add', block: { id: `n${i}`, r: 0, type: 'node', page, x: random(6) * 6000, y: random(12) * 3000, w: size.w, h: size.h, shape: 'box', md: `Step ${i}`, ...(to.has(i) ? { to: to.get(i) } : {}) } as Block }
  })
  for (let i = random(3); i > 0; i--) ops.push({ op: 'add', block: { id: `f${i}`, r: 0, type: 'frame', page, x: i * 7000 - 3000, y: i * 4000, w: 6000, h: 900, kids: [] } as Block })
  ops.push({ op: 'add', block: { id: 'k0', r: 0, type: 'ink', page, x: 300, y: 300, w: 1200, h: 600, strokes: [{ pts: [0, 0, 128, 600, 300, 140], color: 'red', width: 'm' }], on: 'n0' } as Block })
  return apply(doc, ops).doc
}

const linkBox = (link: DrawnLink): Box => {
  const path = routeBox(link.route)
  if (!link.label) return path
  const [x, y] = [Math.min(path.x, link.label.x), Math.min(path.y, link.label.y)]
  return { x, y, w: Math.max(path.x + path.w, link.label.x + link.label.w) - x, h: Math.max(path.y + path.h, link.label.y + link.label.h) - y }
}

describe('what a board’s screen finds near its view', () => {
  it('is, after any change, what lies there: the blocks in the page’s order, the links in reading order, and the step under a point', () => {
    const random = randomFrom(11)
    for (let board = 0; board < 150; board++) {
      let doc = boardOf(random)
      const page = doc.pages[0]!
      const drawing = new Drawing()
      const areas = Array.from({ length: 1 + random(3) }, () => ({ x: random(70000) - 20000, y: random(70000) - 20000, w: random(40000), h: random(40000) }))
      for (let change = random(8); change >= 0; change--) {
        const drawn = drawing.update(doc, page)
        expect(drawn).toEqual(boardLinks(doc, page))
        const free = doc.page[page]!.free
        for (const area of areas) {
          expect(drawing.blocksIn(area)).toEqual(free.filter((id) => overlaps(boxOf(doc.block.get(id) as FreeBlock), area)))
          expect(drawing.linksIn(area)).toEqual(drawn.filter((link) => overlaps(linkBox(link), area)))
          for (const point of [{ x: area.x, y: area.y }, { x: area.x + area.w / 2, y: area.y + area.h / 2 }]) expect(drawing.stepAt(doc, point.x, point.y)?.id).toBe(nodeAt(doc, page, point.x, point.y)?.id)
        }
        const id = free[random(free.length - 1)]!
        const block = doc.block.get(id) as FreeBlock
        const ops: Op[] = random(3) === 0 && block.type === 'node' && free.length > 2 ? [{ op: 'remove', id }] : [{ op: 'move', id, to: { page, x: block.x + (random(60) - 30) * 300, y: block.y + (random(60) - 30) * 300 } }]
        try {
          doc = apply(doc, ops).doc
        } catch {
          // A change the note refuses changes nothing.
        }
      }
    }
  })
})
