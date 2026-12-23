// The pages of a note that is one long page (version 8), worked out by the page rule. A4 here: 210 × 297 mm with
// margins of 20 mm, so the first page takes the long page's first 277 mm, and each page after it 257 mm more.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, bodyOf, cutPages, estimatedLines, isLong, isPlacedBlock, joinPages, marginOf, MOST_PAGES, pageNumbers, SCHEMA_VERSION, validateDoc, type Block, type BreakBlock, type ChildBlock, type CutPage, type Doc, type Frame, type Id, type SizedPage, type TextLine, type TextLines } from '../../src/index.js'
import { placing } from '../../src/pages/join.js'
import { Namer, planTransaction, transactions, type Seed } from '../arbitraries.js'
import { BOARD, EMPTY, MIXED, PHYSICS } from '../fixtures/index.js'
import { cloneDoc } from '../helpers.js'

const A4 = { w: 21000, h: 29700 }
/** A line of 6 mm. */
const LINE = 600

const frame = (id: string, page: string, y: number, kids: string[], more: Record<string, unknown> = {}): Block => ({ id, r: 0, type: 'frame', page, x: 2000, y, w: 17000, h: 3000, kids, ...more }) as Block
const text = (id: string, parent: string, role = 'p'): Block => ({ id, r: 0, type: 'text', parent, role, indent: 0, md: 'Words.' }) as Block
/** Handwriting whose one stroke runs corner to corner of its box: its body is its box. */
const ink = (id: string, page: string, y: number, h: number, x = 3000, w = 1000): Block => ({ id, r: 0, type: 'ink', page, x, y, w, h, strokes: [{ pts: [0, 0, 128, w, h, 128], color: 'ink', width: 'm' }] })
const formula = (id: string, y: number, h: number): Block => ({ id, r: 0, type: 'math', page: 'p1', x: 3000, y, w: 4000, h, tex: 'E = mc^2' }) as Block
const pageBreak = (id: string, y: number, more: Record<string, unknown> = {}): Block => ({ id, r: 0, type: 'break', page: 'p1', x: 0, y, w: 21000, h: 0, ...more }) as Block

/** A note of these pages and blocks, each placed block listed on its page in the order given. */
function note(pages: SizedPage[], blocks: readonly Block[], asset: Record<string, unknown> = {}): Doc {
  const page = Object.fromEntries(pages.map((one) => [one.id, { ...one, free: [] as string[] }]))
  for (const block of blocks) if ('page' in block) page[block.page]!.free.push(block.id)
  return validateDoc({ v: SCHEMA_VERSION, id: 'd1', title: 'Waves', rev: 7, pages: pages.map((one) => one.id), page, block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset, rules: [] })
}

/** A note of one long page, of A4 unless said otherwise, holding these blocks. */
const long = (blocks: readonly Block[], more: Partial<SizedPage> = {}): Doc => note([{ id: 'p1', ...A4, bg: 'blank', free: [], long: true, ...more }], blocks)

/** A text's lines: each of its blocks as many lines of 6 mm as `count` gives it (one when not), one below another, each block below the room it keeps above it. */
const stacked =
  (doc: Doc, count: Record<string, number> = {}): TextLines =>
  (box) => {
    const out: TextLine[] = []
    let y = 0
    for (const kid of box.kids) {
      y += (doc.block.get(kid) as ChildBlock).above ?? 0
      for (let i = 0; i < (count[kid] ?? 1); i++, y += LINE) out.push({ block: kid, top: y, bottom: y + LINE })
    }
    return out
  }
const none: TextLines = () => []

/** Each page's part of the long page, from and to. */
const bands = (pages: readonly CutPage[]): [number, number][] => pages.map((page) => [page.from, page.to])

describe('the pages of a long note', () => {
  it('gives a note with nothing on it one page, of its paper', () => {
    expect(cutPages(long([]), none)).toEqual([{ from: 0, to: 0, top: 0, ...A4, bg: 'blank' }])
  })

  it('gives a note of pages, and a board, none: their pages are their own', () => {
    expect(cutPages(MIXED, estimatedLines(MIXED))).toEqual([])
    expect(cutPages(BOARD, estimatedLines(BOARD))).toEqual([])
  })

  it('ends each page at the foot of its writing area, between two lines of a paragraph', () => {
    // A paragraph of 100 lines from 20 mm down: its 43rd line, from 272 to 278 mm, is across the foot of page 1's
    // writing area, 277 mm, and begins page 2; its 85th, from 524 to 530 mm, is across page 2's, 272 + 257 mm.
    const doc = long([frame('f', 'p1', 2000, ['a']), text('a', 'f')])
    expect(cutPages(doc, stacked(doc, { a: 100 }))).toEqual([
      { from: 0, to: 27200, top: 0, ...A4, bg: 'blank' },
      { from: 27200, to: 52400, top: 2000, ...A4, bg: 'blank' },
      { from: 52400, to: 62000, top: 2000, ...A4, bg: 'blank' },
    ])
  })

  it('moves a thing across the end of a page whole to the next, and what lies lower with it', () => {
    // A formula from 270 to 290 mm: page 1 ends at its top, and the handwriting at 280 mm follows on page 2.
    const doc = long([formula('m', 27000, 2000), ink('i', 'p1', 28000, 500, 9000)])
    expect(bands(cutPages(doc, none))).toEqual([
      [0, 27000],
      [27000, 29000],
    ])
  })

  it('cuts only what no page holds, where the page ends', () => {
    // Handwriting 300 mm tall from 200 mm down is taller than a page's writing area: cut at 277 mm, it ends on page 2.
    const doc = long([ink('i', 'p1', 20000, 30000)])
    expect(bands(cutPages(doc, none))).toEqual([
      [0, 27700],
      [27700, 50000],
    ])
  })

  it('keeps what a page begins with whole on it when it fits, though a text beside it would end the page higher', () => {
    // A formula from 270 to 520 mm begins page 2. Beside its foot, a paragraph of three lines from 518 mm is across
    // page 2's end, 527 mm: moved whole, it would end the page at 518 mm, through the formula; it ends at its second
    // line instead, at 524 mm, below the formula.
    const doc = long([formula('m', 27000, 25000), frame('f', 'p1', 51800, ['a']), text('a', 'f')])
    expect(bands(cutPages(doc, stacked(doc, { a: 3 })))).toEqual([
      [0, 27000],
      [27000, 52400],
      [52400, 53600],
    ])
  })

  it('keeps at least two lines of a paragraph either side of a page’s end, or moves it whole', () => {
    // Five lines from 249 mm: the fifth is across 277 mm, and the fourth goes with it, two lines on page 2.
    const five = long([frame('f', 'p1', 24900, ['a']), text('a', 'f')])
    expect(bands(cutPages(five, stacked(five, { a: 5 })))).toEqual([
      [0, 26700],
      [26700, 27900],
    ])
    // Three lines from 261 mm: the third is across, and a line is never left alone on either side: all three go.
    const three = long([frame('f', 'p1', 26100, ['a']), text('a', 'f')])
    expect(bands(cutPages(three, stacked(three, { a: 3 })))).toEqual([
      [0, 26100],
      [26100, 27900],
    ])
    // Six lines from 270 mm: the second is across, and the first is never left alone at the page's foot: all go.
    const six = long([frame('f', 'p1', 27000, ['a']), text('a', 'f')])
    expect(bands(cutPages(six, stacked(six, { a: 6 })))).toEqual([
      [0, 27000],
      [27000, 30600],
    ])
  })

  it('keeps a heading with what follows it', () => {
    // A heading at 265 mm, then a paragraph of three lines across 277 mm: the paragraph goes whole, the heading with it.
    const doc = long([frame('f', 'p1', 26500, ['h', 'a']), text('h', 'f', 'h1'), text('a', 'f')])
    expect(bands(cutPages(doc, stacked(doc, { a: 3 })))).toEqual([
      [0, 26500],
      [26500, 28900],
    ])
  })

  it('moves a formula, picture, diagram or table in a text whole, and goes on between the lines of one taller than a page', () => {
    // A table's rows taken as its lines: four rows from 262 mm, the third across 277 mm, go whole to page 2.
    const table = (rows: number): Block => ({ id: 't', r: 0, type: 'table', parent: 'f', rows: Array.from({ length: rows }, () => ['Cell']) }) as Block
    const small = long([frame('f', 'p1', 26200, ['t']), table(4)])
    expect(bands(cutPages(small, stacked(small, { t: 4 })))).toEqual([
      [0, 26200],
      [26200, 28600],
    ])
    // Fifty rows from 262 mm make a table taller than a page: page 1 ends between two of its rows, at 274 mm.
    const tall = long([frame('f', 'p1', 26200, ['t']), table(50)])
    expect(bands(cutPages(tall, stacked(tall, { t: 50 })))[0]).toEqual([0, 27400])
  })

  it('moves a picture with words beside it whole, the lines beside it with it, and goes on between the lines below it', () => {
    const picture = { id: 'i', r: 0, type: 'image', parent: 'f', asset: 'ab12', wrap: 'left' } as Block
    const doc = note([{ id: 'p1', ...A4, bg: 'blank', free: [], long: true }], [frame('f', 'p1', 2000, ['a', 'i', 'b', 'c']), text('a', 'f'), picture, text('b', 'f'), text('c', 'f')], { ab12: { mime: 'image/png', w: 100, h: 100, bytes: 10 } })
    /** The line above to 256 mm, a picture from there `tall` high, and beside it from its top ten lines of 6 mm, then one of another. */
    const drawn =
      (tall: number): TextLines =>
      () => [
        { block: 'a', top: 23000, bottom: 23600 },
        { block: 'i', top: 23600, bottom: 23600 + tall },
        ...Array.from({ length: 10 }, (_, i) => ({ block: 'b', top: 23600 + i * LINE, bottom: 23600 + (i + 1) * LINE })),
        { block: 'c', top: 29600, bottom: 30200 },
      ]
    // 20 mm of picture ends at 276 mm: page 1 keeps it, and the lines below it go on to the next page.
    expect(bands(cutPages(doc, drawn(1800)))[0]).toEqual([0, 25600 + 3 * LINE])
    // 30 mm would lie across 277 mm: it goes with the lines beside it, and nothing of them stays.
    expect(bands(cutPages(doc, drawn(3000)))[0]).toEqual([0, 25600])
  })

  it('ends a page at a break, the pages after it on the break’s paper', () => {
    const doc = long([ink('i', 'p1', 3000, 1000), pageBreak('b', 10000, { paper: { w: 29700, h: 21000 }, bg: 'ruled' }), ink('j', 'p1', 20000, 1000)])
    expect(cutPages(doc, none)).toEqual([
      { from: 0, to: 10000, top: 0, ...A4, bg: 'blank' },
      { from: 10000, to: 21000, top: 2000, w: 29700, h: 21000, bg: 'ruled', break: 'b' },
    ])
  })

  it('gives two breaks at one height a blank page between them, and a break above the note’s top a blank first page', () => {
    expect(cutPages(long([pageBreak('b', 10000), pageBreak('c', 10000)]), none)).toEqual([
      { from: 0, to: 10000, top: 0, ...A4, bg: 'blank' },
      { from: 10000, to: 10000, top: 2000, ...A4, bg: 'blank', break: 'b' },
      { from: 10000, to: 10000, top: 2000, ...A4, bg: 'blank', break: 'c' },
    ])
    expect(bands(cutPages(long([pageBreak('b', -500), ink('i', 'p1', 3000, 1000)]), none))).toEqual([
      [0, 0],
      [0, 4000],
    ])
  })

  it('moves what lies across a break whole to the page after it, leaving a page blank where it would begin one', () => {
    const across = long([formula('m', 9000, 2000), pageBreak('b', 10000)])
    expect(bands(cutPages(across, none))).toEqual([
      [0, 9000],
      [9000, 11000],
    ])
    const twice = long([formula('m', 9000, 2000), pageBreak('b', 10000), pageBreak('c', 10000)])
    expect(bands(cutPages(twice, none))).toEqual([
      [0, 9000],
      [9000, 9000],
      [9000, 11000],
    ])
  })

  it('prints the whole note at one size, what lies furthest left and right across the paper, each page taking as much more', () => {
    // From 30 mm to 300 mm, and a margin beside each: 310 mm on 210 mm of paper. Each page takes 297 mm × 31 / 21.
    const fit = 21000 / 31000
    const doc = long([ink('i', 'p1', 3000, 1000), ink('j', 'p1', 30000, 1000, 25000, 5000)], { wide: true })
    expect(cutPages(doc, none)).toEqual([{ from: 0, to: 31000, top: 0, ...A4, bg: 'blank', fit, left: 1000 }])
    // Down to 700 mm: page 1 takes 438 mm less its bottom margin, page 2 the rest; both on A4, both at the one size.
    const deep = long([ink('i', 'p1', 3000, 1000), ink('j', 'p1', 69000, 1000, 25000, 5000)], { wide: true })
    const pages = cutPages(deep, none)
    expect(bands(pages)).toEqual([
      [0, Math.floor(29700 / fit) - 2000],
      [Math.floor(29700 / fit) - 2000, 70000],
    ])
    for (const page of pages) expect(page).toMatchObject({ ...A4, fit, left: 1000 })
  })

  it('moves the note across, at full size, when what lies past one side fits across the paper with a margin beside it', () => {
    // From 30 mm left of the paper to 100 mm: 130 mm and two margins fit, so the paper's left edge comes 50 mm left.
    expect(cutPages(long([ink('i', 'p1', 3000, 1000, -3000, 13000)], { wide: true }), none)).toEqual([{ from: 0, to: 4000, top: 0, ...A4, bg: 'blank', left: -5000 }])
    // From 150 mm to 250 mm: the paper's left edge 60 mm in.
    expect(cutPages(long([ink('i', 'p1', 3000, 1000, 15000, 10000)], { wide: true }), none)[0]).toMatchObject({ left: 6000 })
    // Anywhere on the paper, the margins too: printed where it lies.
    expect(cutPages(long([ink('i', 'p1', 3000, 1000, 500, 20000)], { wide: true }), none)[0]).not.toHaveProperty('left')
    expect(cutPages(long([ink('i', 'p1', 3000, 1000, 500, 20000)], { wide: true }), none)[0]).not.toHaveProperty('fit')
  })

  it('judges handwriting a whole line at a time: most of a line on the page, it stays, printed into the bottom margin', () => {
    // Three words from 270 to 276 mm, one with a tail down to 281 mm, across 277 mm: the line, 270 to 281 mm, is
    // mostly above. It stays on page 1, printed whole, and nothing begins a page 2.
    const tail = long([ink('a', 'p1', 27000, 600, 3000), ink('b', 'p1', 27000, 1100, 5000), ink('c', 'p1', 27050, 550, 7000)])
    expect(cutPages(tail, none)).toEqual([{ from: 0, to: 27700, top: 0, ...A4, bg: 'blank', over: ['a', 'b', 'c'] }])
    // The same line from 275 mm: most of it below 277 mm, so the whole line begins page 2.
    const low = long([ink('a', 'p1', 27500, 600, 3000), ink('b', 'p1', 27500, 1100, 5000)])
    expect(cutPages(low, none).map((page) => [page.from, page.to, page.over])).toEqual([
      [0, 27500, undefined],
      [27500, 28600, undefined],
    ])
    // Most of it above, but reaching past the paper's foot, 297 mm: it begins page 2 whole, as it fits there.
    const deep = long([ink('a', 'p1', 25000, 5000, 3000)])
    expect(bands(cutPages(deep, none))).toEqual([
      [0, 25000],
      [25000, 30000],
    ])
    // What lies below the line goes on page 2 as it would; the line stays above it.
    const more = long([ink('a', 'p1', 27000, 1100, 3000), ink('n', 'p1', 29000, 1000, 3000)])
    expect(cutPages(more, none).map((page) => [page.from, page.to, page.over])).toEqual([
      [0, 27700, ['a']],
      [27700, 30000, undefined],
    ])
  })

  it('begins the next page of a joined note with what lay in the margins between its pages, and what follows lower', () => {
    // As in the join's tests: handwriting at 285 mm, in page 1's bottom margin, and page 2's text 13 mm lower.
    const doc = joinPages(
      note(
        [
          { id: 'p1', ...A4, bg: 'blank', free: [] },
          { id: 'p2', ...A4, bg: 'blank', free: [] },
        ],
        [frame('f1', 'p1', 2000, ['a1']), text('a1', 'f1'), ink('foot', 'p1', 28500, 500, 5000, 2000), frame('g', 'p2', 2000, ['g1']), text('g1', 'g')],
      ),
    )
    const lines = stacked(doc)
    const pages = cutPages(doc, lines)
    expect(bands(pages)).toEqual([
      [0, 27700],
      [27700, 29600],
    ])
    // On page 2, the handwriting at the top of its writing area, 28 mm down, and the text below it at 33 mm.
    const onPage = (y: number): number => y - pages[1]!.from + pages[1]!.top
    expect([onPage(28500), onPage(29000)]).toEqual([2800, 3300])
    expect(Object.fromEntries(pageNumbers(doc, pages, lines))).toEqual({ p2: 2, f1: 1, a1: 1, foot: 2, g: 2, g1: 2 })
  })

  it('numbers each block by the page it lies on: a paragraph by its first line, a break by the page it begins', () => {
    // Paragraphs of 45, 50, 1 and no lines from 20 mm: page 2 begins inside the first, at 272 mm, page 3 inside the
    // second, at 524 mm; the break at 600 mm begins page 4.
    const doc = long([frame('f', 'p1', 2000, ['a', 'b', 'c', 'd']), text('a', 'f'), text('b', 'f'), text('c', 'f'), text('d', 'f'), ink('i', 'p1', 40000, 1000), pageBreak('k', 60000), ink('j', 'p1', 60000, 1000)])
    const lines = stacked(doc, { a: 45, b: 50, c: 1, d: 0 })
    const pages = cutPages(doc, lines)
    expect(bands(pages)).toEqual([
      [0, 27200],
      [27200, 52400],
      [52400, 60000],
      [60000, 61000],
    ])
    expect(Object.fromEntries(pageNumbers(doc, pages, lines))).toEqual({ k: 4, f: 1, a: 1, b: 2, c: 3, d: 3, i: 2, j: 4 })
  })

  it('numbers a picture with words beside it by their first line, which it stands a little lower than, on the smallest paper too', () => {
    const doc = note([{ id: 'p1', w: 21000, h: 100, bg: 'blank', free: [], long: true }], [frame('f', 'p1', 0, ['i', 'b']), { id: 'i', r: 0, type: 'image', parent: 'f', asset: 'ab12', wrap: 'right' } as Block, text('b', 'f')], { ab12: { mime: 'image/png', w: 100, h: 100, bytes: 10 } })
    const lines: TextLines = () => [
      { block: 'i', top: 155, bottom: 1000 },
      { block: 'b', top: 0, bottom: 563 },
    ]
    const pages = cutPages(doc, lines)
    expect(pages.length).toBeGreaterThan(1)
    expect(Object.fromEntries(pageNumbers(doc, pages, lines))).toEqual({ f: 1, i: 1, b: 1 })
  })
})

const PAPERS = [
  { w: 21000, h: 29700, bg: 'blank' },
  { w: 21000, h: 29700, bg: 'ruled' },
  { w: 14800, h: 21000, bg: 'blank' },
  { w: 29700, h: 21000, bg: 'grid' },
] as const

/** Where something lies in a page's writing area, and how tall it is, in thousandths of the room. */
const share = fc.integer({ min: 0, max: 1000 })
const pagePlan = fc.record({
  // A4 most often, so that texts run on from page to page; now and then other paper, where a break starts it.
  paper: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.integer({ min: 1, max: 3 }) }),
  things: fc.array(fc.record({ at: share, tall: share }), { maxLength: 3 }),
  text: fc.option(fc.record({ at: share, tall: share, kids: fc.integer({ min: 1, max: 4 }), runsOn: fc.boolean() }), { nil: undefined }),
})
type PagePlan = typeof pagePlan extends fc.Arbitrary<infer T> ? T : never

/**
 * A note of pages as the editor keeps one settled: each page's handwriting and its text inside its writing area, and a
 * page's text continuing the one on the page before, in a part as wide, where the plan says so.
 */
function settled(plans: readonly PagePlan[]): Doc {
  const pages: SizedPage[] = []
  const blocks: Block[] = []
  let before: Record<string, unknown> | undefined
  plans.forEach((plan, i) => {
    const paper = PAPERS[plan.paper]!
    const id = `p${i}`
    pages.push({ id, ...paper, free: [] })
    const margin = marginOf(paper)
    const room = paper.h - 2 * margin
    /** At least 1 mm tall, `tall` thousandths of the room; `at` thousandths of the way down what is left of it. */
    const place = ({ at, tall }: { at: number; tall: number }): { y: number; h: number } => {
      const h = Math.max(100, Math.floor((room * tall) / 1000))
      return { y: margin + Math.floor(((room - h) * at) / 1000), h }
    }
    plan.things.forEach((thing, j) => {
      const { y, h } = place(thing)
      blocks.push(ink(`i${i}x${j}`, id, y, h, 3000 + 1000 * j))
    })
    const last = before
    before = undefined
    if (plan.text) {
      const { y, h } = place(plan.text)
      const kids = Array.from({ length: plan.text.kids }, (_, k) => `t${i}x${k}`)
      const box: Record<string, unknown> = { id: `f${i}`, r: 0, type: 'frame', page: id, x: 2000, y, w: paper.w - 4000, h, kids }
      if (plan.text.runsOn && last) last.next = box.id
      blocks.push(box as Block, ...kids.map((kid) => text(kid, `f${i}`)))
      before = box
    }
  })
  return note(pages, blocks)
}

/** A joined note's lines, from where each paragraph lay on its page: an even share of its part, in one to three lines. */
function linesOfParts(doc: Doc): TextLines {
  const { offsets, tops } = placing(doc)
  const sheetY = (page: string, y: number): number => offsets[doc.pages.indexOf(page)]! + y - tops[doc.pages.indexOf(page)]!
  const slots = new Map<string, TextLine[]>()
  for (const part of doc.block.list()) {
    if (part.type !== 'frame') continue
    part.kids.forEach((kid, k) => {
      const top = sheetY(part.page, part.y + Math.floor((part.h * k) / part.kids.length))
      const bottom = sheetY(part.page, part.y + Math.floor((part.h * (k + 1)) / part.kids.length))
      const count = 1 + (k % 3)
      const at = (n: number): number => top + Math.floor(((bottom - top) * n) / count)
      slots.set(
        kid,
        Array.from({ length: count }, (_, n) => ({ block: kid, top: at(n), bottom: at(n + 1) })),
      )
    })
  }
  return (box) => box.kids.flatMap((kid) => (slots.get(kid) ?? []).map((line) => ({ ...line, top: line.top - box.y, bottom: line.bottom - box.y })))
}

/** A note after random transactions, each planned for the note as the ones before it left it. */
function edited(namer: Namer, start: Doc, plan: Seed[][]): Doc {
  let doc = start
  for (const seeds of plan) {
    const { ops } = planTransaction(namer, doc, seeds)
    if (ops.length > 0) doc = apply(doc, ops).doc
  }
  return doc
}

/** How much of the long page a page takes from top to foot: more when the note prints smaller. */
const tall = (page: CutPage): number => (page.fit === undefined ? page.h : Math.floor(page.h / page.fit))

/** Where what lies on a long page lies: each thing placed on it (handwriting with its id), each line of its texts, each video's mark. */
function spansOf(doc: Doc, lines: TextLines): { top: number; bottom: number; id?: string }[] {
  const page = doc.page[doc.pages[0]!] as SizedPage
  const out: { top: number; bottom: number; id?: string }[] = []
  for (const id of page.free) {
    const block = doc.block.get(id)!
    if (block.type === 'frame') {
      // A picture with words beside it goes with them and its caption, as one: taller than a page, it is cut where the page ends.
      let whole: { block: Id; top: number; bottom: number } | undefined
      for (const line of lines(block)) {
        const span = { top: block.y + line.top, bottom: block.y + line.bottom }
        const picture = doc.block.get(line.block)
        if (whole && (span.top < whole.bottom || line.block === whole.block)) Object.assign(whole, { top: Math.min(whole.top, span.top), bottom: Math.max(whole.bottom, span.bottom) })
        else {
          out.push(span)
          whole = undefined
        }
        if (!whole && picture?.type === 'image' && 'parent' in picture && picture.wrap !== undefined) whole = Object.assign(out.at(-1)!, { block: line.block })
      }
    }
    else if (block.type !== 'break' && isPlacedBlock(block)) {
      const body = bodyOf(block)
      out.push({ top: body.y, bottom: body.y + body.h, ...(block.type === 'ink' ? { id } : {}) })
    }
  }
  for (const clip of doc.clips ?? []) out.push({ top: clip.y, bottom: clip.y + 600 })
  return out
}

describe('the pages of long notes, at random', () => {
  it('gives a joined note the pages it had, each block on the page it was on', () => {
    fc.assert(
      fc.property(fc.array(pagePlan, { minLength: 1, maxLength: 6 }), (plans) => {
        const doc = settled(plans)
        const joined = joinPages(doc)
        const lines = linesOfParts(doc)
        const pages = cutPages(joined, lines)
        const { ends } = placing(doc)
        expect(pages).toHaveLength(doc.pages.length)
        doc.pages.forEach((id, i) => {
          const was = doc.page[id] as SizedPage
          expect(pages[i]).toMatchObject({ from: i === 0 ? 0 : ends[i - 1], top: i === 0 ? 0 : marginOf(was), w: was.w, h: was.h, bg: was.bg })
          if (i < doc.pages.length - 1) expect(pages[i]!.to).toBe(ends[i])
          // A page that began fresh, or on other paper, begins with its break.
          expect(pages[i]!.break).toBe(joined.block.has(id) ? id : undefined)
        })
        const numbers = pageNumbers(joined, pages, lines)
        for (const block of doc.block.list()) {
          if (!joined.block.has(block.id)) continue
          const on = 'page' in block ? block.page : (doc.block.get(block.parent) as Frame).page
          expect(numbers.get(block.id)).toBe(doc.pages.indexOf(on) + 1)
        }
      }),
      { numRuns: 300 },
    )
  })

  /** Notes of pages changed at random, joined into one long page, and changed at random again: breaks, room above blocks, things anywhere. */
  const notes = fc
    .tuple(fc.constantFrom(MIXED, PHYSICS, EMPTY), transactions, transactions)
    .map(([start, before, after]) => edited(new Namer('y'), joinPages(edited(new Namer(), start, before)), after))
    .filter((doc) => isLong(doc.page[doc.pages[0]!]))

  it('cuts the long page into pages from its top, one after another, each within its writing area, each break beginning one', () => {
    fc.assert(
      fc.property(notes, (doc) => {
        const pages = cutPages(doc, estimatedLines(doc))
        fc.pre(pages.length < MOST_PAGES)
        expect(pages[0]).toMatchObject({ from: 0, top: 0 })
        pages.forEach((page, i) => {
          if (i > 0) expect(page).toMatchObject({ from: pages[i - 1]!.to, top: marginOf(page) })
          expect(page.to).toBeGreaterThanOrEqual(page.from)
          expect(page.to - page.from).toBeLessThanOrEqual(tall(page) - marginOf(page) - page.top)
          // One size for the whole note, never larger.
          expect([page.fit, page.left]).toEqual([pages[0]!.fit, pages[0]!.left])
          if (page.fit !== undefined) expect(page.fit).toBeLessThan(1)
        })
        // Each break begins a page, from the top down; at one height, in the order they lie on the page.
        const long = doc.page[doc.pages[0]!] as SizedPage
        const breaks = long.free
          .map((id) => doc.block.get(id)!)
          .filter((block): block is BreakBlock => block.type === 'break')
          .sort((a, b) => a.y - b.y)
        expect(pages.flatMap((page) => (page.break === undefined ? [] : [page.break]))).toEqual(breaks.map((block) => block.id))
      }),
      { numRuns: 200 },
    )
  })

  it('leaves nothing across the end of a page but what the next page cannot hold, or what lies beside what began the page', () => {
    fc.assert(
      fc.property(notes, (doc) => {
        const lines = estimatedLines(doc)
        const pages = cutPages(doc, lines)
        fc.pre(pages.length < MOST_PAGES)
        const spans = spansOf(doc, lines)
        pages.forEach((page) => {
          // Handwriting printed whole on its page ends above the paper's foot, and goes with its line, which begins on
          // the page: a piece level with the line may begin below where the page ends, never a run of pieces alone.
          const whole = (page.over ?? []).map((id) => spans.find((one) => one.id === id)!).sort((a, b) => a.top - b.top)
          const runs: { top: number; bottom: number }[] = []
          for (const span of whole) {
            expect(span.bottom).toBeLessThanOrEqual(page.from + tall(page) - page.top)
            const last = runs.at(-1)
            if (last && span.top <= last.bottom) last.bottom = Math.max(last.bottom, span.bottom)
            else runs.push({ top: span.top, bottom: span.bottom })
          }
          for (const run of runs) expect(run.top).toBeLessThan(page.to)
        })
        pages.slice(0, -1).forEach((page, i) => {
          const next = pages[i + 1]!
          const room = tall(next) - 2 * marginOf(next)
          const limit = page.from + tall(page) - marginOf(page) - page.top
          // The highest the page may end: where it begins when a break ends it; else below that, and below the foot of
          // what it begins with, where its writing area holds that.
          const floor = next.break !== undefined ? page.from : Math.max(page.from + 1, ...spans.filter((span) => span.top <= page.from && span.bottom > page.from && span.bottom <= limit).map((span) => span.bottom))
          // Handwriting goes a line at a time: what lies across where a page ends is printed whole above, or lies in a
          // line that moved no higher (checked by the examples).
          for (const span of spans) if (span.id === undefined && span.top < page.to && span.bottom > page.to) expect(span.bottom - span.top > room || span.top < floor).toBe(true)
        })
      }),
      { numRuns: 200 },
    )
  })

  it('puts every block on a page, a text’s blocks in their order, and gives the same pages each time', () => {
    fc.assert(
      fc.property(notes, (doc) => {
        const lines = estimatedLines(doc)
        const pages = cutPages(doc, lines)
        fc.pre(pages.length < MOST_PAGES)
        const numbers = pageNumbers(doc, pages, lines)
        for (const block of doc.block.list()) {
          const number = numbers.get(block.id)!
          expect(number >= 1 && number <= pages.length).toBe(true)
          if (block.type !== 'frame') continue
          const order = [number, ...block.kids.map((kid) => numbers.get(kid)!)]
          expect(order).toEqual([...order].sort((a, b) => a - b))
        }
        const again = cloneDoc(doc)
        expect(cutPages(again, estimatedLines(again))).toEqual(pages)
      }),
      { numRuns: 200 },
    )
  })
})
