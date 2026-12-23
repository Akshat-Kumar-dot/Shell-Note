// Find and replace in a note: where some words stand, and what replacing them changes.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, canReplace, createDoc, findIn, findWords, parseInline, plainText, replaceOps, type Block, type Doc, type FoundWords } from '../src/index.js'
import { step as stepOf } from './helpers.js'

const text = (id: string, md: string, more: object = {}): Block => ({ id, r: 0, type: 'text', parent: 'f1', role: 'p', indent: 0, md, ...more }) as Block

/** A note of one text holding these blocks. */
function noteOf(...blocks: Block[]): Doc {
  const doc = createDoc({ title: 'Find' })
  return apply(doc, [
    { op: 'add', block: { id: 'f1', r: 0, type: 'frame', page: doc.pages[0]!, x: 2000, y: 2000, w: 17000, h: 0, kids: [] } as Block },
    ...blocks.map((block) => ({ op: 'add' as const, block })),
  ]).doc
}
const words = (doc: Doc, found: FoundWords[]): string[] =>
  found.map(({ block, part, start, end }) => {
    const one = doc.block.get(block)!
    const md = part.in === 'cell' && one.type === 'table' ? one.rows[part.row]![part.col]! : part.in === 'caption' && 'caption' in one ? one.caption! : 'md' in one ? one.md : ''
    return `${block}:${plainText(parseInline(md)).slice(start, end)}`
  })
const mdOf = (doc: Doc, id: string): string => (doc.block.get(id) as { md: string }).md

describe('findWords', () => {
  it('finds any case, one after another', () => {
    expect(findWords('Wave, wave and WAVES', 'wave')).toEqual([[0, 4], [6, 10], [15, 19]])
    expect(findWords('aaaa', 'aa')).toEqual([[0, 2], [2, 4]])
    expect(findWords('anything', '')).toEqual([])
  })
  it('keeps to the case or to whole words when asked', () => {
    expect(findWords('Wave wave', 'wave', { matchCase: true })).toEqual([[5, 9]])
    expect(findWords('form formula reform form', 'form', { whole: true })).toEqual([[0, 4], [20, 24]])
    expect(findWords('größer groß', 'groß', { whole: true })).toEqual([[7, 11]])
    // What is no letter has no word to be whole in.
    expect(findWords('a++ b', '++', { whole: true })).toEqual([[1, 3]])
  })
  it('takes curly quotes and spaces that never break as the plain ones', () => {
    expect(findWords('don’t “go”', "don't")).toEqual([[0, 5]])
    expect(findWords('10\u00a0mm', '10 mm')).toEqual([[0, 5]])
    expect(findWords("don't", 'don’t')).toEqual([[0, 5]])
  })
  it('keeps places right beside letters that change length as they are made small', () => {
    expect(findWords('İstanbul wave', 'wave')).toEqual([[9, 13]])
  })
})

describe('findIn', () => {
  const doc = noteOf(
    text('t1', 'A **wa**ve and a wave of $wave$'),
    { id: 'tb', r: 0, type: 'table', parent: 'f1', rows: [['Wave', 'b'], ['c', 'two waves']], head: true, caption: 'Waves' } as Block,
    text('t2', '`wave()`'),
    { id: 'm1', r: 0, type: 'math', parent: 'f1', tex: 'wave' } as Block,
  )
  it('looks in the words shown, across marks, in tables and captions, in reading order, and never in formulas', () => {
    expect(words(doc, findIn(doc, 'wave'))).toEqual(['t1:wave', 't1:wave', 'tb:Wave', 'tb:wave', 'tb:Wave', 't2:wave'])
  })
  it('finds nothing across a formula', () => {
    expect(findIn(noteOf(text('t1', 'a $x$ b')), 'x')).toEqual([])
  })
})

describe('replaceOps', () => {
  const replaced = (doc: Doc, from: string, to: string): Doc => apply(doc, replaceOps(doc, findIn(doc, from), to)).doc
  it('keeps the look of the words it takes the place of', () => {
    const doc = noteOf(text('t1', 'An **old** plan, old and *Old*'), text('t2', 'nothing'))
    expect(mdOf(replaced(doc, 'old', 'new'), 't1')).toBe('An **new** plan, new and *new*')
  })
  it('puts in plain words, whatever signs they hold, and takes words away', () => {
    const doc = noteOf(text('t1', 'a b a'))
    expect(plainText(parseInline(mdOf(replaced(doc, 'a', '**x** $y$ [z]'), 't1')))).toBe('**x** $y$ [z] b **x** $y$ [z]')
    expect(mdOf(replaced(doc, 'a', ''), 't1').trim()).toBe('b')
  })
  it('changes cells and captions, and only one place when one is given', () => {
    const doc = noteOf({ id: 'tb', r: 0, type: 'table', parent: 'f1', rows: [['one', 'one two']], caption: 'one' } as Block)
    const all = replaced(doc, 'one', '1').block.get('tb') as { rows: string[][]; caption: string }
    expect(all).toMatchObject({ rows: [['1', '1 two']], caption: '1' })
    const second = apply(doc, replaceOps(doc, [findIn(doc, 'one')[1]!], '1')).doc.block.get('tb')
    expect(second).toMatchObject({ rows: [['one', '1 two']], caption: 'one' })
  })
  it('takes a caption away with its last words', () => {
    const doc = noteOf({ id: 'tb', r: 0, type: 'table', parent: 'f1', rows: [['a']], caption: 'gone' } as Block)
    expect(replaced(doc, 'gone', '').block.get('tb')).not.toHaveProperty('caption')
  })
  it("changes a step's words and the words on its links; a link left with no words is a plain one", () => {
    const doc = createDoc({ title: 'Board', board: true })
    const step = (id: string, md: string, x: number, to?: object[]): Block => ({ id, r: 0, type: 'node', page: doc.pages[0]!, x, y: 0, w: 4000, h: 2000, shape: 'box', md, ...(to ? { to } : {}) }) as Block
    const board = apply(doc, [
      { op: 'add', block: step('n2', 'Stop yes', 9000) },
      { op: 'add', block: step('n1', 'Say **yes**?', 0, [{ node: 'n2', label: 'yes' }]) },
    ]).doc
    expect(findIn(board, 'yes').map(({ block, part }) => `${block} ${part.in}`)).toEqual(['n1 md', 'n1 link', 'n2 md'])
    const after = replaced(board, 'yes', 'no')
    expect(after.block.get('n1')).toMatchObject({ md: 'Say **no**?', to: [{ node: 'n2', label: 'no' }] })
    expect((replaced(board, 'yes', '').block.get('n1') as { to: object[] }).to).toEqual([{ node: 'n2' }])
  })
  it('looks in the names of areas, groups and files, and the words on arrows between cards, and changes them', () => {
    const empty = createDoc({ canvas: true })
    const page = empty.pages[0]!
    const at = (x: number): object => ({ r: 0, page, x, y: 0, w: 5000, h: 3000 })
    const doc = apply(empty, [
      { op: 'asset', hash: 'aa11', meta: { mime: 'text/csv', bytes: 3 } },
      { op: 'add', block: { id: 'g', type: 'area', name: 'Rent and bills', ...at(0) } as Block },
      { op: 'add', block: { id: 'file', type: 'embed', asset: 'aa11', name: 'rent.csv', ...at(6000) } as Block },
      { op: 'add', block: { id: 'note', type: 'embed', note: 'n1', name: 'Rent of March', to: [{ node: 'file', label: 'the rent' }], ...at(12000) } as Block },
    ]).doc
    const found = findIn(doc, 'rent')
    expect(found.map(({ block, part }) => `${block}:${part.in}`).sort()).toEqual(['file:name', 'g:name', 'note:link', 'note:name'])
    // Another note's name is that note's own.
    expect(found.filter((one) => !canReplace(doc, one)).map(({ block, part }) => `${block}:${part.in}`)).toEqual(['note:name'])
    const after = apply(doc, replaceOps(doc, found, 'Pay')).doc
    expect(after.block.get('g')).toMatchObject({ name: 'Pay and bills' })
    expect(after.block.get('file')).toMatchObject({ name: 'Pay.csv' })
    expect(after.block.get('note')).toMatchObject({ name: 'Rent of March', to: [{ node: 'file', label: 'the Pay' }] })
  })

  it('for any words: none is left, the note stays whole, and undo gives it back exactly', () => {
    const letters = fc.string({ unit: fc.constantFrom('a', 'b', ' ', '*', '_', '$', '[', '`', 'é'), maxLength: 14 })
    fc.assert(
      fc.property(fc.array(letters, { minLength: 1, maxLength: 4 }), fc.constantFrom('a', 'ab', 'b '), fc.constantFrom('c', '', '**c**', 'c d'), (mds, from, to) => {
        const doc = noteOf(...mds.map((md, i) => text(`t${i}`, md)))
        const found = findIn(doc, from)
        if (found.length === 0) return
        // Undone exactly, and still a note core takes as whole.
        const change = stepOf(doc, replaceOps(doc, found, to))
        for (const id of new Set(found.map(({ block }) => block))) {
          const before = plainText(parseInline(mdOf(doc, id)))
          const here = found.filter(({ block }) => block === id)
          const expected = [...here].reverse().reduce((now, { start, end }) => now.slice(0, start) + to + now.slice(end), before)
          expect(plainText(parseInline(mdOf(change.doc, id)))).toBe(expected)
        }
      }),
      { numRuns: 150 },
    )
  })
})
