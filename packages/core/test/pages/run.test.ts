// A text that runs on through a note's pages: which pages it covers, the pages it brings and lets go of, a page put in,
// taken out or moved where it runs, and the boxes of a note made before joined into one.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  apply, heightOps, insertPageOps, joinParts, joinTexts, movePageOps, pagesNeeded, removePageOps, partsOf, runningTexts, runsOn, SCHEMA_VERSION, textBefore, validateDoc, writingHeight,
  type Block, type Doc, type Frame, type Id, type Lay, type Op,
} from '../../src/index.js'

const A4 = { w: 21000, h: 29700 }
/** The room of a box at the top of an A4 page's writing area, and a whole page's. */
const TALL = 25700

const para = (id: Id, parent: Id): Block => ({ id, r: 0, type: 'text', parent, role: 'p', indent: 0, md: `Words of ${id}` }) as Block
const box = (id: Id, page: Id, y: number, h: number, kids: Id[], more: Partial<Frame> = {}): Block => ({ id, r: 0, type: 'frame', page, x: 2000, y, w: 17000, h, kids, ...more }) as Block
const ink = (id: Id, page: Id, y: number): Block => ({ id, r: 0, type: 'ink', page, x: 3000, y, w: 1000, h: 500, strokes: [{ pts: [0, 0, 128, 1000, 500, 128], color: 'ink', width: 'm' }] }) as Block

function note(pages: Id[], blocks: Block[], sizes: Record<Id, { w: number; h: number }> = {}): Doc {
  return validateDoc({
    v: SCHEMA_VERSION, id: 'doc', title: 'Pages', rev: 1, pages,
    page: Object.fromEntries(pages.map((id) => [id, { id, ...(sizes[id] ?? A4), bg: 'blank', free: blocks.filter((block) => 'page' in block && block.page === id).map((block) => block.id) }])),
    block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: {}, rules: [],
  })
}

/** Ids no test note uses. */
const freshIds = (): (() => Id) => {
  let n = 0
  return () => `new${n++}`
}

/** Each block of a text as tall as `each`, one under another. */
const even = (each: number): Lay => (frame) => new Map(frame.kids.map((kid, i) => [kid, { top: i * each, bottom: (i + 1) * each }]))

const frame = (doc: Doc, id: Id): Frame => doc.block.get(id) as Frame
const same = (a: Doc, b: Doc): void => {
  expect({ ...a, rev: 0, block: 0 }).toEqual({ ...b, rev: 0, block: 0 })
  expect(Object.fromEntries([...a.block.pairs()].map(([id, block]) => [id, { ...block, r: 0 }]))).toEqual(Object.fromEntries([...b.block.pairs()].map(([id, block]) => [id, { ...block, r: 0 }])))
}

/** Applied, checked, and undone to the very note it was. */
function done(doc: Doc, ops: Op[]): Doc {
  if (ops.length === 0) return doc
  const result = apply(doc, ops)
  validateDoc({ ...result.doc, block: Object.fromEntries(result.doc.block.pairs()) })
  same(apply(result.doc, result.inverse).doc, doc)
  return result.doc
}

describe('which pages a text covers', () => {
  it('its own page while it fits, then the pages after, each to its foot', () => {
    const doc = (h: number): Doc => note(['p1', 'p2', 'p3'], [box('f', 'p1', 2000, h, ['a']), para('a', 'f')])
    expect(partsOf(doc(TALL), frame(doc(TALL), 'f'))).toEqual([{ page: 'p1', y: 2000, h: TALL }])
    expect(runsOn(doc(TALL), frame(doc(TALL), 'f'))).toBe(false)
    expect(partsOf(doc(TALL + 1200), frame(doc(TALL + 1200), 'f'))).toEqual([{ page: 'p1', y: 2000, h: TALL }, { page: 'p2', y: 2000, h: 1200 }])
    // Taller than the note's pages hold: as far as they go.
    expect(partsOf(doc(9 * TALL), frame(doc(9 * TALL), 'f'))).toHaveLength(3)
    expect(pagesNeeded(doc(9 * TALL), frame(doc(9 * TALL), 'f'))).toBe(9)
  })

  it('ends at a page of another size, and never runs on an endless sheet or from a page’s foot', () => {
    const mixed = note(['p1', 'p2'], [box('f', 'p1', 2000, 40000, ['a']), para('a', 'f')], { p2: { w: 14800, h: 21000 } })
    expect(partsOf(mixed, frame(mixed, 'f'))).toHaveLength(1)
    const low = note(['p1', 'p2'], [box('f', 'p1', 27500, 4000, ['a']), para('a', 'f')])
    expect(runsOn(low, frame(low, 'f'))).toBe(false)
  })
})

describe('a text grown or shrunk', () => {
  it('goes on to the page after when it is bare, and has a page put in before one that is not', () => {
    const bare = note(['p1', 'p2'], [box('f', 'p1', 2000, 1000, ['a']), para('a', 'f')])
    expect(done(bare, heightOps(bare, frame(bare, 'f'), TALL + 500, freshIds())).pages).toEqual(['p1', 'p2'])
    const drawn = note(['p1', 'p2'], [box('f', 'p1', 2000, 1000, ['a']), para('a', 'f'), ink('k', 'p2', 5000)])
    const grown = done(drawn, heightOps(drawn, frame(drawn, 'f'), TALL + 500, freshIds()))
    expect(grown.pages).toEqual(['p1', 'new0', 'p2'])
    expect(partsOf(grown, frame(grown, 'f')).map((row) => row.page)).toEqual(['p1', 'new0'])
    // Where it already runs, what is drawn beside it is no reason for a page more.
    const beside = note(['p1', 'p2'], [box('f', 'p1', 2000, TALL + 500, ['a']), para('a', 'f'), ink('k', 'p2', 15000)])
    expect(done(beside, heightOps(beside, frame(beside, 'f'), TALL + 900, freshIds())).pages).toEqual(['p1', 'p2'])
  })

  it('lets go of the last pages it leaves bare, and of no other', () => {
    const three = note(['p1', 'p2', 'p3'], [box('f', 'p1', 2000, 2 * TALL + 500, ['a']), para('a', 'f')])
    expect(done(three, heightOps(three, frame(three, 'f'), 900, freshIds())).pages).toEqual(['p1'])
    const drawn = note(['p1', 'p2', 'p3'], [box('f', 'p1', 2000, 2 * TALL + 500, ['a']), para('a', 'f'), ink('k', 'p2', 5000)])
    expect(done(drawn, heightOps(drawn, frame(drawn, 'f'), 900, freshIds())).pages).toEqual(['p1', 'p2'])
    // A page put at the end by hand, which the text never reached, stays.
    const spare = note(['p1', 'p2', 'p3'], [box('f', 'p1', 2000, TALL + 500, ['a']), para('a', 'f')])
    expect(done(spare, heightOps(spare, frame(spare, 'f'), 900, freshIds())).pages).toEqual(['p1', 'p2', 'p3'])
  })

  it('keeps a page another text still runs on', () => {
    const two = note(['p1', 'p2'], [box('f', 'p1', 2000, TALL + 500, ['a'], { w: 8000 }), box('g', 'p1', 2000, TALL + 900, ['b'], { x: 11000, w: 8000 }), para('a', 'f'), para('b', 'g')])
    expect(done(two, heightOps(two, frame(two, 'f'), 900, freshIds())).pages).toEqual(['p1', 'p2'])
  })
})

describe('a page where a text runs', () => {
  const kids = ['a', 'b', 'c', 'd', 'e', 'g', 'h']
  // Each paragraph 10 cm: a and b on page 1, c across its foot, d and e on page 2, g across its foot, h on page 3.
  const doc = note(['p1', 'p2', 'p3'], [box('f', 'p1', 2000, 70000, kids), ...kids.map((id) => para(id, 'f')), ink('k', 'p2', 9000)])
  const lay = even(10000)

  it('put in is blank: the text is parted there, a paragraph across the line whole after it', () => {
    const out = done(doc, insertPageOps(doc, 1, lay, freshIds()))
    expect(out.pages).toEqual(['p1', 'new1', 'p2', 'p3'])
    expect(out.page.new1).toMatchObject({ free: [] })
    expect(frame(out, 'f').kids).toEqual(['a', 'b'])
    expect(runsOn(out, frame(out, 'f'))).toBe(false)
    expect(frame(out, 'new0')).toMatchObject({ page: 'p2', x: 2000, y: 2000, w: 17000, kids: ['c', 'd', 'e', 'g', 'h'] })
  })

  it('taken out goes with what is on it and the words that begin on it, and no others', () => {
    const second = done(doc, removePageOps(doc, 'p2', lay))
    expect(second.pages).toEqual(['p1', 'p3'])
    expect(frame(second, 'f').kids).toEqual(['a', 'b', 'c', 'h'])
    expect(second.block.has('k')).toBe(false)
    // The page the text begins on: it goes on from the page after.
    const first = done(doc, removePageOps(doc, 'p1', lay))
    expect(first.pages).toEqual(['p2', 'p3'])
    expect(frame(first, 'f')).toMatchObject({ page: 'p2', y: 2000, kids: ['d', 'e', 'g', 'h'] })
    expect(first.block.has('k')).toBe(true)
  })

  it('moved takes its words along', () => {
    const out = done(doc, movePageOps(doc, 'p2', 2, lay, freshIds()))
    expect(out.pages).toEqual(['p1', 'p3', 'p2'])
    const words = out.pages.map((page) => (out.page[page] as { free: Id[] }).free.flatMap((id) => (out.block.get(id)?.type === 'frame' ? frame(out, id).kids : [])))
    expect(words).toEqual([['a', 'b'], ['g', 'h'], ['c', 'd', 'e']])
  })

  it('joined again, the text is one', () => {
    const parted = done(doc, insertPageOps(doc, 1, lay, freshIds()))
    const back = done(parted, removePageOps(parted, 'new1', lay))
    const part = frame(back, 'new0')
    expect(textBefore(back, part)?.id).toBe('f')
    const joined = done(back, joinTexts(back, frame(back, 'f'), part))
    expect(frame(joined, 'f').kids).toEqual(kids)
    expect(partsOf(joined, frame(joined, 'f')).map((row) => row.page)).toEqual(['p1', 'p2', 'p3'])
  })
})

describe('the boxes of a text made before', () => {
  it('become one, over the same pages', () => {
    const doc = note(['p1', 'p2', 'p3'], [box('f', 'p1', 5000, 22000, ['a', 'b'], { next: 'g' }), box('g', 'p2', 2000, 25000, ['c'], { next: 'h' }), box('h', 'p3', 2000, 3000, ['d']), para('a', 'f'), para('b', 'f'), para('c', 'g'), para('d', 'h'), ink('k', 'p2', 9000)])
    for (const id of ['f', 'g', 'h']) {
      const out = done(doc, joinParts(doc, id))
      expect(runningTexts(out).map((text) => text.id)).toEqual(['f'])
      expect(frame(out, 'f').kids).toEqual(['a', 'b', 'c', 'd'])
      expect(frame(out, 'f').next).toBeUndefined()
      expect(partsOf(out, frame(out, 'f')).map((row) => row.page)).toEqual(['p1', 'p2', 'p3'])
      expect((out.page.p2 as { free: Id[] }).free).toEqual(['k'])
    }
  })

  it('but for a part moved elsewhere, a text of its own from there', () => {
    const doc = note(['p1', 'p2', 'p3'], [box('f', 'p1', 2000, 22000, ['a'], { next: 'g' }), box('g', 'p2', 2000, 25000, ['b'], { next: 'h' }), box('h', 'p3', 9000, 3000, ['c']), para('a', 'f'), para('b', 'g'), para('c', 'h')])
    const out = done(doc, joinParts(doc, 'f'))
    expect(frame(out, 'f').kids).toEqual(['a', 'b'])
    expect(frame(out, 'h')).toMatchObject({ page: 'p3', y: 9000, kids: ['c'] })
    expect(out.block.list().some((block) => block.type === 'frame' && block.next !== undefined)).toBe(false)
    const apart = note(['p1', 'p2'], [box('f', 'p1', 2000, 22000, ['a'], { next: 'g' }), box('g', 'p2', 2000, 25000, ['b'], { x: 3000 }), para('a', 'f'), para('b', 'g')])
    const kept = done(apart, joinParts(apart, 'g'))
    expect(frame(kept, 'f').kids).toEqual(['a'])
    expect(frame(kept, 'g').kids).toEqual(['b'])
    expect(frame(kept, 'f').next).toBeUndefined()
  })
})

it('whatever is done to its pages, a text loses no word but those that begin on a page taken out, and keeps their order', () => {
  const words = (doc: Doc): Id[] => doc.pages.flatMap((page) => (doc.page[page] as { free: Id[] }).free.flatMap((id) => (doc.block.get(id)?.type === 'frame' ? frame(doc, id).kids : [])))
  fc.assert(
    fc.property(fc.array(fc.integer({ min: 600, max: 30000 }), { minLength: 1, maxLength: 14 }), fc.integer({ min: 0, max: 24000 }), fc.array(fc.record({ what: fc.constantFrom('in', 'out', 'join'), at: fc.nat(20) }), { maxLength: 6 }), (heights, down, steps) => {
      const tall = new Map(heights.map((h, i) => [`k${i}`, h]))
      const kids = [...tall.keys()]
      const lay: Lay = (text) => {
        let y = 0
        return new Map(text.kids.map((kid) => [kid, { top: y, bottom: (y += tall.get(kid)!) }]))
      }
      const height = (text: Frame): number => Math.max(0, ...[...lay(text).values()].map((one) => one.bottom))
      const fresh = freshIds()
      let doc = note(['p1'], [box('f', 'p1', 2000 + down, 0, kids), ...kids.map((id) => para(id, 'f'))])
      const settle = (): void => {
        for (const block of doc.block.list()) if (block.type === 'frame') doc = done(doc, heightOps(doc, frame(doc, block.id), height(frame(doc, block.id)), fresh))
      }
      settle()
      let expected = kids
      for (const { what, at } of steps) {
        if (what === 'in') {
          const before = words(doc)
          const i = 1 + (at % doc.pages.length)
          doc = done(doc, insertPageOps(doc, i, lay, fresh))
          expect((doc.page[doc.pages[i]!] as { free: Id[] }).free).toEqual([])
          expect(words(doc)).toEqual(before)
        } else if (what === 'out' && doc.pages.length > 1) {
          const id = doc.pages[at % doc.pages.length]!
          const before = words(doc)
          doc = done(doc, removePageOps(doc, id, lay))
          const left = words(doc)
          expected = before.filter((kid) => left.includes(kid))
          expect(left).toEqual(expected)
        } else if (what === 'join') {
          const part = doc.block.list().find((block): block is Frame => block.type === 'frame' && textBefore(doc, block) !== undefined)
          if (part) doc = done(doc, joinTexts(doc, textBefore(doc, part)!, part))
        }
        settle()
        expect(words(doc)).toEqual(expected)
        for (const text of runningTexts(doc)) expect(partsOf(doc, text)).toHaveLength(pagesNeeded(doc, text))
        for (const row of runningTexts(doc).flatMap((text) => partsOf(doc, text))) expect(row.y + row.h).toBeLessThanOrEqual(2000 + writingHeight(A4))
      }
    }),
    { numRuns: 150 },
  )
})
