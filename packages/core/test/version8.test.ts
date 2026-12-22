// File format version 8 (6 December 2026): a note's pages joined into one long page. The long page is the note's only
// page (long: true), of the paper its first page was, and may be endless across too (wide: true). A page break (a block
// of type break, lying across the page at a height) starts a new page where it lies, carrying other paper when the
// pages from there are of another size or style; and a block in a text keeps the room above it (above) that lay
// between two parts of the text. A note with none of these is written as version 6 or 7 still, so an older app opens
// it. Nothing in an older note changes: its pages are joined only when asked.
import { describe, expect, it } from 'vitest'
import { apply, become, estimatedLines, fromFiles, joinPages, merge, outline, parseDoc, readBlocks, sameContent, SCHEMA_VERSION, settle, splitLong, structureProblems, toFiles, validateDoc, writtenVersion, type Block, type Op } from '../src/index.js'
import { BOARD, MIXED, PHYSICS } from './fixtures/index.js'
import { asJson, expectError } from './helpers.js'

/** The sample note of three pages, joined: one long page, w1, with breaks w2 and w3 where pages 2 and 3 began. */
const long = joinPages(MIXED)
const sheet = long.pages[0]!
/** A page break as add takes it, across the long page at `y` (w1, which is the sample note's first page before it is joined too). */
const pageBreak = (id: string, y: number, more: Record<string, unknown> = {}): Block => ({ id, r: 0, type: 'break', page: sheet, x: 0, y, w: 21000, h: 0, ...more }) as Block

describe('file format version 8', () => {
  it('is the version, and opens a version 7 note unchanged but for its version, its pages kept', () => {
    expect(SCHEMA_VERSION).toBe(11)
    expect(parseDoc({ ...asJson(PHYSICS), v: 7 })).toEqual(PHYSICS)
    expect(parseDoc({ ...asJson(BOARD), v: 7 })).toEqual(BOARD)
    expect(parseDoc({ ...asJson(MIXED), v: 7 }).pages).toEqual(['w1', 'w2', 'w3'])
  })

  it('is written only for a note that is one long page: every other note is written as version 6 or 7, as before', () => {
    expect(writtenVersion(long)).toBe(8)
    expect(toFiles(long)['doc.json']).toMatch(/"v": 8,/u)
    expect(toFiles(MIXED)['doc.json']).toMatch(/"v": 6,/u)
    expect(toFiles(BOARD)['doc.json']).toMatch(/"v": 6,/u)
    // Saved and opened, the long page keeps its paper, and whether it is endless across.
    const wide = apply(long, [{ op: 'update', id: sheet, set: { wide: true } }]).doc
    expect(fromFiles(toFiles(wide)).page[sheet]).toEqual({ ...long.page[sheet], wide: true })
  })

  it('is refused on opening where it does not belong', () => {
    const joined = asJson(long)
    const paged = asJson(MIXED)
    const other = { id: 'p9', w: 21000, h: 29700, bg: 'blank' as const, free: [] }
    expect(structureProblems({ ...joined, pages: [sheet, 'p9'], page: { ...joined.page, p9: other } })).toContain('page w1 is a long page, and the note has other pages')
    expect(structureProblems({ ...joined, block: { ...joined.block, fa: { ...joined.block.fa!, next: 'fc' } as Block } })).toContain('frame fa continues in fc, and the note is one long page')
    const onPage = { ...paged.page, w1: { ...paged.page.w1!, free: [...paged.page.w1!.free, 'k1'] } }
    expect(structureProblems({ ...paged, page: onPage, block: { ...paged.block, k1: pageBreak('k1', 9000) } })).toContain('break k1 is on page w1, which is not a long page')
    expect(structureProblems({ ...paged, block: { ...paged.block, p1: { ...paged.block.p1!, above: 500 } as Block } })).toContain('block p1 keeps room above it, and its frame is not on a long page')
    // A break lies across the page at a height; only a long page is endless across.
    expect(() => validateDoc({ ...joined, block: { ...joined.block, w2: { ...joined.block.w2!, x: 100 } } })).toThrow(/x is 0, and h is 0/u)
    expect(() => validateDoc({ ...paged, page: { ...paged.page, w1: { ...paged.page.w1!, wide: true } } })).toThrow(/Only a long page/u)
  })

  it('is refused by a change where it does not belong, with what to do instead', () => {
    const page = { id: 'p9', w: 21000, h: 29700, bg: 'blank' as const, free: [] }
    // A long note takes no second page, and no page is added long.
    expectError(() => apply(long, [{ op: 'page', add: page }]), 'bad_doc', /takes no second page/u)
    expectError(() => apply(MIXED, [{ op: 'page', add: { ...page, long: true } }]), 'bad_doc', /only page/u)
    // A text on a long page grows as it fills: it never continues in another frame.
    expectError(() => apply(long, [{ op: 'update', id: 'fa', set: { next: 'fc' } }]), 'bad_field', /never continues/u)
    // A page break sits on a long page only; room above a block is kept only in a frame on one.
    expectError(() => apply(MIXED, [{ op: 'add', block: pageBreak('k1', 9000) }]), 'wrong_type', /Add a page instead/u)
    expectError(() => apply(MIXED, [{ op: 'update', id: 'p1', set: { above: 500 } }]), 'wrong_type', /room above a block/u)
    expectError(() => apply(long, [{ op: 'update', id: 'fb', set: { above: 500 } }]), 'bad_field', /kept only for a block in a frame/u)
    // Only the long page is endless across. A page becomes long as a note's only page, and a page again with no page
    // break and no room above a block left on it.
    expectError(() => apply(MIXED, [{ op: 'update', id: 'w1', set: { wide: true } }]), 'bad_field', /endless across/u)
    expectError(() => apply(MIXED, [{ op: 'update', id: 'w1', set: { long: true } }]), 'bad_doc', /only page/u)
    expectError(() => apply(long, [{ op: 'update', id: sheet, set: { long: null } }]), 'wrong_type', /is a page now/u)
    expectError(() => apply(BOARD, [{ op: 'update', id: BOARD.pages[0]!, set: { long: true } }]), 'bad_field', /never a note's long page/u)
    // A break lies across the page at a height: at x 0, with no height, however it is put there.
    expect(() => apply(long, [{ op: 'add', block: pageBreak('k1', 9000, { x: 500 }) }])).toThrow(/x is 0, and h is 0/u)
    expect(() => apply(long, [{ op: 'add', block: pageBreak('k1', 9000, { h: 100 }) }])).toThrow(/x is 0, and h is 0/u)
    expect(() => apply(long, [{ op: 'move', id: 'w2', to: { page: sheet, x: 500, y: 9000 } }])).toThrow(/x is 0, and h is 0/u)
  })

  it('sets its paper, and makes, moves and takes away a page break and the room above a block, each undone exactly', () => {
    let doc = long
    const changes: Op[][] = [
      [{ op: 'update', id: sheet, set: { wide: true } }],
      [{ op: 'update', id: sheet, set: { wide: null } }],
      [{ op: 'update', id: sheet, set: { w: 29700, h: 21000, bg: 'grid' } }],
      [{ op: 'add', block: pageBreak('k1', 90000) }],
      [{ op: 'move', id: 'k1', to: { page: sheet, x: 0, y: 95000 } }],
      [{ op: 'update', id: 'k1', set: { paper: { w: 14800, h: 21000 }, bg: 'ruled' } }],
      [{ op: 'update', id: 'k1', set: { paper: null, bg: null } }],
      [{ op: 'remove', id: 'k1' }],
      [{ op: 'update', id: 'mc', set: { above: 1200 } }],
      [{ op: 'move', id: 'mc', to: { page: sheet, x: 2000, y: 99000, w: 6000, h: 2000 } }],
      [{ op: 'move', id: 'mc', to: { parent: 'fa', at: 0 } }],
      [{ op: 'update', id: 'mc', set: { above: 800 } }],
      [{ op: 'update', id: 'mc', set: { above: null } }],
    ]
    for (const ops of changes) {
      const done = apply(doc, ops)
      validateDoc(done.doc)
      expect(sameContent(apply(done.doc, done.inverse).doc, doc)).toBe(true)
      doc = done.doc
    }
    expect(doc.block.has('k1')).toBe(false)
    expect(doc.block.get('mc')).not.toHaveProperty('above')
  })

  it('becomes pages again, and pages become one long page, each in one change that is undone exactly', () => {
    // The long page cut as it prints: a page where each break was, the break's id the page's.
    const made = become(long, splitLong(long, estimatedLines(long)))
    validateDoc(made.doc)
    expect(made.doc.pages.slice(0, 1)).toEqual([sheet])
    expect(made.doc.pages).toEqual(expect.arrayContaining(['w2', 'w3']))
    expect(made.doc.page[sheet]).not.toHaveProperty('long')
    expect(sameContent(apply(made.doc, made.inverse).doc, long)).toBe(true)
    // The sample's three pages joined in one change: each page after the first a break, of the page's id.
    const joined = become(MIXED, long)
    expect(sameContent(joined.doc, long)).toBe(true)
    expect(sameContent(apply(joined.doc, joined.inverse).doc, MIXED)).toBe(true)
    // Endless across goes with being long; Undo gives both back.
    const wide = apply(long, [{ op: 'update', id: sheet, set: { wide: true } }]).doc
    const again = become(wide, splitLong(wide, estimatedLines(wide)))
    expect(again.doc.page[sheet]).not.toHaveProperty('wide')
    expect(apply(again.doc, again.inverse).doc.page[sheet]).toMatchObject({ long: true, wide: true })
  })

  it('keeps the room above a block moved to another text, and leaves it behind when the block is put on the page', () => {
    const roomy = apply(long, [{ op: 'update', id: 'mc', set: { above: 1200 } }]).doc
    expect(apply(roomy, [{ op: 'move', id: 'mc', to: { parent: 'fb', at: 0 } }]).doc.block.get('mc')).toMatchObject({ parent: 'fb', above: 1200 })
    const put = apply(roomy, [{ op: 'move', id: 'mc', to: { page: sheet, x: 2000, y: 99000, w: 6000, h: 2000 } }])
    expect(put.doc.block.get('mc')).not.toHaveProperty('above')
    expect(apply(put.doc, put.inverse).doc.block.get('mc')).toMatchObject({ parent: 'fa', above: 1200 })
  })

  it('lies where it is put: nothing on a long page is moved to keep clear of a page’s foot', () => {
    expect(settle(long, long.block.ids())).toEqual([])
  })

  it('is in the outline and reads in full, other paper said', () => {
    const withPaper = apply(long, [{ op: 'add', block: pageBreak('k1', 90000, { paper: { w: 14800, h: 21000 }, bg: 'ruled' }) }]).doc
    expect(outline(withPaper)).toMatch(/^w2 page break blank$/mu)
    expect(outline(withPaper)).toMatch(/^w3 page break grid$/mu)
    expect(outline(withPaper)).toMatch(/^k1 page break 148 × 210 mm ruled$/mu)
    expect(readBlocks(withPaper, ['w2'])).toMatch(/^w2 page break, a new page from here, blank/u)
    expect(readBlocks(withPaper, ['k1'])).toMatch(/^k1 page break, a new page from here on 148 × 210 mm paper, ruled/u)
  })

  it('two devices: one moves a page break while the other gives it other paper, and both are kept', () => {
    const withBreak = apply(long, [{ op: 'add', block: pageBreak('k1', 90000) }]).doc
    const moved = apply(withBreak, [{ op: 'move', id: 'k1', to: { page: sheet, x: 0, y: 95000 } }]).doc
    const ruled = apply(withBreak, [{ op: 'update', id: 'k1', set: { bg: 'ruled' } }]).doc
    const both = merge(moved, ruled, { base: withBreak, first: 'mine' }).doc
    expect(both.block.get('k1')).toMatchObject({ y: 95000, bg: 'ruled' })
    validateDoc(become(moved, both).doc)
  })

  it('two devices: one keeps room above a paragraph while the other rewrites it, and both are kept', () => {
    const roomy = apply(long, [{ op: 'update', id: 'p1', set: { above: 600 } }]).doc
    const rewritten = apply(long, [{ op: 'update', id: 'p1', set: { md: 'New words.' } }]).doc
    const both = merge(roomy, rewritten, { base: long, first: 'mine' }).doc
    expect(both.block.get('p1')).toMatchObject({ above: 600, md: 'New words.' })
    validateDoc(become(roomy, both).doc)
  })

  it('two devices: one keeps room above a block while the other puts it on the page, where it lies with none', () => {
    const roomy = apply(long, [{ op: 'update', id: 'mc', set: { above: 900 } }]).doc
    const put = apply(long, [{ op: 'move', id: 'mc', to: { page: sheet, x: 2000, y: 99000, w: 6000, h: 2000 } }]).doc
    for (const [mine, theirs] of [[roomy, put], [put, roomy]]) {
      const both = merge(mine!, theirs!, { base: long, first: 'mine' }).doc
      expect(both.block.get('mc')).toMatchObject({ page: sheet, y: 99000 })
      expect(both.block.get('mc')).not.toHaveProperty('above')
      validateDoc(become(mine!, both).doc)
    }
  })
})
