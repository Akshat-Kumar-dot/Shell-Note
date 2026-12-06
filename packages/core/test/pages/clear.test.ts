// On a note's long page, a page break never lies across a thing placed there: a break that would moves down to just
// below it, so the thing prints whole, on the page above the break.
import { describe, expect, it } from 'vitest'
import { apply, cutPages, estimatedLines, SCHEMA_VERSION, settle, validateDoc, type Block, type Doc } from '../../src/index.js'

const A4 = { w: 21000, h: 29700 }

/** Handwriting whose one stroke runs corner to corner of its box: its body is its box. */
const ink = (id: string, y: number, h: number): Block => ({ id, r: 0, type: 'ink', page: 'p1', x: 3000, y, w: 1000, h, strokes: [{ pts: [0, 0, 128, 1000, h, 128], color: 'ink', width: 'm' }] })
const picture = (id: string, y: number, h: number): Block => ({ id, r: 0, type: 'image', page: 'p1', x: 9000, y, w: 4000, h, asset: 'a'.repeat(64) }) as Block
const frame = (id: string, y: number, h: number): Block => ({ id, r: 0, type: 'frame', page: 'p1', x: 2000, y, w: 17000, h, kids: [] })
const pageBreak = (id: string, y: number): Block => ({ id, r: 0, type: 'break', page: 'p1', x: 0, y, w: 21000, h: 0 })

/** A note of one long page of A4 holding these blocks. */
function long(blocks: readonly Block[]): Doc {
  const page = { id: 'p1', ...A4, bg: 'blank' as const, free: blocks.map((block) => block.id), long: true as const }
  return validateDoc({
    v: SCHEMA_VERSION,
    id: 'd1',
    title: 'Waves',
    rev: 1,
    pages: ['p1'],
    page: { p1: page },
    block: Object.fromEntries(blocks.map((block) => [block.id, block])),
    asset: { ['a'.repeat(64)]: { mime: 'image/png', bytes: 1000, w: 400, h: 300 } },
    rules: [],
  })
}

const moveTo = (id: string, y: number) => ({ op: 'move', id, to: { page: 'p1', x: 0, y } })

describe('a page break on a long page', () => {
  it('moves to just below handwriting written across it', () => {
    const doc = long([pageBreak('k1', 10000), ink('a1', 9000, 2000)])
    expect(settle(doc, ['a1'])).toEqual([moveTo('k1', 11000)])
  })

  it('moves on below whatever it then lies across', () => {
    const doc = long([pageBreak('k1', 10000), picture('i1', 10500, 3000), ink('a1', 9000, 2000)])
    expect(settle(doc, ['a1'])).toEqual([moveTo('k1', 13500)])
  })

  it('moves below a thing it was pushed into, as a growing text pushes it', () => {
    const doc = long([picture('i1', 10500, 3000), pageBreak('k1', 12000)])
    expect(settle(doc, ['k1'])).toEqual([moveTo('k1', 13500)])
  })

  it('stays where a thing only meets it, above or below', () => {
    const doc = long([pageBreak('k1', 10000), ink('a1', 8000, 2000), ink('a2', 10000, 2000)])
    expect(settle(doc, ['a1', 'a2'])).toEqual([])
  })

  it('stays when nothing touched lies across it, and a text across it is cut between its lines instead', () => {
    const doc = long([frame('f1', 2000, 20000), pageBreak('k1', 10000), picture('i1', 30000, 3000)])
    expect(settle(doc, ['f1', 'i1'])).toEqual([])
  })

  it('leaves two breaks a thing lies across together below it: a blank page between, as they were', () => {
    const doc = long([pageBreak('k1', 10000), pageBreak('k2', 10500), ink('a1', 9000, 3000)])
    expect(settle(doc, ['a1'])).toEqual([moveTo('k1', 12000), moveTo('k2', 12000)])
  })

  it('so the thing prints whole, on the page above the break', () => {
    const doc = long([pageBreak('k1', 10000), ink('a1', 9000, 2000)])
    const settled = apply(doc, settle(doc, ['a1'])).doc
    const pages = cutPages(settled, estimatedLines(settled))
    expect(pages.map(({ from, to }) => [from, to])).toEqual([
      [0, 11000],
      [11000, 11000],
    ])
  })
})
