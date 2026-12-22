// The list "/" opens on an empty line: what is typed after it narrows it, and what an entry makes of its line, all in one
// step that one Undo takes back.
import { apply, createDoc, type Block, type Doc, type Frame, type Id, type Op } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { slashOps } from '../src/frame/slash.js'
import { SLASH_ENTRIES, sizeTyped, slashEntries } from '../src/frame/slashList.js'

const kinds = (query: string): string[] => slashEntries(query).map((entry) => entry.kind)

describe('the list "/" opens', () => {
  it('holds everything at first, and what begins with the words typed after', () => {
    expect(slashEntries('')).toEqual(SLASH_ENTRIES)
    expect(kinds('h')).toEqual(['h1', 'h2', 'h3'])
    expect(kinds('heading 2')).toEqual(['h2'])
    expect(kinds('H3')).toEqual(['h3'])
    expect(kinds('li')).toEqual(['li', 'oli', 'todo'])
    expect(kinds('ta')).toEqual(['todo', 'table'])
    expect(kinds('tab')).toEqual(['table'])
    expect(kinds('image')).toEqual(['picture'])
    expect(kinds('eq')).toEqual(['formula'])
    expect(kinds('flow')).toEqual(['diagram'])
    expect(kinds('to do')).toEqual(['todo'])
  })

  it('goes away at a word it does not know, a space at once, or a path', () => {
    for (const query of ['usr', 'usr/bin', ' h', ' ', 'home', 'table of contents', '/', '2', '4x2', '1/2']) expect([query, kinds(query)]).toEqual([query, []])
  })

  it('takes a size for a table, columns first, within what one table is made with', () => {
    expect(kinds('table 4x2')).toEqual(['table'])
    // Each letter of it on its way.
    for (const query of ['table ', 'table 4', 'table 4x', 'table 4x1', 'table 4x12', 'table 4 x 2']) expect([query, kinds(query)]).toEqual([query, ['table']])
    expect(kinds('table 4x123')).toEqual([])
    expect(kinds('heading 4x2')).toEqual([])
    expect(sizeTyped('table')).toEqual({ columns: 3, rows: 3 })
    expect(sizeTyped('table 4x2')).toEqual({ columns: 4, rows: 2 })
    expect(sizeTyped('tab 12 × 30')).toEqual({ columns: 12, rows: 30 })
    expect(sizeTyped('table 0x99')).toEqual({ columns: 1, rows: 50 })
  })

  it('names each entry once', () => {
    expect(new Set(SLASH_ENTRIES.map((entry) => entry.kind)).size).toBe(SLASH_ENTRIES.length)
  })
})

/** A note of three lines, the middle one holding what was typed. */
function noteWith(md: string, more: Record<string, unknown> = {}): { doc: Doc; frame: Id } {
  const start = createDoc()
  const ops: Op[] = [
    { op: 'add', block: { id: 'fr', r: 0, type: 'frame', page: start.pages[0]!, x: 2000, y: 2000, w: 12000, h: 0, kids: [] } as unknown as Block },
    ...[['aa', 'Before', {}], ['bb', md, more], ['cc', 'After', {}]].map(([id, words, rest]) => ({ op: 'add', block: { id, r: 0, type: 'text', role: 'p', indent: 0, parent: 'fr', md: words, ...(rest as object) } }) as unknown as Op),
  ]
  return { doc: apply(start, ops).doc, frame: 'fr' }
}
const kidsOf = (doc: Doc): Block[] => (doc.block.get('fr') as Frame).kids.map((id) => doc.block.get(id)!)

describe('an entry chosen', () => {
  it('makes the line a heading, a list or a quote, its typed letters gone', () => {
    for (const kind of ['h1', 'h2', 'h3', 'li', 'oli', 'todo', 'quote'] as const) {
      const { doc } = noteWith(`/${kind}`)
      const { ops, made } = slashOps(doc, 'bb', kind)
      const after = apply(doc, ops)
      expect(made).toBeUndefined()
      expect(after.doc.block.get('bb')).toMatchObject({ type: 'text', role: kind, md: '' })
      expect(kidsOf(after.doc).map((block) => block.id)).toEqual(['aa', 'bb', 'cc'])
      expect(apply(after.doc, after.inverse).doc.block.get('bb')).toMatchObject({ role: 'p', md: `/${kind}` })
    }
  })

  it('a line that is that already keeps it', () => {
    const { doc } = noteWith('/head', { role: 'h1' })
    expect(apply(doc, slashOps(doc, 'bb', 'h1').ops).doc.block.get('bb')).toMatchObject({ role: 'h1', md: '' })
  })

  it('puts a table, a flowchart or a formula before the line, left empty to go on in', () => {
    const { doc } = noteWith('/x')
    for (const [kind, typed, expected] of [
      ['table', { query: 'table 4x2' }, { type: 'table', rows: Array.from({ length: 2 }, () => ['', '', '', '']) }],
      ['diagram', {}, { type: 'diagram' }],
      ['formula', { tex: 'E = m c^2' }, { type: 'math', tex: 'E = m c^2' }],
    ] as const) {
      const { ops, made } = slashOps(doc, 'bb', kind, typed)
      const after = apply(doc, ops)
      const kids = kidsOf(after.doc)
      expect(kids.map((block) => block.id)).toEqual(['aa', made, 'bb', 'cc'])
      expect(kids[1]).toMatchObject(expected)
      expect(kids[2]).toMatchObject({ md: '' })
      const back = apply(after.doc, after.inverse).doc
      expect(kidsOf(back)).toMatchObject(kidsOf(doc).map(({ id }) => ({ id })))
      expect(back.block.get('bb')).toMatchObject({ md: '/x' })
    }
  })

  it('only makes way for a picture, does nothing for a formula not written, or a line gone', () => {
    const { doc } = noteWith('/pic')
    expect(slashOps(doc, 'bb', 'picture')).toEqual({ ops: [{ op: 'splice', id: 'bb', field: 'md', at: 0, del: 4, ins: '' }] })
    expect(slashOps(doc, 'bb', 'formula')).toEqual({ ops: [] })
    expect(slashOps(doc, 'gone', 'h1')).toEqual({ ops: [] })
    expect(slashOps(doc, 'fr', 'h1')).toEqual({ ops: [] })
  })
})
