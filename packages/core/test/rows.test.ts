// A table's row heights kept with their rows, however the rows change.
import { describe, expect, it } from 'vitest'
import { heightsFrom, heightsKept } from '../src/rows.js'

describe("a table's row heights", () => {
  it('go with the rows they belong to, and are left out when none is left', () => {
    expect(heightsFrom([900, 0, 1200], [2, 0, undefined, 1])).toEqual([1200, 900, 0, 0])
    expect(heightsFrom([900, 0], [1, undefined])).toBeUndefined()
  })

  it('stay with the rows alike at the top and at the foot, when only the rows are known', () => {
    const rows = [['a'], ['b'], ['c'], ['d']]
    const heights = [100, 200, 300, 400]
    expect(heightsKept(heights, rows, [['a'], ['b'], ['new'], ['c'], ['d']])).toEqual([100, 200, 0, 300, 400])
    expect(heightsKept(heights, rows, [['a'], ['d']])).toEqual([100, 400])
    expect(heightsKept(heights, rows, [...rows, ['e'], ['f']])).toEqual([100, 200, 300, 400, 0, 0])
    expect(heightsKept(heights, rows, [['x'], ['y']])).toBeUndefined()
    // As many rows as before: each is taken to be the one it was, whatever it says now.
    expect(heightsKept(heights, rows, [['x'], ['b'], ['c'], ['d']])).toEqual(heights)
    // Rows all alike are never counted twice.
    expect(heightsKept([100, 200, 300], [[''], [''], ['']], [[''], ['']])).toEqual([100, 200])
  })
})
