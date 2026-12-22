// A note's pages joined into one long page (version 8). A4 here: 210 × 297 mm, margins of 20 mm, so between two pages
// 40 mm of empty margin folds away, and page 2's things come 257 mm below where they lay on page 2.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, become, foldsOf, fromFiles, isLong, joinPages, marginOf, merge, SCHEMA_VERSION, structureProblems, toFiles, validateDoc, writtenVersion, type Block, type ChildBlock, type Clip, type Doc, type Frame, type FreeBlock, type Op, type SizedPage } from '../../src/index.js'
import { placing } from '../../src/pages/join.js'
import { Namer, planTransaction, transactions, type Seed } from '../arbitraries.js'
import { BOARD, EMPTY, MIXED, PHYSICS } from '../fixtures/index.js'
import { cloneDoc, content } from '../helpers.js'

const A4 = { w: 21000, h: 29700 }
const page = (id: string, more: Partial<SizedPage> = {}): SizedPage => ({ id, ...A4, bg: 'blank', free: [], ...more })
const frame = (id: string, on: string, y: number, h: number, kids: string[], more: Record<string, unknown> = {}): Block => ({ id, r: 0, type: 'frame', page: on, x: 2000, y, w: 17000, h, kids, ...more }) as Block
const text = (id: string, parent: string, md = 'Words.'): Block => ({ id, r: 0, type: 'text', parent, role: 'p', indent: 0, md })
/** Ink whose one stroke runs corner to corner of its box: its body is its box. */
const ink = (id: string, on: string, x: number, y: number, w: number, h: number): Block => ({ id, r: 0, type: 'ink', page: on, x, y, w, h, strokes: [{ pts: [0, 0, 128, w, h, 128], color: 'ink', width: 'm' }] })

/** A note of these pages and blocks, each placed block listed on its page in the order given. */
function note(pages: SizedPage[], blocks: readonly Block[], more: Record<string, unknown> = {}): Doc {
  const page = Object.fromEntries(pages.map((one) => [one.id, { ...one, free: [] as string[] }]))
  for (const block of blocks) if ('page' in block) page[block.page]!.free.push(block.id)
  return validateDoc({ v: SCHEMA_VERSION, id: 'd1', title: 'Waves', rev: 7, pages: pages.map((one) => one.id), page, block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: {}, rules: [], ...more })
}

/** The worked example: a text over two pages, a tick beside a line on page 1, a circle round a word on page 2. */
const WORKED = note(
  [page('p1'), page('p2')],
  [frame('f1', 'p1', 2000, 24000, ['a1', 'a2'], { next: 'f2' }), text('a1', 'f1'), text('a2', 'f1'), ink('tick', 'p1', 500, 4000, 800, 600), frame('f2', 'p2', 2000, 5000, ['b1', 'b2']), text('b1', 'f2'), text('b2', 'f2'), ink('circle', 'p2', 3000, 5000, 3000, 1000)],
)

const at = (doc: Doc, id: string): Block => doc.block.get(id)!

describe('a note’s pages joined into one long page', () => {
  it('stacks the pages with the empty margins between them folded away, and makes a text over two pages one text box', () => {
    const joined = joinPages(WORKED)
    expect(joined.pages).toEqual(['p1'])
    expect(joined.page.p1).toEqual({ id: 'p1', ...A4, bg: 'blank', free: ['f1', 'tick', 'circle'], long: true })
    // The tick stays at 40 mm; the circle, at 50 mm on page 2, comes to 297 − 20 − 20 + 50 = 307 mm.
    expect(at(joined, 'tick')).toMatchObject({ page: 'p1', y: 4000 })
    expect(at(joined, 'circle')).toMatchObject({ page: 'p1', y: 30700 })
    // f2's paragraphs move into f1, keeping their ids; f1 ended 17 mm above the foot of page 1's writing area, kept
    // above b1. f1 now runs from 20 mm to where f2 ended, 70 mm down page 2: 327 mm.
    expect(at(joined, 'f1')).toEqual({ id: 'f1', r: 0, type: 'frame', page: 'p1', x: 2000, y: 2000, w: 17000, h: 30700, kids: ['a1', 'a2', 'b1', 'b2'] })
    expect(at(joined, 'b1')).toEqual({ id: 'b1', r: 0, type: 'text', parent: 'f1', above: 1700, role: 'p', indent: 0, md: 'Words.' })
    expect(at(joined, 'b2')).toEqual({ id: 'b2', r: 0, type: 'text', parent: 'f1', role: 'p', indent: 0, md: 'Words.' })
    expect(joined.block.has('f2')).toBe(false)
    // The text ran on from page 1, on the same paper: no page break.
    expect(joined.block.list().some((block) => block.type === 'break')).toBe(false)
    expect(structureProblems(joined)).toEqual([])
    expect(writtenVersion(joined)).toBe(8)
    // Nothing else of the note changes.
    expect({ ...joined, pages: WORKED.pages, page: WORKED.page, block: WORKED.block }).toEqual(WORKED)
  })

  it('keeps as much of a margin as holds something: handwriting at the foot of page 1 stays, and page 2 comes below it', () => {
    const doc = note([page('p1'), page('p2')], [...WORKED.block.list().filter((block) => block.id !== 'tick'), ink('foot', 'p1', 5000, 28500, 2000, 500)])
    const joined = joinPages(doc)
    // Page 1 keeps 7 mm of its bottom margin: page 2 begins 13 mm lower than before.
    expect(at(joined, 'foot')).toMatchObject({ y: 28500 })
    expect(at(joined, 'circle')).toMatchObject({ y: 30700 + 1300 })
    expect(at(joined, 'b1')).toMatchObject({ above: 1700 + 1300 })
  })

  describe('a text that runs on through the pages', () => {
    // From 20 mm on page 1, 257 mm of it there, and 50 mm on page 2: a2's words go on from one to the other, b1 begins
    // page 2 or not as the feet say.
    const RUNS = (more: Block[] = []): Doc => note([page('p1'), page('p2')], [frame('f1', 'p1', 2000, 25700 + 5000, ['a1', 'a2', 'b1']), text('a1', 'f1'), text('a2', 'f1'), text('b1', 'f1'), ink('circle', 'p2', 3000, 5000, 3000, 1000), ...more])

    it('is one text as tall as its lines, with no page break', () => {
      const joined = joinPages(RUNS())
      expect(at(joined, 'f1')).toMatchObject({ page: 'p1', y: 2000, h: 30700, kids: ['a1', 'a2', 'b1'] })
      expect(at(joined, 'circle')).toMatchObject({ y: 25700 + 5000 })
      expect(joined.block.list().some((block) => block.type === 'break')).toBe(false)
    })

    it('folds the room it leaves at the foot of page 1 away with the margin, so that what is beside its words stays there', () => {
      // 9 mm left below its last line on page 1, a paragraph going on across.
      const joined = joinPages(RUNS(), () => [{ left: 900 }])
      expect(at(joined, 'f1')).toMatchObject({ h: 30700 - 900 })
      expect(at(joined, 'circle')).toMatchObject({ y: 30700 - 900 })
      expect(at(joined, 'b1')).not.toHaveProperty('above')
    })

    it('keeps that room above the paragraph that began page 2 when something else lies in it', () => {
      const joined = joinPages(RUNS([ink('foot', 'p1', 500, 26000, 800, 1400)]), () => [{ left: 900, next: 'b1' }])
      // The handwriting ends 3 mm above the writing area's foot: that much is folded away, 6 mm kept above b1.
      expect(at(joined, 'circle')).toMatchObject({ y: 30700 - 300 })
      expect(at(joined, 'b1')).toMatchObject({ above: 600 })
      expect(at(joined, 'f1')).toMatchObject({ h: 30700 - 300 })
    })
  })

  it('keeps parts moved apart as texts of their own, and starts a page there', () => {
    const doc = note([page('p1'), page('p2')], WORKED.block.list().map((block) => (block.id === 'f2' ? { ...(block as Frame), x: 3000 } : block)))
    const joined = joinPages(doc)
    expect(at(joined, 'f1')).toEqual({ id: 'f1', r: 0, type: 'frame', page: 'p1', x: 2000, y: 2000, w: 17000, h: 24000, kids: ['a1', 'a2'] })
    expect(at(joined, 'f2')).toEqual({ id: 'f2', r: 0, type: 'frame', page: 'p1', x: 3000, y: 27700, w: 17000, h: 5000, kids: ['b1', 'b2'] })
    expect(at(joined, 'b1')).not.toHaveProperty('above')
    // Page 2 no longer began with text running on: a page break, with page 2's id, where it began.
    expect(at(joined, 'p2')).toEqual({ id: 'p2', r: 0, type: 'break', page: 'p1', x: 0, y: 27700, w: 21000, h: 0 })
    expect(joined.page.p1!.free).toEqual(['f1', 'tick', 'p2', 'f2', 'circle'])
  })

  it('starts a page that began fresh with a break, which takes the page’s id', () => {
    const doc = note([page('p1'), page('p2'), page('p3')], [frame('f1', 'p1', 2000, 3000, ['a1']), text('a1', 'f1'), frame('g', 'p2', 2000, 3000, ['g1']), text('g1', 'g'), ink('h', 'p3', 3000, 10000, 2000, 2000)])
    const joined = joinPages(doc)
    expect(at(joined, 'p2')).toMatchObject({ type: 'break', y: 27700 })
    expect(at(joined, 'p3')).toMatchObject({ type: 'break', y: 27700 + 29700 - 4000 })
    expect(at(joined, 'g')).toMatchObject({ y: 27700 })
    expect(at(joined, 'h')).toMatchObject({ y: 27700 + 29700 - 4000 + 10000 - 2000 })
  })

  it('starts a page where the writing area of the page above ended, so what lay in its foot begins the new page', () => {
    const doc = note([page('p1'), page('p2')], [frame('f1', 'p1', 2000, 3000, ['a1']), text('a1', 'f1'), ink('foot', 'p1', 5000, 28500, 2000, 500), frame('g', 'p2', 2000, 3000, ['g1']), text('g1', 'g')])
    const joined = joinPages(doc)
    // Page 1 keeps 7 mm of its bottom margin, which holds the handwriting, and page 2's text comes below it...
    expect(at(joined, 'foot')).toMatchObject({ y: 28500 })
    expect(at(joined, 'g')).toMatchObject({ y: 29000 })
    // ...and the break lies where page 1's writing area ended, above the handwriting.
    expect(at(joined, 'p2')).toMatchObject({ type: 'break', y: 27700 })
  })

  it('starts other paper with a break that carries it, a text running on to it kept as two texts either side', () => {
    const doc = note([page('p1'), page('p2'), page('p3', { bg: 'ruled' }), page('p4', { w: 29700, h: 21000, bg: 'ruled' })], [
      frame('f1', 'p1', 2000, 25700, ['a1'], { next: 'f2' }),
      text('a1', 'f1'),
      frame('f2', 'p2', 2000, 25700, ['b1'], { next: 'f3' }),
      text('b1', 'f2'),
      frame('f3', 'p3', 2000, 3000, ['c1']),
      text('c1', 'f3'),
      ink('d', 'p4', 3000, 4000, 1000, 1000),
    ])
    const joined = joinPages(doc)
    // Pages 1 and 2 are of one paper: the text runs on, one text box, no break.
    expect(at(joined, 'f1')).toMatchObject({ y: 2000, h: 25700 + 25700, kids: ['a1', 'b1'] })
    expect(joined.block.has('p2')).toBe(false)
    // Page 3 is ruled: a break saying so, and the text from there a text of its own below it.
    expect(at(joined, 'p3')).toEqual({ id: 'p3', r: 0, type: 'break', page: 'p1', x: 0, y: 27700 + 25700, w: 21000, h: 0, bg: 'ruled' })
    expect(at(joined, 'f3')).toMatchObject({ y: 27700 + 25700, kids: ['c1'] })
    // Page 4 is A4 across, ruled as page 3: its break carries its size alone.
    expect(at(joined, 'p4')).toEqual({ id: 'p4', r: 0, type: 'break', page: 'p1', x: 0, y: 27700 + 25700 + 25700, w: 29700, h: 0, paper: { w: 29700, h: 21000 } })
    expect(joined.page.p1).toMatchObject({ w: 21000, h: 29700, bg: 'blank', long: true })
  })

  it('keeps a text that skipped a page (one put between later) as two texts, the page between starting with a break', () => {
    const doc = note([page('p1'), page('p2'), page('p3')], [frame('f1', 'p1', 2000, 25700, ['a1'], { next: 'f3' }), text('a1', 'f1'), ink('x', 'p2', 3000, 9000, 1000, 1000), frame('f3', 'p3', 2000, 3000, ['c1']), text('c1', 'f3')])
    const joined = joinPages(doc)
    expect(at(joined, 'f1')).toMatchObject({ kids: ['a1'] })
    expect(at(joined, 'f3')).toMatchObject({ kids: ['c1'] })
    expect(at(joined, 'p2')).toMatchObject({ type: 'break' })
    expect(at(joined, 'p3')).toMatchObject({ type: 'break' })
  })

  it('moves a video’s marks with their pages', () => {
    const media = [{ id: 'v1', kind: 'youtube', video: 'abcdefghijk' }]
    const clips: Clip[] = [
      { id: 'c1', media: 'v1', from: 0, to: 10, page: 'p1', x: 500, y: 9000 },
      { id: 'c2', media: 'v1', from: 20, to: 30, page: 'p2', x: 500, y: 9000 },
    ]
    const joined = joinPages(note([page('p1'), page('p2')], WORKED.block.list(), { media, clips }))
    expect(joined.clips).toEqual([
      { ...clips[0], page: 'p1', y: 9000 },
      { ...clips[1], page: 'p1', y: 9000 + 25700 },
    ])
  })

  it('joins the sample note of three pages: a text continued in a box of another width stays two texts', () => {
    const joined = joinPages(MIXED)
    expect(joined.pages).toEqual(['w1'])
    expect(joined.page.w1).toMatchObject({ w: 21000, h: 29700, bg: 'ruled', long: true })
    expect(at(joined, 'fa')).not.toHaveProperty('next')
    expect(at(joined, 'fc')).toMatchObject({ y: 27700, kids: ['c1'] })
    expect(at(joined, 'gi')).toMatchObject({ y: 31700 })
    expect(at(joined, 'fe')).toMatchObject({ y: 53400 })
    expect(at(joined, 'w2')).toMatchObject({ type: 'break', y: 27700, bg: 'blank' })
    expect(at(joined, 'w3')).toMatchObject({ type: 'break', y: 53400, bg: 'grid' })
    expect(joined.page.w1!.free).toEqual(['fa', 'fb', 'mf', 'df', 'kk', 'w2', 'fc', 'gi', 'w3', 'fe'])
    validateDoc(joined)
  })

  it('gives a board, and a note that is one long page already, back as they are', () => {
    const joined = joinPages(MIXED)
    expect(joinPages(joined)).toBe(joined)
    expect(joinPages(BOARD)).toBe(BOARD)
  })

  it('is saved and opened again as it is, as version 8', () => {
    for (const doc of [PHYSICS, MIXED, EMPTY, WORKED]) {
      const joined = joinPages(doc)
      const files = toFiles(joined)
      expect(files['doc.json']).toMatch(/"v": 8,/u)
      expect(fromFiles(files)).toStrictEqual(joined)
    }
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

describe('the join, on random notes', () => {
  /** A note of pages changed at random: things anywhere, texts continued anywhere, pages added, moved and taken away. */
  const notes = fc.tuple(fc.constantFrom(MIXED, PHYSICS, EMPTY, WORKED), transactions).map(([start, plan]) => edited(new Namer(), start, plan))

  it('gives a valid note of one long page, the same bytes each time, and keeps it as it is when joined again', () => {
    fc.assert(
      fc.property(notes, (doc) => {
        const joined = joinPages(doc)
        validateDoc(joined)
        expect(joined.pages).toHaveLength(1)
        expect(isLong(joined.page[joined.pages[0]!])).toBe(true)
        expect(toFiles(joinPages(cloneDoc(doc)))).toEqual(toFiles(joined))
        expect(joinPages(joined)).toBe(joined)
      }),
      { numRuns: 200 },
    )
  })

  it('loses, doubles and reorders nothing: each text’s paragraphs in order, every thing on the long page in page order', () => {
    fc.assert(
      fc.property(notes, (doc) => {
        const joined = joinPages(doc)
        // Every block is kept but the parts of texts taken into the text before them; a break is new, with a page's id.
        for (const block of doc.block.list()) if (!joined.block.has(block.id)) expect(block.type).toBe('frame')
        for (const block of joined.block.list()) expect(doc.block.has(block.id) || (block.type === 'break' && doc.pages.includes(block.id))).toBe(true)
        // A text's paragraphs: the order it read in across its parts, as far as its parts were taken in.
        const reading = (frameId: string): string[] => {
          const out: string[] = []
          for (let part = doc.block.get(frameId); part?.type === 'frame'; part = part.next === undefined ? undefined : doc.block.get(part.next)) out.push(...part.kids)
          return out
        }
        for (const block of joined.block.list()) if (block.type === 'frame') expect(reading(block.id).slice(0, block.kids.length)).toEqual(block.kids)
        expect(joined.block.list().filter((block) => 'parent' in block)).toHaveLength(doc.block.list().filter((block) => 'parent' in block).length)
        // What lies on the long page: each page's things in their order, page after page, the parts taken in gone.
        const kept = doc.pages.flatMap((id) => doc.page[id]!.free.filter((one) => joined.block.has(one)))
        expect(joined.page[joined.pages[0]!]!.free.filter((id) => doc.block.has(id))).toEqual(kept)
      }),
      { numRuns: 200 },
    )
  })

  it('puts each thing where its page put it, less the folds above it, the room between a text’s parts kept above them', () => {
    fc.assert(
      fc.property(notes, (doc) => {
        const joined = joinPages(doc)
        const { offsets, tops, ends } = placing(doc)
        expect(foldsOf(doc).map((fold) => fold.top)).toEqual(tops)
        const sheetY = (pageId: string, y: number): number => offsets[doc.pages.indexOf(pageId)]! + y - tops[doc.pages.indexOf(pageId)]!
        for (const block of doc.block.list()) {
          if (!('page' in block) || !joined.block.has(block.id)) continue
          const now = joined.block.get(block.id) as FreeBlock
          expect(now.x).toBe(block.x)
          expect(now.y).toBe(sheetY(block.page, block.y))
        }
        for (const [i, clip] of (doc.clips ?? []).entries()) expect(joined.clips![i]).toEqual({ ...clip, page: joined.pages[0], y: sheetY(clip.page, clip.y) })
        const breaks = joined.block.list().filter((block) => block.type === 'break')
        // A break lies at the foot of the writing area of the page above the one it starts.
        for (const block of breaks) expect(block.y).toBe(ends[doc.pages.indexOf(block.id) - 1])
        for (const block of joined.block.list()) {
          if (block.type !== 'frame') continue
          // The parts taken into this text, each first paragraph as far below where the text had reached as it began.
          const head = doc.block.get(block.id) as Frame
          const parts = [head]
          let end = sheetY(head.page, head.y + head.h)
          for (let part = head.next === undefined ? undefined : doc.block.get(head.next); part?.type === 'frame' && !joined.block.has(part.id); part = part.next === undefined ? undefined : doc.block.get(part.next)) {
            parts.push(part)
            if (part.kids.length === 0) continue
            const first = joined.block.get(part.kids[0]!) as ChildBlock
            expect(first.parent).toBe(block.id)
            expect(first.above ?? 0).toBe(sheetY(part.page, part.y) - end)
            end = sheetY(part.page, part.y + part.h)
          }
          expect(block.h).toBe(end - sheetY(head.page, head.y))
          // A break never lies inside a text box whose parts each lay inside their page, above its bottom margin.
          const inside = parts.every((part) => part.y >= 0 && part.y + part.h <= (doc.page[part.page] as SizedPage).h - marginOf(doc.page[part.page] as SizedPage))
          if (inside) for (const each of breaks) expect(each.y <= block.y || each.y >= block.y + block.h).toBe(true)
        }
      }),
      { numRuns: 200 },
    )
  })

  it('leaves a long note that takes any change, each undone exactly', () => {
    fc.assert(
      fc.property(notes, transactions, (doc, plan) => {
        const start = joinPages(doc)
        const namer = new Namer('y')
        const undo: Op[][] = []
        let now = start
        for (const seeds of plan) {
          const { ops, after } = planTransaction(namer, now, seeds)
          if (ops.length === 0) continue
          const done = apply(now, ops)
          expect(content(done.doc)).toStrictEqual(content(after))
          validateDoc(done.doc)
          expect(isLong(done.doc.page[done.doc.pages[0]!])).toBe(true)
          undo.push(done.inverse)
          now = done.doc
        }
        for (const inverse of undo.reverse()) now = apply(now, inverse).doc
        expect(content(now)).toStrictEqual(content(start))
      }),
      { numRuns: 150 },
    )
  })

  it('turns one version of a long note into another made apart from it, and merges two into a long note', () => {
    fc.assert(
      fc.property(notes, transactions, transactions, (doc, first, second) => {
        const start = joinPages(doc)
        // Two namers that never give the same id, nor one the note was given before (its namer's), as two devices never do.
        const here = edited(new Namer('x'), start, first)
        const there = edited(new Namer('y'), start, second)
        const turned = become(here, there)
        validateDoc(turned.doc)
        expect(content(turned.doc)).toStrictEqual(content(there))
        // Merged as a device takes the other's version: its own revs counting on (see become).
        const merged = become(here, merge(here, there, { base: start, first: 'mine' }).doc).doc
        validateDoc(merged)
        expect(merged.pages).toEqual(start.pages)
        expect(isLong(merged.page[merged.pages[0]!])).toBe(true)
      }),
      { numRuns: 150 },
    )
  })
})
