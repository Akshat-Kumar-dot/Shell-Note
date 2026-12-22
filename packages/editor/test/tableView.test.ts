// A table's outer edges, dragged: the outer column alone changes, and the note gets whole shares that fit the frame.
import { describe, expect, it } from 'vitest'
import { edgeDragged, MIN_WIDTH, type TableSize } from '../src/frame/tableView.js'

const whole: TableSize = { shares: [500, 250, 250], width: 1000, left: 0 }
/** Each column's width as a share of the frame's. */
const columns = ({ shares, width }: TableSize): number[] => shares.map((share) => Math.round((share * width) / 1000))

describe("a table's outer edges", () => {
  it('makes the last column narrower or wider from the right, the others as wide as they were', () => {
    const narrower = edgeDragged(whole, 'right', -100)
    expect(narrower).toMatchObject({ width: 900, left: 0 })
    expect(columns(narrower)).toEqual([500, 250, 150])
    // To a thousandth: a share is a whole one of the table's width, which changed.
    columns(edgeDragged(narrower, 'right', 60)).forEach((width, c) => expect(Math.abs(width - [500, 250, 210][c]!)).toBeLessThanOrEqual(1))
  })

  it('makes the first column narrower or wider from the left, the right edge where it was', () => {
    const narrower = edgeDragged(whole, 'left', 200)
    expect(narrower).toMatchObject({ width: 800, left: 200 })
    expect(columns(narrower)).toEqual([300, 250, 250])
    expect(edgeDragged(narrower, 'left', -500)).toMatchObject({ width: 1000, left: 0 })
  })

  it("stops at the frame's edges, at a narrow column, and at the narrowest table", () => {
    expect(edgeDragged(whole, 'right', 50)).toEqual(whole)
    expect(edgeDragged(whole, 'left', -50)).toEqual(whole)
    expect(columns(edgeDragged(whole, 'right', -900))).toEqual([500, 250, 40])
    expect(edgeDragged({ shares: [1000], width: 600, left: 100 }, 'left', 900)).toEqual({ shares: [1000], width: MIN_WIDTH, left: 500 })
    // A column already narrower than that may stay so, and grow.
    const thin: TableSize = { shares: [980, 20], width: 500, left: 0 }
    expect(edgeDragged(thin, 'right', -30)).toEqual(thin)
    expect(columns(edgeDragged(thin, 'right', 90))).toEqual([490, 100])
  })

  it('always gives whole shares that add up, inside the frame', () => {
    for (let n = 1; n <= 10; n++) {
      for (const edge of ['left', 'right'] as const) {
        for (let by = -1000; by <= 1000; by += 37) {
          const start: TableSize = { shares: Array.from({ length: n }, (_, i) => Math.floor(1000 / n) + (i < 1000 % n ? 1 : 0)), width: 700, left: 150 }
          const size = edgeDragged(start, edge, by + 0.4)
          expect(size.shares.reduce((sum, share) => sum + share, 0)).toBe(1000)
          expect(size.shares.every((share) => Number.isInteger(share) && share > 0)).toBe(true)
          expect(Number.isInteger(size.width) && size.width >= MIN_WIDTH && size.left >= 0 && size.left + size.width <= 1000).toBe(true)
        }
      }
    }
  })
})
