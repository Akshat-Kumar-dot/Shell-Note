// A new step placed (Tab, board.add after or before) through what points to what and the squares kept with it (piece
// 4): the steps that link to the chosen one, and what lies along the way the new step can go, found without listing
// every step. Handed on from change to change, they must place it exactly as a note opened afresh does, where all of it
// is worked out from the start; and on a board of 50,000 steps a step is placed in what it costs.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, parseDoc, plainOf, stepOps, type Doc } from '../../src/index.js'
import { Namer, planTransaction, transactions } from '../arbitraries.js'
import { BOARD } from '../fixtures/index.js'

const afresh = (doc: Doc): Doc => parseDoc(structuredClone(plainOf(doc)))
const place = (doc: Doc, id: string, side: 'after' | 'before'): unknown => {
  try {
    return stepOps(doc, id, side, { md: 'New', shape: 'diamond' }, () => 'zz9')
  } catch (error) {
    return `refused: ${(error as Error).message}`
  }
}

describe('a new step placed', () => {
  it('as a note opened afresh places it, change after change', () => {
    fc.assert(
      fc.property(transactions, fc.nat(), fc.nat(), fc.integer({ min: -3000, max: 3000 }), (plan, pick, other, by) => {
        const namer = new Namer()
        let doc = BOARD
        for (const seeds of plan) {
          const { ops } = planTransaction(namer, doc, seeds)
          if (ops.length > 0) doc = apply(doc, ops).doc
          const steps = doc.block.filter((block) => block.type === 'node')
          if (steps.length === 0) continue
          const chosen = steps[pick % steps.length]!
          const id = chosen.id
          // Another step moved to where the new one would go: the squares must know where it went.
          const moved = steps[other % steps.length]!
          if (moved.id !== id) doc = apply(doc, [{ op: 'move', id: moved.id, to: { page: moved.page, x: chosen.x + by, y: chosen.y + chosen.h + 1600 + (by % 900) } }]).doc
          const fresh = afresh(doc)
          for (const side of ['after', 'before'] as const) expect(place(doc, id, side)).toEqual(place(fresh, id, side))
        }
      }),
      { numRuns: 200 },
    )
  })

  it('on a board of 50,000 steps, in what it costs', () => {
    // Made directly, as a file would hold it, in charts of ten running down.
    const page = BOARD.pages[0]!
    const blocks = BOARD.block.edit()
    const free = [...BOARD.page[page]!.free]
    for (let n = 0; n < 49_990; n++) {
      const [chart, i] = [Math.floor(n / 10), n % 10]
      blocks.set(`s${n}`, { id: `s${n}`, r: 0, type: 'node', page, x: (chart % 71) * 9000, y: Math.floor(chart / 71) * 42_000 + i * 3600 + 20_000, w: 4000, h: 1600, shape: 'box', md: `${n}`, ...(i < 9 ? { to: [{ node: `s${n + 1}` }] } : {}) })
      free.push(`s${n}`)
    }
    const doc: Doc = { ...BOARD, block: blocks.freeze(), page: { ...BOARD.page, [page]: { ...BOARD.page[page]!, free } } }
    // The first makes what points to what; the rest find it kept.
    stepOps(doc, 's25003', 'after', { md: '' }, () => 'zz9')
    // A hundred steps placed in what one took when every block was looked at. The fastest of five runs: a slow run or
    // two, on a busy computer such as one running every test at once, decides nothing.
    let fastest = Infinity
    for (let run = 0; run < 5; run++) {
      const before = performance.now()
      for (let i = 0; i < 100; i++) stepOps(doc, `s${25_000 + i * 10 + (i % 9)}`, i % 2 === 0 ? 'after' : 'before', { md: '' }, () => 'zz9')
      fastest = Math.min(fastest, performance.now() - before)
    }
    expect(fastest).toBeLessThan(30)
  })
})
