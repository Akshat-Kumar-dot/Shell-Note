// Which blocks of a text are drawn together when only some of them are: words beside a picture, with the picture and
// the block above it, which says where the picture begins.
import { SCHEMA_VERSION, validateDoc, type Block, type Doc, type Id } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { drawnFrom } from '../src/beside.js'

/** A text of these blocks, 'left' and 'right' a picture at that side, 'mid' one on a line of its own, and where each lies. */
function textOf(blocks: [kind: string, top: number, bottom: number][]): { doc: Doc; kids: Id[]; lies: (id: Id) => { top: number; bottom: number } } {
  const kids = blocks.map((_, i) => `b${i}`)
  const made = blocks.map(([kind], i) => ({ id: `b${i}`, r: 0, parent: 'f', ...(kind === 'p' ? { type: 'text', role: 'p', indent: 0, md: 'Words' } : { type: 'image', asset: 'ab12', ...(kind === 'mid' ? {} : { wrap: kind }) }) }) as Block)
  const box = { id: 'f', r: 0, type: 'frame', page: 'p1', x: 2000, y: 2000, w: 17000, h: 3000, kids } as Block
  const doc = validateDoc({ v: SCHEMA_VERSION, id: 'd1', title: '', rev: 1, pages: ['p1'], page: { p1: { id: 'p1', w: 21000, h: 29700, bg: 'blank', free: ['f'] } }, block: Object.fromEntries([box, ...made].map((block) => [block.id, block])), asset: { ab12: { mime: 'image/png', w: 10, h: 10, bytes: 1 } }, rules: [] })
  return { doc, kids, lies: (id) => ({ top: blocks[Number(id.slice(1))]![1], bottom: blocks[Number(id.slice(1))]![2] }) }
}
const from = (blocks: [string, number, number][]): number[] => {
  const { doc, kids, lies } = textOf(blocks)
  return drawnFrom(doc, kids, lies)
}

describe('the blocks a text is drawn from', () => {
  it('draws each block alone where no picture is at a side', () => {
    expect(from([['p', 0, 600], ['mid', 700, 3000], ['p', 3100, 3700]])).toEqual([0, 1, 2])
  })

  it('draws words beside a picture from the block above the picture, and what lies below it alone', () => {
    expect(from([['p', 0, 600], ['p', 700, 1300], ['left', 1400, 4000], ['p', 1350, 2000], ['p', 3900, 6000], ['p', 6100, 6700]])).toEqual([0, 1, 1, 1, 1, 5])
  })

  it('counts the room below the picture, which its words keep clear of too', () => {
    expect(from([['p', 0, 600], ['right', 700, 3000], ['p', 3100, 3700], ['p', 3800, 4400]])).toEqual([0, 0, 0, 3])
  })

  it('draws a text that begins with a picture from its top, and pictures one after another together', () => {
    expect(from([['left', 100, 2000], ['left', 2200, 4000], ['p', 0, 2100], ['p', 2200, 2800], ['p', 4200, 4800]])).toEqual([0, 0, 0, 0, 4])
  })

  it('draws words that began on the page before with a picture that went on to the next', () => {
    expect(from([['p', 0, 600], ['left', 25700, 28000], ['p', 700, 27000], ['p', 28200, 29000]])).toEqual([0, 0, 0, 3])
  })
})
