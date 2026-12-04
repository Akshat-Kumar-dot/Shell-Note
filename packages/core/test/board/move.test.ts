// A step moved finds the ink written on it through what points to what (piece 3), not by looking through every block:
// on random boards, after random changes that hand what points to what on from change to change, the moves must be
// exactly those a walk through every block gives, in the same order.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, moveOps, type Doc, type Id, type Op } from '../../src/index.js'
import { Namer, planTransaction, transactions } from '../arbitraries.js'
import { BOARD } from '../fixtures/index.js'

/** The moves as found before: every block looked at, in the note's order. */
function walked(doc: Doc, ids: Iterable<Id>, dx: number, dy: number): Op[] {
  const nodes = new Set(ids)
  if (dx === 0 && dy === 0) return []
  const ops: Op[] = []
  for (const block of doc.block.list()) {
    const moves = (block.type === 'node' && nodes.has(block.id)) || (block.type === 'ink' && block.on !== undefined && nodes.has(block.on))
    if (moves && 'page' in block) ops.push({ op: 'move', id: block.id, to: { page: block.page, x: block.x + dx, y: block.y + dy } })
  }
  return ops
}

describe('a step moved, with the ink on it', () => {
  it('moves what a walk through every block would move, in the same order, change after change', () => {
    fc.assert(
      fc.property(transactions, fc.array(fc.nat(), { minLength: 1, maxLength: 6 }), fc.integer({ min: -3000, max: 3000 }), (plan, picks, dx) => {
        const namer = new Namer()
        let doc = BOARD
        for (const seeds of plan) {
          const { ops } = planTransaction(namer, doc, seeds)
          if (ops.length > 0) doc = apply(doc, ops).doc
          // Some steps, some ink and text boxes among them, and one named twice. The changes may have taken every block
          // away: then there is nothing to choose.
          const ids = doc.block.ids()
          if (ids.length === 0) continue
          const chosen = picks.map((pick) => ids[pick % ids.length]!)
          chosen.push(chosen[0]!)
          expect(moveOps(doc, chosen, dx, 500)).toEqual(walked(doc, chosen, dx, 500))
        }
      }),
      { numRuns: 200 },
    )
  })

  it('on a board of 50,000 steps, costs what it moves', () => {
    // Made directly, as a file would hold it: 49,990 steps added one by one would take the test seconds.
    const page = BOARD.pages[0]!
    const blocks = BOARD.block.edit()
    const free = [...BOARD.page[page]!.free]
    for (let n = 0; n < 49_990; n++) {
      blocks.set(`s${n}`, { id: `s${n}`, r: 0, type: 'node', page, x: (n % 200) * 6000, y: Math.floor(n / 200) * 3000 + 20_000, w: 4000, h: 1600, shape: 'box', md: `${n}` })
      free.push(`s${n}`)
    }
    blocks.set('k50', { id: 'k50', r: 0, type: 'ink', page, x: 0, y: 20_000, w: 1000, h: 500, on: 's25000', strokes: [{ pts: [0, 0, 128, 500, 400, 128], color: 'red', width: 'm' }] })
    free.push('k50')
    let doc: Doc = { ...BOARD, block: blocks.freeze(), page: { ...BOARD.page, [page]: { ...BOARD.page[page]!, free } } }
    // The first move makes what points to what; each change after hands it on.
    doc = apply(doc, moveOps(doc, ['s25000'], 100, 0)).doc
    let took = 0
    for (let i = 0; i < 100; i++) {
      const before = performance.now()
      const ops = moveOps(doc, ['s25000'], 100, 0)
      took += performance.now() - before
      doc = apply(doc, ops).doc
    }
    // A hundred moves in what one walk through every block took before.
    expect(took).toBeLessThan(30)
    expect(moveOps(doc, ['s25000'], 1, 0).map((op) => (op.op === 'move' ? op.id : op.op))).toEqual(['s25000', 'k50'])
  })
})
