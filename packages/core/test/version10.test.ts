// File format version 10 (23 December 2026): a table's row heights and the room at its left; a picture's width and side
// in a text, and on a page a picture under the words or fixed in its place. Only new, optional fields: a note with none
// of them is written as the version it was, so an older app still opens it.
import { describe, expect, it } from 'vitest'
import { apply, estimatedLines, fastenOps, fromFiles, joinPages, merge, parseDoc, SCHEMA_VERSION, sameContent, tableEditOps, toFiles, validateDoc, writtenVersion, type Block, type Doc, type Frame, type Op } from '../src/index.js'
import { addRows, removeRow, rewriteTable } from '../src/note/table.js'
import { BOARD, MIXED, PHYSICS } from './fixtures/index.js'
import { asJson, expectError, step } from './helpers.js'

type Table = Extract<Block, { type: 'table' }>
const HASH = 'abcd1234'
const add = (block: Record<string, unknown>, at?: number): Op => ({ op: 'add', block: { r: 0, ...block } as never, ...(at === undefined ? {} : { at }) })
const set = (id: string, fields: Record<string, unknown>): Op => ({ op: 'update', id, set: fields })
/** The sample note with a table and a picture in its first text, and a picture on its page. */
const doc = apply(MIXED, [
  { op: 'asset', hash: HASH, meta: { mime: 'image/png', w: 400, h: 300, bytes: 10 } } as never,
  add({ id: 'tb', type: 'table', parent: 'fa', rows: [['a', 'b'], ['c', 'd'], ['e', 'f']] }),
  add({ id: 'im', type: 'image', parent: 'fa', asset: HASH }),
  add({ id: 'pg', type: 'image', page: 'w1', x: 1000, y: 1000, w: 4000, h: 3000, asset: HASH }),
]).doc
const table = (from: Doc): Table => from.block.get('tb') as Table
const block = (from: Doc, id: string): Record<string, unknown> => from.block.get(id) as unknown as Record<string, unknown>

describe('file format version 10', () => {
  it('is the version, and opens a version 9 note unchanged but for its version', () => {
    expect(SCHEMA_VERSION).toBe(11)
    for (const note of [PHYSICS, MIXED, BOARD]) expect(parseDoc({ ...asJson(note), v: 9 })).toEqual(note)
  })

  it('is written only for a note that holds one of the new fields', () => {
    expect(writtenVersion(doc)).toBe(6)
    for (const op of [set('tb', { heights: [1200, 0, 0] }), set('tb', { width: 800, left: 100 }), set('im', { width: 500 }), set('im', { wrap: 'left' }), set('pg', { behind: true }), set('pg', { fixed: true })]) {
      const after = step(doc, [op]).doc
      expect(writtenVersion(after)).toBe(10)
      expect(toFiles(after)['doc.json']).toMatch(/"v": 10,/u)
      expect(sameContent(fromFiles(toFiles(after)), after)).toBe(true)
    }
  })

  it('refuses what makes no sense, saying what to do', () => {
    expectError(() => apply(doc, [set('tb', { heights: [1200, 0] })]), 'bad_shape', /one height for each row/u)
    expectError(() => apply(doc, [set('tb', { heights: [0, 0, 0] })]), 'bad_shape', /leave it out/u)
    expectError(() => apply(doc, [set('tb', { left: 100 })]), 'bad_shape', /at most 1000/u)
    expectError(() => apply(doc, [set('pg', { wrap: 'left' })]), 'bad_field', /drawn behind the words/u)
    expectError(() => apply(doc, [set('im', { behind: true })]), 'bad_field', /which side it stands on/u)
    expectError(() => apply(doc, [set('im', { width: 20 })]), 'bad_shape', /width/u)
    expect(() => validateDoc({ ...asJson(doc), block: { ...asJson(doc).block, pg: { ...block(doc, 'pg'), wrap: 'left' } } })).toThrow()
  })

  it("keeps a table's row heights with its rows, however they change, each undone exactly", () => {
    const tall = step(doc, [set('tb', { heights: [1000, 2000, 3000] })]).doc
    const after = (op: Op): number[] | undefined => table(step(tall, [op]).doc).heights
    // Only the rows said: a row put in or taken out.
    expect(after(set('tb', { rows: [['a', 'b'], ['new', ''], ['c', 'd'], ['e', 'f']] }))).toEqual([1000, 0, 2000, 3000])
    expect(after(set('tb', { rows: [['e', 'f']] }))).toEqual([3000])
    expect(after(set('tb', { rows: [['x', 'y']] }))).toBeUndefined()
    // By the commands: a new row is as tall as the one it goes after.
    expect(after(set('tb', addRows(table(tall), [['g', 'h']], 1)))).toEqual([1000, 2000, 2000, 3000])
    expect(after(set('tb', addRows(table(tall), [['g', 'h']])))).toEqual([1000, 2000, 3000, 3000])
    expect(after(set('tb', removeRow(table(tall), 0)))).toEqual([2000, 3000])
    expect(after(set('tb', rewriteTable(table(tall), { rows: [['e', 'f'], ['a', 'b']] })!))).toEqual([3000, 0])
    // Words alone changed: nothing is said of the heights.
    expect(rewriteTable(table(tall), { rows: [['a', 'b'], ['c', 'D'], ['e', 'f']] })).toEqual({ rows: [['a', 'b'], ['c', 'D'], ['e', 'f']] })
  })

  it('moves the heights with the rows as the AI box sorts them', () => {
    const sorted = apply(doc, [set('tb', { rows: [['Name', 'Age'], ['Zed', '9'], ['Ann', '3']], head: true, heights: [500, 900, 700] })]).doc
    const ops = tableEditOps('sort by Name', { doc: sorted, aliases: { selected: [{ alias: 't1', id: 'tb' }] } as never })!.ops
    const after = table(step(sorted, ops).doc)
    expect(after.rows.map((row) => row[0])).toEqual(['Name', 'Ann', 'Zed'])
    expect(after.heights).toEqual([500, 700, 900])
  })

  it('leaves behind what belongs to a text or to a page as a picture goes from one to the other, and Undo gives it back', () => {
    const beside = step(doc, [set('im', { width: 400, wrap: 'right' }), set('pg', { behind: true, fixed: true })]).doc
    const out = step(beside, [{ op: 'move', id: 'im', to: { page: 'w1', x: 0, y: 0, w: 4000, h: 3000 } }]).doc
    expect(block(out, 'im')).not.toHaveProperty('wrap')
    expect(block(out, 'im')).not.toHaveProperty('width')
    const into = step(beside, [{ op: 'move', id: 'pg', to: { parent: 'fa', at: 0 } }]).doc
    expect(block(into, 'pg')).not.toHaveProperty('behind')
    expect(block(into, 'pg')).not.toHaveProperty('fixed')
    // Moved about on its page, or in the text, it keeps them.
    expect(block(step(beside, [{ op: 'move', id: 'pg', to: { page: 'w1', x: 5, y: 5 } }]).doc, 'pg')).toMatchObject({ behind: true, fixed: true })
    expect(block(step(beside, [{ op: 'move', id: 'im', to: { parent: 'fa', at: 0 } }]).doc, 'im')).toMatchObject({ width: 400, wrap: 'right' })
  })

  it('fastens a picture fixed in its place to nothing', () => {
    const long = joinPages(doc)
    const tied = apply(long, [set('pg', { tie: { text: 'p1', at: 'below', dx: 0, dy: 0 } })]).doc
    const fixed = step(tied, [set('pg', { fixed: true })]).doc
    expect(block(fixed, 'pg')).not.toHaveProperty('tie')
    expect(fastenOps(fixed, {} as never, ['pg'])).toEqual([])
    expect(() => apply(fixed, [set('pg', { tie: { text: 'p1', at: 'below', dx: 0, dy: 0 } })])).toThrow(/fastened to no words/u)
  })

  it('merges them: rows put in on one side, heights set on the other; a picture taken out on one side and given a side on the other', () => {
    const base = apply(doc, [set('tb', { heights: [1000, 2000, 3000] })]).doc
    const both = (mine: Op[], theirs: Op[], first: 'mine' | 'theirs' = 'mine'): Doc => {
      const merged = merge(apply(base, mine).doc, apply(base, theirs).doc, { base, first }).doc
      validateDoc(asJson(merged))
      return merged
    }
    for (const first of ['mine', 'theirs'] as const) {
      expect(table(both([set('tb', { rows: [...table(base).rows, ['g', 'h']] })], [set('tb', { heights: [1000, 2000, 5000] })], first)).heights).toHaveLength(4)
      const out = both([{ op: 'move', id: 'im', to: { page: 'w1', x: 0, y: 0, w: 4000, h: 3000 } }], [set('im', { wrap: 'left', width: 300 })], first)
      expect(block(out, 'im')).toMatchObject({ page: 'w1' })
      expect(block(out, 'im')).not.toHaveProperty('wrap')
      const into = both([{ op: 'move', id: 'pg', to: { parent: 'fa', at: 0 } }], [set('pg', { behind: true })], first)
      expect(block(into, 'pg')).not.toHaveProperty('behind')
      expect(table(both([set('tb', { width: 500, left: 400 })], [set('tb', { width: 900 })], first)).width).toBeDefined()
    }
  })

  it("counts a row's height in the estimate of a text's lines", () => {
    const long = joinPages(doc)
    const rows = (from: Doc): number[] =>
      estimatedLines(from)(from.block.get((from.block.get('tb') as Table).parent) as Frame)
        .filter((line) => line.block === 'tb')
        .map((line) => line.bottom - line.top)
    const before = rows(long)
    const after = rows(apply(long, [set('tb', { heights: [0, 4000, 1] })]).doc)
    expect(after).toEqual([before[0], 4000, before[2]])
  })
})
