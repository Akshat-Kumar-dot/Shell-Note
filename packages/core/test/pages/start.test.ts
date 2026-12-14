// How a new note of each kind starts, and started long, as the endless sheet's switch starts it: a text note and a
// sketch are one endless sheet in place of their pages, a sketch's endless across; a mixed note and a board start as
// they always did.
import { describe, expect, it } from 'vitest'
import { createDoc, fromFiles, isEndless, isLong, startAs, toFiles, validateDoc, type Doc } from '../../src/index.js'

const fresh = (): Doc => createDoc({ title: 'Untitled 3' })
const first = (doc: Doc) => doc.page[doc.pages[0]!]!

describe('a note started long', () => {
  it('is one endless sheet when it is a text note, as wide as its A4 paper, its empty text box kept', () => {
    const doc = fresh()
    const out = startAs(doc, 'text', true)
    expect(validateDoc(out)).toBe(out)
    expect(out).toMatchObject({ id: doc.id, title: 'Untitled 3', kind: 'text', view: 'seamless' })
    expect(out.pages).toHaveLength(1)
    expect(first(out)).toMatchObject({ long: true, w: 21000, h: 29700, bg: first(doc).bg })
    expect(first(out)).not.toHaveProperty('wide')
    expect(first(out).free).toEqual(first(doc).free)
    expect(out.block.get(first(doc).free[0]!)).toMatchObject({ type: 'frame', page: out.pages[0] })
  })

  it('is one endless sheet of dots, endless across, when it is a sketch, its paper A4 upright', () => {
    const out = startAs(fresh(), 'sketch', true)
    expect(validateDoc(out)).toBe(out)
    expect(out).toMatchObject({ kind: 'sketch', view: 'seamless' })
    expect(out.pages).toHaveLength(1)
    expect(first(out)).toMatchObject({ long: true, wide: true, w: 21000, h: 29700, bg: 'dots' })
  })

  it('keeps its sheet through saving and opening, written as version 8', () => {
    for (const kind of ['text', 'sketch'] as const) {
      const out = startAs(fresh(), kind, true)
      const files = toFiles(out)
      expect(files['doc.json']).toMatch(/"v": 8,/u)
      expect(fromFiles(files)).toEqual(out)
    }
  })

  it('starts as pages when it is a mixed note, and as a board when a board, as without the switch', () => {
    const doc = fresh()
    expect(startAs(doc, 'mixed', true)).toEqual(startAs(doc, 'mixed'))
    const mixed = startAs(doc, 'mixed', true)
    expect(isLong(first(mixed))).toBe(false)
    const board = startAs(doc, 'board', true)
    expect(board).toMatchObject({ id: doc.id, kind: 'board' })
    expect(isEndless(first(board))).toBe(true)
  })
})

describe('a note started without the switch', () => {
  it('keeps its pages: a text note shown as one sheet with no breaks, a sketch on A4 upright', () => {
    const text = startAs(fresh(), 'text')
    expect(text).toMatchObject({ kind: 'text', view: 'seamless' })
    expect(isLong(first(text))).toBe(false)
    const sketch = startAs(fresh(), 'sketch')
    expect(isLong(first(sketch))).toBe(false)
    expect(first(sketch)).toMatchObject({ w: 21000, h: 29700, bg: 'dots' })
    expect(toFiles(text)['doc.json']).not.toMatch(/"v": 8,/u)
  })
})
