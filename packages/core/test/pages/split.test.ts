// A note that is one long page made pages again, as it prints: each page the part the print gives it, every thing where
// the print puts it, a text over pages one text that runs on through them, a break's page taking its id and paper, and the whole
// note made smaller by the print's fit when something lies past the paper's sides. A4 here: 210 × 297 mm, margins of
// 20 mm, so page 1 takes the long page's first 277 mm, and page 2 begins 20 mm down its paper.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, become, cutPages, estimatedLines, isLong, joinPages, merge, partsOf, roomOnPage, SCHEMA_VERSION, settleMerged, splitLong, validateDoc, type Block, type ChildBlock, type Doc, type Frame, type InkBlock, type SizedPage, type TextLine, type TextLines } from '../../src/index.js'
import { content } from '../helpers.js'
import { Namer, planTransaction, transactions, type Seed } from '../arbitraries.js'
import { EMPTY, MIXED, PHYSICS } from '../fixtures/index.js'

const A4 = { w: 21000, h: 29700 }
const LINE = 600
const frame = (id: string, y: number, kids: string[]): Block => ({ id, r: 0, type: 'frame', page: 'p1', x: 2000, y, w: 17000, h: 3000, kids }) as Block
const text = (id: string, parent: string): Block => ({ id, r: 0, type: 'text', parent, role: 'p', indent: 0, md: 'Words.' }) as Block
const ink = (id: string, y: number, h: number, x = 3000, w = 1000): Block => ({ id, r: 0, type: 'ink', page: 'p1', x, y, w, h, strokes: [{ pts: [0, 0, 128, w, h, 128], color: 'ink', width: 'm' }] })
const pageBreak = (id: string, y: number, more: Record<string, unknown> = {}): Block => ({ id, r: 0, type: 'break', page: 'p1', x: 0, y, w: 21000, h: 0, ...more }) as Block

/** A note of one long page, of A4 unless said otherwise, holding these blocks. */
function long(blocks: readonly Block[], more: Partial<SizedPage> = {}): Doc {
  const page = { id: 'p1', ...A4, bg: 'blank' as const, free: blocks.filter((block) => 'page' in block).map((block) => block.id), long: true as const, ...more }
  return validateDoc({ v: SCHEMA_VERSION, id: 'd1', title: 'Waves', rev: 3, view: 'seamless', pages: ['p1'], page: { p1: page }, block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: {}, rules: [] })
}

/** A text's lines: each block as many lines of 6 mm as `count` gives it (one when not), one below another. */
const stacked =
  (count: Record<string, number> = {}): TextLines =>
  (box) => {
    const out: TextLine[] = []
    let y = 0
    for (const kid of box.kids) for (let i = 0; i < (count[kid] ?? 1); i++, y += LINE) out.push({ block: kid, top: y, bottom: y + LINE })
    return out
  }

const placed = (doc: Doc, id: string) => doc.block.get(id) as Block & { page: string; x: number; y: number; w: number; h: number }

describe('a long note made pages', () => {
  it('is its pages as it prints, shown as pages: one page of what fits on one, every thing where it lay', () => {
    const doc = long([frame('f', 2000, ['a', 'b']), text('a', 'f'), text('b', 'f'), ink('i', 5000, 1000)])
    const pages = splitLong(doc, stacked())
    expect(validateDoc(pages)).toBe(pages)
    expect(pages.pages).toEqual(['p1'])
    expect(isLong(pages.page.p1!)).toBe(false)
    expect(pages.page.p1).toEqual({ id: 'p1', ...A4, bg: 'blank', free: ['f', 'i'] })
    expect(pages.view).toBeUndefined()
    expect(placed(pages, 'i')).toMatchObject({ page: 'p1', x: 3000, y: 5000, w: 1000, h: 1000 })
    expect(placed(pages, 'f')).toMatchObject({ page: 'p1', x: 2000, y: 2000, w: 17000, kids: ['a', 'b'] })
  })

  it('puts each thing on the page it prints on, where it prints there, and a text over pages runs on through them', () => {
    // Fifty paragraphs of one line from 20 mm: page 1 ends after the 42nd, at 272 mm; handwriting at 400 mm is on page 2,
    // 20 + 400 − 272 = 148 mm down.
    const kids = Array.from({ length: 50 }, (_, i) => `t${i}`)
    const doc = long([frame('f', 2000, kids), ...kids.map((kid) => text(kid, 'f')), ink('i', 40000, 1000)])
    const lines = stacked()
    expect(cutPages(doc, lines).map((page) => [page.from, page.to])).toEqual([
      [0, 27200],
      [27200, 41000],
    ])
    const pages = splitLong(doc, lines)
    expect(pages.pages).toHaveLength(2)
    const [one, two] = pages.pages.map((id) => pages.page[id]!)
    expect(one!.id).toBe('p1')
    expect(placed(pages, 'i')).toMatchObject({ page: two!.id, y: 2000 + 40000 - 27200 })
    // One text: all the room of page 1, then eight lines of page 2.
    const box = pages.block.get('f') as Frame
    expect(box).toEqual({ id: 'f', r: 0, type: 'frame', page: 'p1', x: 2000, y: 2000, w: 17000, h: 25700 + 8 * LINE, kids })
    expect(partsOf(pages, box)).toEqual([
      { page: 'p1', y: 2000, h: 25700 },
      { page: two!.id, y: 2000, h: 8 * LINE },
    ])
    expect(two!.free).toEqual(['i'])
  })

  it('counts a paragraph taller than a page through the pages it goes through', () => {
    // One paragraph of 100 lines: 42 on page 1, 42 on page 2 (the page ends between two lines), 16 on page 3.
    const doc = long([frame('f', 2000, ['a']), text('a', 'f')])
    const pages = splitLong(doc, stacked({ a: 100 }))
    expect(pages.pages).toHaveLength(3)
    expect(pages.block.get('f')).toMatchObject({ h: 25700 * 2 + 16 * LINE, kids: ['a'] })
    expect(partsOf(pages, pages.block.get('f') as Frame).map((part) => part.page)).toEqual(pages.pages)
  })

  it('gives the page a break begins the break’s id and paper', () => {
    const doc = long([ink('i', 3000, 1000), pageBreak('b', 10000, { paper: { w: 14800, h: 21000 }, bg: 'ruled' }), ink('j', 12000, 1000)])
    const pages = splitLong(doc, stacked())
    expect(pages.pages).toEqual(['p1', 'b'])
    expect(pages.page.b).toEqual({ id: 'b', w: 14800, h: 21000, bg: 'ruled', free: ['j'] })
    expect(pages.block.has('b')).toBe(false)
    // At the top of page 2's writing area, 2 mm below where the break was.
    expect(placed(pages, 'j')).toMatchObject({ page: 'b', y: 2000 + 2000 })
  })

  it('keeps handwriting the print keeps whole on a page there, into its bottom margin', () => {
    const doc = long([ink('a', 27000, 1100, 3000), ink('n', 29000, 1000, 3000)])
    const pages = splitLong(doc, stacked())
    expect(placed(pages, 'a')).toMatchObject({ page: 'p1', y: 27000 })
    expect(placed(pages, 'n')).toMatchObject({ page: pages.pages[1], y: 2000 + 29000 - 27700 })
  })

  it('makes a note wider than its paper as much smaller as it prints, handwriting about its corner, a text narrower', () => {
    // From the text's left edge at 20 mm to the handwriting's end at 300 mm, a margin beside each: 320 mm on 210 mm.
    const fit = 21000 / 32000
    const doc = long([frame('f', 2000, ['a']), text('a', 'f'), ink('j', 10000, 1000, 25000, 5000)], { wide: true })
    const pages = splitLong(doc, stacked())
    expect(pages.pages).toEqual(['p1'])
    expect(pages.page.p1).not.toHaveProperty('wide')
    const j = pages.block.get('j') as InkBlock
    expect(j).toMatchObject({ x: Math.round(25000 * fit), y: Math.round(10000 * fit), w: Math.round(5000 * fit), h: Math.round(1000 * fit) })
    expect(j.strokes[0]!.pts).toEqual([0, 0, 128, Math.round(5000 * fit), Math.round(1000 * fit), 128])
    expect(placed(pages, 'f')).toMatchObject({ x: Math.round(2000 * fit), y: Math.round(2000 * fit), w: Math.round(17000 * fit) })
    // Everything inside the paper's margins.
    expect(j.x + j.w).toBeLessThanOrEqual(21000 - Math.round(2000 * fit))
  })

  it('begins a text of its own where a paragraph has room kept above it, as low as it was', () => {
    // Room of 30 mm above b: its first line at 6 + 30 = 36 mm below the text's top, as the first line of a text.
    const doc = long([frame('f', 2000, ['a', 'b', 'c']), text('a', 'f'), { ...text('b', 'f'), above: 3000 } as Block, text('c', 'f')])
    const lines: TextLines = (box) =>
      box.kids.map((kid, i) => {
        const top = i * LINE + (i >= 1 ? 3000 : 0)
        return { block: kid, top, bottom: top + LINE }
      })
    const pages = splitLong(doc, lines)
    const first = pages.block.get('f') as Frame
    const rest = pages.block.get((pages.block.get('b') as ChildBlock).parent) as Frame
    expect(first).toMatchObject({ page: 'p1', y: 2000, kids: ['a'] })
    expect(first.next).toBeUndefined()
    expect(rest).toMatchObject({ page: 'p1', x: 2000, w: 17000, y: 2000 + LINE + 3000, kids: ['b', 'c'] })
    expect(pages.block.get('b')).not.toHaveProperty('above')
    expect((pages.block.get('c') as ChildBlock).parent).toBe(rest.id)
  })

  it('is one change, as its operations make it, and Undo gives the long note back; joined again, it is one long page', () => {
    const doc = long([ink('i', 3000, 1000), { ...frame('f', 5000, ['a', 'b']) }, text('a', 'f'), { ...text('b', 'f'), above: 1000 } as Block, pageBreak('b2', 10000, { paper: { w: 14800, h: 21000 } }), ink('j', 12000, 1000)], { wide: true })
    const pages = splitLong(doc, stacked())
    const done = become(doc, pages)
    expect(done.doc.pages).toEqual(['p1', 'b2'])
    expect(isLong(done.doc.page.p1!)).toBe(false)
    expect(apply(done.doc, done.inverse).doc.page).toEqual(doc.page)
    const joined = become(done.doc, joinPages(done.doc))
    expect(joined.doc.pages).toEqual(['p1'])
    expect(isLong(joined.doc.page.p1!)).toBe(true)
    expect(joined.doc.block.get('b2')).toMatchObject({ type: 'break', paper: { w: 14800, h: 21000 } })
    expect(apply(joined.doc, joined.inverse).doc.pages).toEqual(['p1', 'b2'])
  })

  it('gives a note that is not one long page back as it is', () => {
    expect(splitLong(MIXED, estimatedLines(MIXED))).toBe(MIXED)
  })
})

/** A note after random transactions, each planned for the note as the ones before it left it. */
function edited(namer: Namer, start: Doc, plan: Seed[][]): Doc {
  let doc = start
  for (const seeds of plan) {
    const { ops } = planTransaction(namer, doc, seeds)
    if (ops.length > 0) doc = apply(doc, ops).doc
  }
  return doc
}

describe('long notes made pages, at random', () => {
  const notes = fc
    .tuple(fc.constantFrom(MIXED, PHYSICS, EMPTY), transactions, transactions)
    .map(([start, before, after]) => edited(new Namer('y'), joinPages(edited(new Namer(), start, before)), after))
    .filter((doc) => isLong(doc.page[doc.pages[0]!]))

  it('loses nothing and keeps every paragraph in its order, is a valid note, comes about by operations, and is the same each time', () => {
    fc.assert(
      fc.property(notes, (doc) => {
        const lines = estimatedLines(doc)
        const pages = splitLong(doc, lines)
        fc.pre(pages !== doc)
        expect(validateDoc(pages)).toBe(pages)
        // Every block but the breaks is there, of its kind; paragraphs in the order they were.
        for (const block of doc.block.list()) {
          if (block.type === 'break') expect(pages.block.has(block.id)).toBe(false)
          else expect(pages.block.get(block.id)?.type).toBe(block.type)
        }
        const order = (note: Doc): string[] =>
          note.pages.flatMap((id) => note.page[id]!.free.map((free) => note.block.get(free)!)).flatMap((block) => (block.type === 'frame' ? (block as Frame).kids : []))
        // A text begins another only where room is kept above a paragraph, or on other paper, or on the page after one too
        // low on its own to run on: each is a run of the paragraphs of one before.
        const boxes = (note: Doc): Frame[] => note.block.list().filter((block): block is Frame => block.type === 'frame')
        for (const box of boxes(pages)) {
          expect(box.next).toBeUndefined()
          const was = boxes(doc).find((one) => one.id === box.id || one.kids.includes(box.kids[0]!))!
          const from = box.kids.length === 0 ? 0 : was.kids.indexOf(box.kids[0]!)
          expect(box.kids).toEqual(was.kids.slice(from, from + box.kids.length))
          if (from > 0 && (doc.block.get(box.kids[0]!) as ChildBlock).above === undefined) {
            const before = boxes(pages).find((one) => one.kids.at(-1) === was.kids[from - 1])!
            const [on, own] = [pages.page[box.page] as SizedPage, pages.page[before.page] as SizedPage]
            expect(on.w !== own.w || on.h !== own.h || roomOnPage(pages, before) === 0).toBe(true)
          }
        }
        expect(order(pages).sort()).toEqual(order(doc).sort())
        // One change, through the operations: Undo can take it back.
        expect(become(doc, pages).doc.pages).toEqual(pages.pages)
        expect(splitLong(doc, lines)).toEqual(pages)
      }),
      { numRuns: 150 },
    )
  })

  it('merges with a version changed apart, made pages on one device or joined into one long page, into one valid note on both', () => {
    /** The merge as each device does it: both get the same note, and each reaches it, settled, through apply(). */
    const both = (base: Doc, laptop: Doc, phone: Doc): void => {
      const onLaptop = merge(laptop, phone, { base, first: 'mine' }).doc
      const onPhone = merge(phone, laptop, { base, first: 'theirs' }).doc
      expect(content(onPhone)).toEqual(content({ ...onLaptop, rev: onPhone.rev }))
      validateDoc(become(laptop, settleMerged(laptop, onLaptop)).doc)
      validateDoc(become(phone, settleMerged(phone, onPhone)).doc)
    }
    fc.assert(
      fc.property(fc.constantFrom(MIXED, PHYSICS), transactions, (start, plan) => {
        const long = joinPages(start)
        both(long, become(long, splitLong(long, estimatedLines(long))).doc, edited(new Namer('y'), long, plan))
        both(start, become(start, long).doc, edited(new Namer('y'), start, plan))
      }),
      { numRuns: 100 },
    )
  })
})
