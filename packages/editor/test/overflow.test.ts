// What a text on a note's pages changes as it is drawn at another height: its own height, the pages it runs on over, and
// what lies below it.
import { apply, createDoc, partsOf, SHEETS, writingHeight, type Block, type Doc, type Frame } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { heightOp, textOps } from '../src/index.js'

/** The room of a new note's text on its page. */
const ROOM = writingHeight(SHEETS.A4)

/** A new note whose frame holds five lines, t0 to t4. */
function fiveLines(): { doc: Doc; frame: string } {
  const doc = createDoc()
  const frame = doc.page[doc.pages[0]!]!.free[0]!
  const lines = [0, 1, 2, 3, 4].map((n) => ({ op: 'add' as const, block: { id: `t${n}`, r: 0, type: 'text', parent: frame, role: 'p', indent: 0, md: `Line ${n}` } as Block }))
  return { doc: apply(doc, lines).doc, frame }
}

const text = (doc: Doc, id: string): Frame => doc.block.get(id) as Frame
/** The note once its text is drawn `h` tall, its last line ending at `foot`. */
const drawn = (doc: Doc, id: string, h: number, foot = h): Doc => apply(doc, textOps(doc, text(doc, id), { h, foot })).doc
const ink = (id: string, page: string, y: number): Block => ({ id, r: 0, type: 'ink', page, x: 2500, y, w: 3000, h: 1000, strokes: [{ pts: [0, 0, 128, 3000, 1000, 128], color: 'ink', width: 'm' }] }) as Block

describe('a text on a note’s pages', () => {
  it('stays on its page while its lines do, whatever room its last line keeps below it', () => {
    const { doc, frame } = fiveLines()
    const after = drawn(doc, frame, ROOM + 100, ROOM)
    expect(after.pages).toHaveLength(1)
    expect(text(after, frame).h).toBe(ROOM)
  })

  it('runs on over a new page once a line of it does not fit, one text still, and lets the page go again', () => {
    const { doc, frame } = fiveLines()
    const grown = drawn(doc, frame, ROOM + 800)
    expect(grown.pages).toHaveLength(2)
    expect(text(grown, frame).kids).toHaveLength(5)
    expect(partsOf(grown, text(grown, frame)).map((part) => part.h)).toEqual([ROOM, 800])
    const again = drawn(grown, frame, ROOM - 300)
    expect(again.pages).toEqual(doc.pages)
  })

  it('brings the pages it lacks though its height is as it was', () => {
    const { doc, frame } = fiveLines()
    const behind = apply(doc, [{ op: 'update', id: frame, set: { h: ROOM + 900 } }]).doc
    expect(partsOf(behind, text(behind, frame))).toHaveLength(1)
    expect(drawn(behind, frame, ROOM + 900).pages).toHaveLength(2)
  })

  it('takes what lay below it along to the page it ends on, still below it', () => {
    const { doc, frame } = fiveLines()
    const with1 = apply(doc, [{ op: 'update', id: frame, set: { h: 20000 } }, { op: 'add', block: ink('k', doc.pages[0]!, 23000) }, { op: 'add', block: ink('m', doc.pages[0]!, 28200) }]).doc
    const after = drawn(with1, frame, ROOM + 800)
    expect(after.block.get('k')).toMatchObject({ page: after.pages[1], y: 2000 + 800 + 500 })
    // What lies in the page's bottom margin is in no text's way.
    expect(after.block.get('m')).toMatchObject({ page: doc.pages[0], y: 28200 })
  })

  it('goes up as it grows past the paper’s foot when it began too low to run on', () => {
    const { doc, frame } = fiveLines()
    const low = apply(doc, [{ op: 'move', id: frame, to: { page: doc.pages[0]!, x: 2000, y: 28000 } }]).doc
    expect(text(drawn(low, frame, 1500), frame)).toMatchObject({ y: 28000, h: 1500 })
    expect(text(drawn(low, frame, 2500), frame)).toMatchObject({ y: 29700 - 2500, h: 2500 })
  })
})

describe("a frame's height", () => {
  it('is written as drawn when it is more than 1 mm off', () => {
    const { doc, frame } = fiveLines()
    const f = doc.block.get(frame) as Frame
    expect(heightOp(f, 50)).toBeUndefined()
    expect(heightOp(f, 3456.4)).toEqual({ op: 'update', id: frame, set: { h: 3456 } })
  })
})
