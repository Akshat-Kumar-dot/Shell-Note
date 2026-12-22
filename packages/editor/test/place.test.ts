// Where the caret was left in each note, as it is written down on the device: read back whatever is there, and never
// more than it keeps.
import { describe, expect, it } from 'vitest'
import { readPlaces, withPlaces } from '../src/place.js'

describe("the notes' last places", () => {
  it('reads what makes sense, and nothing else', () => {
    expect(readPlaces(null)).toEqual([])
    for (const broken of ['', '{', '{}', '"words"', 'null', '7']) expect([broken, readPlaces(broken)]).toEqual([broken, []])
    expect(readPlaces('[["n1","b1",4],["n2","b2"],["n3",7,1],["n4","b4",-1],["n5","b5",1.5],["n6","b6",0,1],null,["n7","b7",0]]')).toEqual([
      ['n1', 'b1', 4],
      ['n7', 'b7', 0],
    ])
  })

  it('puts a note typed in at the end, once, and drops those typed in longest ago', () => {
    const kept = readPlaces('[["n1","b1",4],["n2","b2",5]]')
    expect(withPlaces(kept, new Map([['n1', { block: 'b9', at: 1 }]]))).toEqual([
      ['n2', 'b2', 5],
      ['n1', 'b9', 1],
    ])
    let many = kept
    for (let i = 0; i < 400; i++) many = withPlaces(many, new Map([[`m${i}`, { block: 'b', at: i }]]))
    expect(many).toHaveLength(300)
    expect(many[0]).toEqual(['m100', 'b', 100])
    expect(readPlaces(JSON.stringify(many))).toEqual(many)
  })
})
