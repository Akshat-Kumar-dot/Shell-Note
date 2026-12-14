// The size a long page is drawn at: never smaller than its paper, with a third of a sheet of room under the lowest
// thing, and, endless across, a third of a sheet's width right of the furthest.
import { describe, expect, it } from 'vitest'
import { apply, drawnSize, SCHEMA_VERSION, validateDoc, type Block, type Doc, type SizedPage } from '../../src/index.js'
import { MIXED } from '../fixtures/index.js'

const A4 = { w: 21000, h: 29700 }

const frame = (id: string, y: number, h: number): Block => ({ id, r: 0, type: 'frame', page: 'p1', x: 2000, y, w: 17000, h, kids: [] })
const ink = (id: string, x: number, y: number, w: number, h: number): Block => ({ id, r: 0, type: 'ink', page: 'p1', x, y, w, h, strokes: [{ pts: [0, 0, 128, w, h, 128], color: 'ink', width: 'm' }] })
const pageBreak = (id: string, y: number): Block => ({ id, r: 0, type: 'break', page: 'p1', x: 0, y, w: 21000, h: 0 })

/** A note of one long page, of A4 unless said otherwise, holding these blocks. */
function long(blocks: readonly Block[], more: Partial<SizedPage> = {}): Doc {
  const page = { id: 'p1', ...A4, bg: 'blank' as const, free: blocks.map((block) => block.id), long: true as const, ...more }
  return validateDoc({ v: SCHEMA_VERSION, id: 'd1', title: 'Waves', rev: 1, pages: ['p1'], page: { p1: page }, block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: {}, rules: [] })
}

const sizeOf = (doc: Doc): { w: number; h: number } => {
  const page = doc.page[doc.pages[0]!] as SizedPage
  const { w, h } = drawnSize(doc, page)
  return { w, h }
}

describe('the size a long page is drawn at', () => {
  it('is one sheet of its paper when nothing reaches its foot', () => {
    expect(sizeOf(long([]))).toEqual({ w: 21000, h: 29700 })
    expect(sizeOf(long([frame('f1', 2000, 10000)]))).toEqual({ w: 21000, h: 29700 })
  })

  it('keeps a third of a sheet of room under the lowest thing', () => {
    // Text down to 300 mm: 300 + 99 mm.
    expect(sizeOf(long([frame('f1', 2000, 28000)]))).toEqual({ w: 21000, h: 39900 })
    expect(sizeOf(long([frame('f1', 2000, 3000), ink('a1', 5000, 60000, 1000, 2000)]))).toEqual({ w: 21000, h: 71900 })
    // A page break at the foot keeps its page.
    expect(sizeOf(long([pageBreak('k1', 50000)]))).toEqual({ w: 21000, h: 59900 })
  })

  it('grows right only when endless across, keeping a third of a sheet of room there', () => {
    const timeline = ink('a1', 3000, 5000, 37000, 1000)
    // As wide as its paper, it keeps no room to the right, but hides nothing that lies past the paper's edge.
    expect(sizeOf(long([timeline]))).toEqual({ w: 40000, h: 29700 })
    expect(sizeOf(long([frame('f1', 2000, 3000)]))).toEqual({ w: 21000, h: 29700 })
    // A timeline out to 400 mm: 400 + 70 mm.
    expect(sizeOf(long([timeline], { wide: true }))).toEqual({ w: 47000, h: 29700 })
    // Never narrower than the paper; a text to the right margin leaves 50 mm of room past the paper's edge.
    expect(sizeOf(long([], { wide: true }))).toEqual({ w: 21000, h: 29700 })
    expect(sizeOf(long([frame('f1', 2000, 3000)], { wide: true }))).toEqual({ w: 26000, h: 29700 })
    // A page break lies across the paper: it widens nothing.
    expect(sizeOf(long([pageBreak('k1', 3000)], { wide: true }))).toEqual({ w: 21000, h: 29700 })
  })

  it('grows left too when endless across, keeping as much room left of the furthest left thing, and never up', () => {
    const full = (doc: Doc) => drawnSize(doc, doc.page[doc.pages[0]!] as SizedPage)
    // Nothing near the left edge: the sheet begins at the paper's edge.
    expect(full(long([], { wide: true })).left).toBeUndefined()
    expect(full(long([ink('a1', 8000, 5000, 4000, 1000)], { wide: true })).left).toBeUndefined()
    // A text at the left margin: 70 mm of room left of it, 50 mm past the paper's edge, as on the right.
    expect(full(long([frame('f1', 2000, 3000)], { wide: true }))).toEqual({ w: 26000, h: 29700, left: -5000 })
    // Written 100 mm left of the paper: 70 mm more beyond it.
    expect(full(long([ink('a1', -10000, 5000, 4000, 1000)], { wide: true }))).toEqual({ w: 21000, h: 29700, left: -17000 })
    // As wide as its paper, no room is kept, but nothing lying past the left edge is hidden.
    expect(full(long([frame('f1', 2000, 3000)])).left).toBeUndefined()
    expect(full(long([ink('a1', -3000, 5000, 4000, 1000)]))).toEqual({ w: 21000, h: 29700, left: -3000 })
  })

  it('takes its room from the paper: A4 across keeps 70 mm below and 99 mm to the right', () => {
    const doc = long([ink('a1', 3000, 20000, 30000, 1000)], { w: 29700, h: 21000, wide: true })
    expect(sizeOf(doc)).toEqual({ w: 42900, h: 28000 })
  })

  it('follows the note as it changes, and shrinks back when things are taken away', () => {
    const doc = long([frame('f1', 2000, 3000)])
    const grown = apply(doc, [{ op: 'update', id: 'f1', set: { h: 40000 } }]).doc
    expect(sizeOf(grown)).toEqual({ w: 21000, h: 51900 })
    expect(sizeOf(apply(grown, [{ op: 'remove', id: 'f1' }]).doc)).toEqual({ w: 21000, h: 29700 })
    // Worked out once for each state of the note.
    const page = grown.page.p1 as SizedPage
    expect(drawnSize(grown, page)).toBe(drawnSize(grown, page))
  })

  it('is its own size for a page that is not long', () => {
    const page = MIXED.page[MIXED.pages[0]!] as SizedPage
    expect(drawnSize(MIXED, page)).toBe(page)
  })
})
