// File format version 9 (23 December 2026): a thing on a note's long page fastened to a text's words (tie), so that a
// circle round a word stays round it wherever the word goes. Only a new, optional field: nothing in an older note is
// fastened, and a note with nothing fastened is written as version 6, 7 or 8 still, so an older app opens it.
import { describe, expect, it } from 'vitest'
import { apply, fromFiles, joinPages, parseDoc, SCHEMA_VERSION, sameContent, structureProblems, toFiles, validateDoc, writtenVersion, type Block, type Op } from '../src/index.js'
import { BOARD, MIXED, PHYSICS } from './fixtures/index.js'
import { asJson, expectError, step } from './helpers.js'

/** The sample note of three pages, joined into one long page. */
const long = joinPages(MIXED)
const sheet = long.pages[0]!
const ink = (id: string, more: Record<string, unknown> = {}): Block =>
  ({ id, r: 0, type: 'ink', page: sheet, x: 3000, y: 5000, w: 1000, h: 1000, strokes: [{ pts: [0, 0, 128, 1000, 1000, 128], color: 'ink', width: 'm' }], ...more }) as Block
const over = { text: 'p1', at: 'over', char: 0, dx: -100, dy: -50 } as const
const add = (block: Block): Op => ({ op: 'add', block })
const tied = apply(long, [add(ink('i1', { tie: over }))]).doc

describe('file format version 9', () => {
  it('is the version, and opens a version 8 note unchanged but for its version', () => {
    expect(SCHEMA_VERSION).toBe(10)
    expect(parseDoc({ ...asJson(long), v: 8 })).toEqual(long)
    expect(parseDoc({ ...asJson(PHYSICS), v: 8 })).toEqual(PHYSICS)
  })

  it('is written only for a note with something fastened: every other note is written as before', () => {
    expect(writtenVersion(tied)).toBe(9)
    expect(toFiles(tied)['doc.json']).toMatch(/"v": 9,/u)
    expect(writtenVersion(long)).toBe(8)
    expect(writtenVersion(MIXED)).toBe(6)
    expect(writtenVersion(BOARD)).toBe(6)
    expect(fromFiles(toFiles(tied)).block.get('i1')).toEqual(tied.block.get('i1'))
  })

  it('is refused on opening where it does not belong', () => {
    const json = asJson(tied)
    const problems = (block: Block): string[] => structureProblems({ ...json, block: { ...json.block, [block.id]: block } })
    expect(problems(ink('i1', { tie: over }))).toEqual([])
    expect(problems(ink('i1', { tie: { ...over, text: 'gone' } }))).toEqual(['block i1 is fastened to gone, which does not exist'])
    expect(problems(ink('i1', { tie: { ...over, text: 'fa' } }))).toEqual(['block i1 is fastened to fa, which is not in a text'])
    // A text box fastened to its own words, and two each fastened to the other's.
    const boxOf = (id: string, text: string): Block => ({ ...(json.block[id] as Block), tie: { text, at: 'below', dx: 0, dy: 0 } }) as Block
    expect(problems(boxOf('fa', 'p1'))[0]).toMatch(/block fa is fastened to p1, and so, in the end, to itself/u)
    const paged = asJson(MIXED)
    const onPage = { ...paged.page, w1: { ...paged.page.w1!, free: [...paged.page.w1!.free, 'i1'] } }
    expect(structureProblems({ ...paged, page: onPage, block: { ...paged.block, i1: ink('i1', { page: 'w1', tie: over }) } })).toEqual(['block i1 is fastened to p1, and it does not lie on a long page'])
    // Below a paragraph, no letter.
    expect(() => validateDoc({ ...json, block: { ...json.block, i1: ink('i1', { tie: { ...over, at: 'below' } }) } })).toThrow(/leave out char and word/u)
  })

  it('is refused by a change where it does not belong, with what to do instead', () => {
    expectError(() => apply(long, [add(ink('i1', { tie: { ...over, text: 'gone' } }))]), 'unknown_id', /by its id/u)
    expectError(() => apply(long, [add(ink('i1', { tie: { ...over, text: 'fa' } }))]), 'bad_ref', /not to the frame/u)
    expectError(() => apply(long, [{ op: 'update', id: 'fa', set: { tie: { text: 'p1', at: 'below', dx: 0, dy: 0 } } }]), 'bad_ref', /not fastened to it/u)
    expectError(() => apply(MIXED, [add(ink('i1', { page: 'w1', tie: over }))]), 'wrong_type', /leave tie out/u)
    expectError(() => apply(long, [{ op: 'update', id: 'p1', set: { tie: over } }]), 'bad_field', /stays in its text already/u)
    // A page break lies across the sheet; a board's node stays where it is put.
    expect(() => apply(long, [{ op: 'update', id: 'w2', set: { tie: over } }])).toThrow()
  })

  it('is put on, changed and taken off, each undone exactly', () => {
    let doc = step(long, [add(ink('i1'))]).doc
    for (const tie of [over, { ...over, char: 4, word: 'word' }, { text: 'p1', at: 'below', dx: 0, dy: 300 }, null]) {
      doc = step(doc, [{ op: 'update', id: 'i1', set: { tie } }]).doc
      const now = doc.block.get('i1') as Block & { tie?: unknown }
      if (tie) expect(now.tie).toEqual(tie)
      else expect(now).not.toHaveProperty('tie')
    }
    step(tied, [{ op: 'remove', id: 'i1' }])
  })

  it('moved, lies as much further from its words; put into a text, lets go', () => {
    const moved = step(tied, [{ op: 'move', id: 'i1', to: { page: sheet, x: 3500, y: 4800 } }]).doc
    expect(moved.block.get('i1')).toMatchObject({ x: 3500, y: 4800, tie: { ...over, dx: 400, dy: -250 } })
    const picture = { id: 'mx', r: 0, type: 'math', page: sheet, x: 3000, y: 5000, w: 3000, h: 1000, tex: 'x^2', tie: over } as unknown as Block
    const withMath = step(long, [add(picture)]).doc
    const inText = step(withMath, [{ op: 'move', id: 'mx', to: { parent: 'fa', at: 0 } }]).doc
    expect(inText.block.get('mx')).not.toHaveProperty('tie')
  })

  it('lies elsewhere on another device and is still the same note', () => {
    const block = tied.block.edit()
    block.set('i1', { ...tied.block.get('i1')!, x: 3140, y: 5210 } as Block)
    const there = { ...tied, block: block.freeze() }
    expect(sameContent(tied, there)).toBe(true)
    // Not fastened, where it lies is the note's.
    const free = long.block.edit()
    free.set('mc', long.block.get('mc')!)
    const loose = apply(long, [add(ink('i1'))]).doc
    const off = loose.block.edit()
    off.set('i1', { ...loose.block.get('i1')!, x: 3140 } as Block)
    expect(sameContent(loose, { ...loose, block: off.freeze() })).toBe(false)
  })

  it('goes when the sheet is made pages again, and Undo gives it back', () => {
    const plain = joinPages(PHYSICS)
    const text = plain.block.list().find((block) => 'parent' in block)!
    const page = plain.pages[0]!
    const fast = apply(plain, [add(ink('i1', { page, tie: { text: text.id, at: 'below', dx: 0, dy: 300 } }))]).doc
    const pages = step(fast, [{ op: 'update', id: page, set: { long: null } }]).doc
    expect(pages.block.get('i1')).not.toHaveProperty('tie')
    expect(pages.block.get('i1')).toMatchObject({ x: 3000, y: 5000 })
  })
})
