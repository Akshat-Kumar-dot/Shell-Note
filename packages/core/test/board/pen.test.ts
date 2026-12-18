// What a stroke of the pen becomes on a board as it lifts: a shape held still for, a step of that shape; a stroke from a
// step to another, a link, either way, its way said by an arrow's head wherever the pen began, and nothing new between
// two steps joined that way already; a stroke written on a step, that step's ink, which joins only that step's ink; a
// stroke ending on the bare board, or words spilling across two steps, ink.
import { describe, expect, it } from 'vitest'
import { apply, drawShape, heldStep, LEAST_STEP, newStepOp, nodeSize, penOnBoard, placeStroke, recognise, toDot, writtenOn, type Box, type Doc, type NodeBlock, type NodeShape, type PenStroke, type ShapeKind } from '../../src/index.js'
import { BOARD } from '../fixtures/index.js'

type XY = { x: number; y: number }

/** A straight line from one point to another, in points 1 mm apart. */
function line(a: XY, b: XY): XY[] {
  const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 100))
  return Array.from({ length: n + 1 }, (_, i) => ({ x: Math.round(a.x + ((b.x - a.x) * i) / n), y: Math.round(a.y + ((b.y - a.y) * i) / n) }))
}

/** A little zigzag about a point, as a word is written: 6 mm across. */
const scribble = (at: XY): XY[] => Array.from({ length: 13 }, (_, i) => ({ x: at.x - 300 + i * 50, y: at.y + (i % 2 === 0 ? -150 : 150) }))

const middleOf = (box: Box): XY => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })
const step = (doc: Doc, id: string): NodeBlock => doc.block.get(id) as NodeBlock
const stroke = (points: readonly XY[], more: Partial<PenStroke> = {}): PenStroke => ({ points, ...more })

describe('a shape held still for', () => {
  const cases: [string, ShapeKind, number[], NodeShape][] = [
    ['a rectangle, a box', 'rect', [1000, 1000, 5000, 1000, 5000, 3000, 1000, 3000], 'box'],
    ['a square, a box', 'square', [1000, 1000, 4000, 1000, 4000, 4000, 1000, 4000], 'box'],
    ['a square standing on a corner, a diamond', 'square', [3000, 1000, 5000, 3000, 3000, 5000, 1000, 3000], 'diamond'],
    ['a rhombus, a diamond', 'rhombus', [3000, 1000, 6000, 2500, 3000, 4000, 0, 2500], 'diamond'],
    ['a rhombus leaning with its top and bottom level, a slant', 'rhombus', [1800, 0, 4800, 0, 3000, 2400, 0, 2400], 'slant'],
    ['a four-sided shape leaning forward, a slant', 'polygon', [1000, 0, 5000, 0, 4000, 2000, 0, 2000, 1000, 0], 'slant'],
    ['a four-sided shape leaning back, a slant back', 'polygon', [0, 0, 4000, 0, 5000, 2000, 1000, 2000, 0, 0], 'slant-back'],
    ['a four-sided shape wider below, a trapezoid', 'polygon', [1000, 0, 4000, 0, 5000, 2000, 0, 2000, 1000, 0], 'trapezoid'],
    ['a four-sided shape wider above, a trapezoid upside down', 'polygon', [0, 0, 5000, 0, 4000, 2000, 1000, 2000, 0, 0], 'trapezoid-down'],
    ['six corners, a hexagon', 'polygon', [1000, 0, 4000, 0, 5000, 1000, 4000, 2000, 1000, 2000, 0, 1000, 1000, 0], 'hexagon'],
    ['a circle, a circle', 'circle', [3000, 3000, 1500], 'circle'],
    ['an ellipse, a circle', 'ellipse', [3000, 3000, 2500, 1000, 0], 'circle'],
  ]
  for (const [name, kind, key, shape] of cases) {
    it(`becomes a step: ${name}`, () => {
      expect(heldStep({ kind, key })?.shape).toBe(shape)
    })
  }

  it('becomes a step over the box it was drawn in, in whole millimetres, its middle on a dot, at least the usual size', () => {
    const box = heldStep({ kind: 'rect', key: [1030, 980, 5060, 980, 5060, 3010, 1030, 3010] })!.box
    expect({ w: box.w, h: box.h }).toEqual({ w: 4000, h: 2000 })
    expect(middleOf(box)).toEqual({ x: toDot(3045), y: toDot(1995) })
    // A small circle: the usual size of a circle.
    const small = heldStep({ kind: 'circle', key: [0, 0, 300] })!.box
    expect({ w: small.w, h: small.h }).toEqual(nodeSize('circle', ''))
    // A box leaning a little keeps its own size, not the larger box round it.
    const turn = (8 * Math.PI) / 180
    const corner = (u: number, v: number): number[] => [Math.round(3000 + u * Math.cos(turn) - v * Math.sin(turn)), Math.round(2000 + u * Math.sin(turn) + v * Math.cos(turn))]
    const leaning = heldStep({ kind: 'rect', key: [...corner(-2500, -1000), ...corner(2500, -1000), ...corner(2500, 1000), ...corner(-2500, 1000)] })!
    expect(leaning.shape).toBe('box')
    expect({ w: leaning.box.w, h: leaning.box.h }).toEqual({ w: 5000, h: 2000 })
    // Free (Alt held): its middle where it was drawn.
    expect(middleOf(heldStep({ kind: 'circle', key: [1230, 4410, 2000] }, true)!.box)).toEqual({ x: 1230, y: 4410 })
  })

  it('stays writing when it is smaller than the least a step is drawn at: a written o, 0 or D, held still', () => {
    // 8 mm as the hand drew it: a circle 6 mm across, a box 7 mm by 4, an ellipse 7.6 mm wide stay as written.
    for (const [kind, key] of [
      ['circle', [0, 0, 300]],
      ['rect', [0, 0, 700, 0, 700, 400, 0, 400]],
      ['ellipse', [0, 0, 380, 250, 0]],
    ] as [ShapeKind, number[]][]) {
      expect(heldStep({ kind, key }, false, LEAST_STEP), kind).toBeUndefined()
      // With no least, as before, a step of its shape's usual size.
      expect(heldStep({ kind, key }), kind).toBeDefined()
    }
    // From 8 mm across, a step: a circle 9 mm across, a box 12 mm by 3.
    expect(heldStep({ kind: 'circle', key: [0, 0, 450] }, false, LEAST_STEP)?.shape).toBe('circle')
    expect(heldStep({ kind: 'rect', key: [0, 0, 1200, 0, 1200, 300, 0, 300] }, false, LEAST_STEP)?.shape).toBe('box')
    // Through the board's pen, as the pen asks: the small circle held still is ink.
    expect(penOnBoard(BOARD, 'p1', stroke(drawShape('circle', [9000, 9000, 300]), { held: { kind: 'circle', key: [9000, 9000, 300] } }), { least: LEAST_STEP })).toEqual({ kind: 'ink' })
  })

  it('stays ink when a step takes no such shape: a triangle, a star, a heart, a cloud, a bubble, an arc, lines', () => {
    const none: [ShapeKind, number[]][] = [
      ['triangle', [2000, 0, 4000, 3000, 0, 3000]],
      ['star', [3000, 3000, 2000, 900, 0]],
      ['heart', [0, 0, 4000, 4000]],
      ['cloud', [0, 0, 4000, 3000]],
      ['bubble', [0, 0, 4000, 3000]],
      ['arc', [3000, 3000, 2000, 0, 3142]],
      ['line', [0, 0, 4000, 0]],
      ['arrow', [0, 0, 4000, 0, 800]],
      ['curve', [0, 0, 2000, 1000, 4000, 0]],
      // Five corners; and three lines in a zigzag, open.
      ['polygon', [1000, 0, 4000, 0, 5000, 2000, 2500, 3500, 0, 2000, 1000, 0]],
      ['polygon', [0, 0, 1000, 1000, 2000, 0, 3000, 1000]],
    ]
    for (const [kind, key] of none) expect(heldStep({ kind, key }), kind).toBeUndefined()
  })

  it('as the pen recognises it, drawn whole: each to its step', () => {
    const drawn = (kind: ShapeKind, key: number[]): NodeShape | undefined => {
      const shape = recognise(drawShape(kind, key))
      return shape && heldStep(shape)?.shape
    }
    expect(drawn('rect', [1000, 1000, 6000, 1000, 6000, 3500, 1000, 3500])).toBe('box')
    expect(drawn('polygon', [3000, 1000, 6000, 2600, 3000, 4200, 0, 2600, 3000, 1000])).toBe('diamond')
    expect(drawn('polygon', [1500, 0, 4500, 0, 6000, 2500, 0, 2500, 1500, 0])).toBe('trapezoid')
    expect(drawn('polygon', [1500, 0, 6500, 0, 5000, 2500, 0, 2500, 1500, 0])).toBe('slant')
    expect(drawn('polygon', [1200, 0, 4800, 0, 6000, 1500, 4800, 3000, 1200, 3000, 0, 1500, 1200, 0])).toBe('hexagon')
    expect(drawn('ellipse', [3000, 3000, 3000, 1500, 0])).toBe('circle')
    expect(drawn('triangle', [3000, 0, 6000, 4000, 0, 4000])).toBeUndefined()
  })

  it('makes the step wherever it is drawn, over a step too, and a coloured pen gives it its colour', () => {
    const over = penOnBoard(BOARD, 'p1', stroke(drawShape('circle', [2000, 800, 600]), { held: { kind: 'circle', key: [2000, 800, 600] } }))
    expect(over).toMatchObject({ kind: 'step', shape: 'circle' })
    if (over.kind !== 'step') throw new Error('no step')
    const { box } = over
    const done = apply(BOARD, [newStepOp('p1', box, 'circle', 'n9', 'red')]).doc
    expect(step(done, 'n9')).toMatchObject({ shape: 'circle', md: '', color: 'red' })
    expect(step(apply(BOARD, [newStepOp('p1', box, 'circle', 'n9')]).doc, 'n9').color).toBeUndefined()
  })
})

describe('a stroke from a step to another', () => {
  // Start (n1) at the top, Publish (n4) at the foot, Write the draft and Passed? between.
  const start = middleOf(step(BOARD, 'n1'))
  const publish = middleOf(step(BOARD, 'n4'))

  it('becomes a link from the step it began on to the one it ended on, either way, passing over others', () => {
    expect(penOnBoard(BOARD, 'p1', stroke(line(start, publish)))).toEqual({ kind: 'link', from: 'n1', to: 'n4', ops: [{ op: 'update', id: 'n1', set: { to: [{ node: 'n2' }, { node: 'n4' }] } }] })
    const back = penOnBoard(BOARD, 'p1', stroke(line(publish, start)))
    expect(back).toMatchObject({ kind: 'link', from: 'n4', to: 'n1' })
    expect(apply(BOARD, back.kind === 'link' ? back.ops : []).doc.block.get('n4')).toMatchObject({ to: [{ node: 'n1' }] })
  })

  it('however it bends, when most of it lies outside the two', () => {
    const round = [...line(start, { x: 9000, y: start.y }), ...line({ x: 9000, y: start.y }, { x: 9000, y: publish.y }), ...line({ x: 9000, y: publish.y }, publish)]
    expect(penOnBoard(BOARD, 'p1', stroke(round))).toMatchObject({ kind: 'link', from: 'n1', to: 'n4' })
  })

  it('leads where an arrow’s head points, wherever the pen began', () => {
    // An arrow pointing down to Publish, drawn backwards: its head first, at Publish, then its shaft up to Start.
    const drawnBack = penOnBoard(BOARD, 'p1', stroke(line(publish, start), { head: () => ({ x: publish.x, y: publish.y - 900 }) }))
    expect(drawnBack).toMatchObject({ kind: 'link', from: 'n1', to: 'n4' })
    // Pointing up to Start, begun at Start.
    expect(penOnBoard(BOARD, 'p1', stroke(line(start, publish), { head: () => ({ x: start.x, y: start.y + 900 }) }))).toMatchObject({ kind: 'link', from: 'n4', to: 'n1' })
    // A stroke that joins no two steps is never asked for its head.
    let asked = 0
    const head = (): undefined => {
      asked++
      return undefined
    }
    penOnBoard(BOARD, 'p1', stroke(line(start, { x: 30000, y: start.y }), { head }))
    expect(asked).toBe(0)
  })

  it('adds nothing between two steps joined that way already; the other way is a way back', () => {
    // From near the foot of Start to near the top of Write the draft, 10 mm below it.
    const [low, high] = [{ x: 2000, y: 1400 }, { x: 2000, y: 2800 }]
    expect(penOnBoard(BOARD, 'p1', stroke(line(low, high)))).toEqual({ kind: 'link', from: 'n1', to: 'n2', ops: [] })
    expect(penOnBoard(BOARD, 'p1', stroke(line(high, low)))).toMatchObject({ kind: 'link', from: 'n2', to: 'n1', ops: [{ op: 'update', id: 'n2' }] })
    // From the middle of one to the middle of the other, most of the line lies on the two: ink.
    expect(penOnBoard(BOARD, 'p1', stroke(line(start, middleOf(step(BOARD, 'n2')))))).toEqual({ kind: 'ink' })
  })

  it('stays ink when it ends on the bare board, or begins there', () => {
    expect(penOnBoard(BOARD, 'p1', stroke(line(start, { x: 30000, y: start.y })))).toEqual({ kind: 'ink' })
    expect(penOnBoard(BOARD, 'p1', stroke(line({ x: 30000, y: start.y }, start)))).toEqual({ kind: 'ink' })
  })

  it('counts an end within reach of a step as on it, when the screen asks for one', () => {
    const short = line(start, { x: publish.x, y: step(BOARD, 'n4').y - 150 })
    expect(penOnBoard(BOARD, 'p1', stroke(short))).toEqual({ kind: 'ink' })
    expect(penOnBoard(BOARD, 'p1', stroke(short), { reach: 200 })).toMatchObject({ kind: 'link', from: 'n1', to: 'n4' })
  })

  it('stays the words they are when words spill across two steps, lying mostly on them', () => {
    // Two steps a millimetre apart, and a word written mostly on the first, ending on the second.
    const doc = apply(BOARD, [newStepOp('p1', { x: 20000, y: 0, w: 4000, h: 1600 }, 'box', 'a1'), newStepOp('p1', { x: 24100, y: 0, w: 4000, h: 1600 }, 'box', 'a2')]).doc
    const word = line({ x: 21500, y: 800 }, { x: 24600, y: 800 })
    expect(penOnBoard(doc, 'p1', stroke(word))).toEqual({ kind: 'on', step: 'a1' })
  })
})

describe('a stroke written on a step', () => {
  it('is that step’s ink: begun inside its outline, lying mostly inside it', () => {
    const draft = middleOf(step(BOARD, 'n2'))
    expect(penOnBoard(BOARD, 'p1', stroke(scribble(draft)))).toEqual({ kind: 'on', step: 'n2' })
    expect(writtenOn(BOARD, 'p1', scribble(draft))).toBe('n2')
    // A diamond's corner is not the diamond: begun there, it is the board's.
    const passed = step(BOARD, 'n3')
    expect(writtenOn(BOARD, 'p1', scribble({ x: passed.x + 400, y: passed.y + 400 }))).toBeUndefined()
    // Begun on the step and running far off it: the board's.
    expect(penOnBoard(BOARD, 'p1', stroke(line(draft, { x: 20000, y: draft.y })))).toEqual({ kind: 'ink' })
  })

  it('is placed with that step’s ink only, and ink on the bare board never joins a step’s', () => {
    const at = { now: 1000, last: { block: 'k1', at: 900 }, newId: () => 'k9' }
    const pen = { color: 'ink' as const, width: 'm' as const }
    const inside = { pts: [-200, 5600, 128, 600, 5700, 128], ...pen }
    // Written on Passed?, soon after its tick: the tick's block.
    expect(placeStroke(BOARD, 'p1', inside, { ...at, on: 'n3' }).block).toBe('k1')
    // The same place, on the bare board: a block of its own, on no step.
    const free = placeStroke(BOARD, 'p1', inside, { ...at, on: null })
    expect(free.block).toBe('k9')
    expect(apply(BOARD, free.ops).doc.block.get('k9')).not.toHaveProperty('on')
    // On another step: a block of its own on that step.
    const other = placeStroke(BOARD, 'p1', { pts: [500, 3000, 128, 1500, 3100, 128], ...pen }, { ...at, on: 'n2' })
    expect(apply(BOARD, other.ops).doc.block.get('k9')).toMatchObject({ type: 'ink', on: 'n2' })
    // A page of a note, as ever: no step to keep apart.
    expect(placeStroke(BOARD, 'p1', inside, at).block).toBe('k1')
  })
})
