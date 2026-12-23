// How a new note starts: its kind, and its paper laid out as A4 pages, one endless sheet that grows down, or one that
// grows every way; left unsaid, a text note endless down, a sketch every way, a mixed note and a note of no kind pages.
// A board starts as a board, whatever is asked.
import { describe, expect, it } from 'vitest'
import { createDoc, fromFiles, isEndless, isLong, LAYOUTS, layoutOf, startAs, toFiles, validateDoc, type Doc } from '../../src/index.js'

const fresh = (): Doc => createDoc({ title: 'Untitled 3' })
const first = (doc: Doc) => doc.page[doc.pages[0]!]!

describe('a new note', () => {
  it('is one endless sheet as wide as its A4 paper when it is a text note, its empty text box kept', () => {
    const doc = fresh()
    const out = startAs(doc, 'text')
    expect(validateDoc(out)).toBe(out)
    expect(out).toMatchObject({ id: doc.id, title: 'Untitled 3', kind: 'text' })
    expect(out.pages).toHaveLength(1)
    expect(first(out)).toMatchObject({ long: true, w: 21000, h: 29700, bg: first(doc).bg })
    expect(first(out)).not.toHaveProperty('wide')
    expect(first(out).free).toEqual(first(doc).free)
    expect(out.block.get(first(doc).free[0]!)).toMatchObject({ type: 'frame', page: out.pages[0] })
  })

  it('is one endless sheet of dots that grows every way when it is a sketch, its paper A4 upright', () => {
    const out = startAs(fresh(), 'sketch')
    expect(validateDoc(out)).toBe(out)
    expect(out).toMatchObject({ kind: 'sketch' })
    expect(out.pages).toHaveLength(1)
    expect(first(out)).toMatchObject({ long: true, wide: true, w: 21000, h: 29700, bg: 'dots' })
  })

  it('is pages when it is a mixed note or of no kind, and a board when a board, whatever is asked', () => {
    const doc = fresh()
    const mixed = startAs(doc, 'mixed')
    expect(mixed).toMatchObject({ kind: 'mixed' })
    expect(isLong(first(mixed))).toBe(false)
    expect(startAs(doc, undefined)).toBe(doc)
    for (const layout of LAYOUTS) {
      const canvas = startAs(doc, 'canvas', layout)
      expect([canvas.id, canvas.title, canvas.kind, canvas.canvas]).toEqual([doc.id, doc.title, 'board', true])
      expect(canvas.pages).toHaveLength(1)
      const board = startAs(doc, 'board', layout)
      expect(board.canvas).toBeUndefined()
      expect(board).toMatchObject({ id: doc.id, kind: 'board' })
      expect(isEndless(first(board))).toBe(true)
    }
  })

  it('is laid out as asked, whatever its kind: pages shown as pages, endless down, or endless every way', () => {
    for (const kind of ['text', 'sketch', 'mixed', undefined] as const) {
      const pages = startAs(fresh(), kind, 'pages')
      expect(validateDoc(pages)).toBe(pages)
      expect(isLong(first(pages))).toBe(false)
      expect(pages).not.toHaveProperty('view')
      const down = startAs(fresh(), kind, 'endless down')
      expect(validateDoc(down)).toBe(down)
      expect(first(down)).toMatchObject({ long: true })
      expect(first(down)).not.toHaveProperty('wide')
      const every = startAs(fresh(), kind, 'endless every way')
      expect(validateDoc(every)).toBe(every)
      expect(first(every)).toMatchObject({ long: true, wide: true })
      // The kind as asked, a sketch's paper dotted whichever way.
      for (const out of [pages, down, every]) {
        expect(out.kind).toBe(kind)
        expect(first(out).bg).toBe(kind === 'sketch' ? 'dots' : first(fresh()).bg)
      }
    }
    expect(layoutOf('text')).toBe('endless down')
    expect(layoutOf('sketch')).toBe('endless every way')
    expect(layoutOf('mixed')).toBe('pages')
    expect(layoutOf(undefined)).toBe('pages')
  })

  it('keeps its sheet through saving and opening, an endless one written as version 8 and pages as before', () => {
    for (const kind of ['text', 'sketch'] as const) {
      const out = startAs(fresh(), kind)
      const files = toFiles(out)
      expect(files['doc.json']).toMatch(/"v": 8,/u)
      expect(fromFiles(files)).toEqual(out)
    }
    const pages = startAs(fresh(), 'text', 'pages')
    expect(toFiles(pages)['doc.json']).not.toMatch(/"v": 8,/u)
    expect(fromFiles(toFiles(pages))).toEqual(pages)
  })
})
