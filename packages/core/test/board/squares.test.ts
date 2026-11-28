// Boxes sorted into squares: a look finds exactly the boxes that overlap it, as looking at every box finds them (one
// that only touches counts), whatever was noted, noted again or taken away, a box covering many squares too.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { overlaps, Squares, type Box } from '../../src/index.js'

const boxArb = fc.record({ x: fc.integer({ min: -30000, max: 30000 }), y: fc.integer({ min: -30000, max: 30000 }), w: fc.oneof(fc.nat(6000), fc.constant(0), fc.nat(300000)), h: fc.oneof(fc.nat(6000), fc.constant(0), fc.nat(300000)) })

describe('boxes sorted into squares', () => {
  it('give, for any look, exactly the boxes that overlap it', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ key: fc.nat(40), box: boxArb, gone: fc.boolean() }), { maxLength: 80 }), fc.array(boxArb, { minLength: 1, maxLength: 20 }), (notes, looks) => {
        const squares = new Squares<string>(2000)
        const all = new Map<string, Box>()
        for (const { key, box, gone } of notes) {
          const name = `b${key}`
          if (gone) {
            squares.delete(name)
            all.delete(name)
          } else {
            squares.set(name, box, name)
            all.set(name, box)
          }
        }
        expect(squares.size).toBe(all.size)
        for (const look of looks) {
          const found = squares.within(look).sort()
          expect(found).toEqual([...all].filter(([, box]) => overlaps(look, box)).map(([name]) => name).sort())
          expect(new Set(found).size).toBe(found.length)
        }
      }),
      { numRuns: 300 },
    )
  })

  it('find a box that only touches the one looked for, on the line between two squares', () => {
    const squares = new Squares<string>(2000)
    squares.set('a', { x: 0, y: 0, w: 2000, h: 2000 }, 'a')
    expect(squares.within({ x: 2000, y: 500, w: 100, h: 100 })).toEqual(['a'])
    expect(squares.within({ x: 2001, y: 500, w: 100, h: 100 })).toEqual([])
  })
})
