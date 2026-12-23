// What is put on a board from outside it: the operations for files of each kind, side by side and off each other, a
// flowchart taking pictures alone, a note's card, words pasted, and a file's size in words.
import { apply, createDoc, embedOp, NOTE_CARD, type Doc, type Frame, type FreeBlock, type Op, type TextBlock } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { PDF_TYPE, type NewPicture } from '../src/assets.js'
import { sizeWords } from '../src/board/EmbedName.js'
import { wordsAlone } from '../src/board/EmbedView.js'
import { fileOps, putFiles, putNote, putWords, takesFile } from '../src/board/put.js'
import { EditorStore } from '../src/store.js'

const canvas = (): Doc => createDoc({ canvas: true })
const file = (mime: string, hash: string, name: string, size: { w?: number; h?: number } = {}): { kept: NewPicture; name: string } => ({ kept: { hash, meta: { mime, bytes: 1000, ...size } }, name })
const placed = (doc: Doc, ids: readonly string[]): FreeBlock[] => ids.map((id) => doc.block.get(id) as FreeBlock)

const PICTURE = file('image/png', 'aa11', 'dot.png', { w: 400, h: 200 })
const REPORT = file(PDF_TYPE, 'bb22', 'report.pdf')
const FILM = file('video/mp4', 'cc33', 'film.mp4')
const SHEET = file('text/csv', 'dd44', 'numbers.csv')

describe('files put on a board', () => {
  it('are a picture as itself and any other as a card with its name, each with its bytes named', () => {
    const doc = canvas()
    const { ops, ids } = fileOps(doc, doc.pages[0]!, [PICTURE, REPORT, FILM, SHEET], { point: { x: 0, y: 0 } })
    const after = apply(doc, ops).doc
    expect(placed(after, ids).map((block) => block.type)).toEqual(['image', 'embed', 'embed', 'embed'])
    expect(placed(after, ids).slice(1)).toMatchObject([{ asset: 'bb22', name: 'report.pdf' }, { asset: 'cc33', name: 'film.mp4' }, { asset: 'dd44', name: 'numbers.csv' }])
    expect(Object.keys(after.asset).sort()).toEqual(['aa11', 'bb22', 'cc33', 'dd44'])
  })

  it('stand side by side from where they were let go, none on another nor on what lies there already', () => {
    let doc = canvas()
    const page = doc.pages[0]!
    doc = apply(doc, [embedOp(page, { x: 6000, y: -3000, ...NOTE_CARD }, 'there', { note: 'n1' }, 'Bills')]).doc
    const { ops, ids } = fileOps(doc, page, [PICTURE, REPORT, FILM, SHEET, { ...SHEET, name: 'again.csv' }], { point: { x: 0, y: 0 } })
    const after = apply(doc, ops).doc
    const [first, ...rest] = placed(after, ids)
    // Its middle where it was let go, on the dots.
    expect(Math.abs(first!.x + first!.w / 2)).toBeLessThanOrEqual(250)
    expect(Math.abs(first!.y + first!.h / 2)).toBeLessThanOrEqual(250)
    const all = [...placed(after, ids), after.block.get('there') as FreeBlock]
    for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} and ${b.id}`).toBe(true)
    expect(rest).toHaveLength(4)
    // The same bytes are kept once.
    expect(ops.filter((op) => op.op === 'asset')).toHaveLength(4)
  })

  it('go in as one step of Undo, chosen together', async () => {
    const doc = canvas()
    const store = new EditorStore(doc)
    const files = [new File(['a,b'], 'one.csv', { type: 'text/csv' }), new File(['%PDF-1.7'], 'two.pdf')]
    const ids = await putFiles(store, doc.pages[0]!, files, { point: { x: 0, y: 0 } })
    expect(ids).toHaveLength(2)
    expect(store.selection.blocks).toEqual(ids)
    expect(Object.values(store.doc.asset).map((asset) => asset.mime).sort()).toEqual([PDF_TYPE, 'text/csv'])
    expect(store.undo()).toBe(true)
    expect([store.doc.block.size, store.doc.page[doc.pages[0]!]!.free, store.doc.asset]).toEqual([0, [], {}])
  })

  it('are pictures alone on a flowchart, and anything on a canvas', () => {
    const chart = createDoc({ board: true })
    const png = new File([], 'a.png', { type: 'image/png' })
    const csv = new File([], 'a.csv', { type: 'text/csv' })
    expect([takesFile(chart, png), takesFile(chart, csv), takesFile(canvas(), png), takesFile(canvas(), csv)]).toEqual([true, false, true, true])
  })
})

describe('notes and words put on a canvas', () => {
  it('a note is a card that names it; the canvas itself is never put on it', () => {
    const doc = canvas()
    const store = new EditorStore(doc)
    const id = putNote(store, doc.pages[0]!, { id: 'n1', title: 'Trip\nto Goa' }, { point: { x: 0, y: 0 } })!
    expect(store.doc.block.get(id)).toMatchObject({ type: 'embed', note: 'n1', name: 'Trip to Goa', w: NOTE_CARD.w, h: NOTE_CARD.h })
    expect(putNote(store, doc.pages[0]!, { id: doc.id, title: 'Me' }, { point: { x: 0, y: 0 } })).toBeUndefined()
    expect(store.doc.block.size).toBe(1)
  })

  it('words are a card read as Markdown, in room of its own; none for none', () => {
    const doc = canvas()
    const store = new EditorStore(doc)
    const page = doc.pages[0]!
    const first = putWords(store, page, '# Shopping\n\n- bread\n- milk', { point: { x: 0, y: 0 } })!
    const second = putWords(store, page, 'A line', { point: { x: 0, y: 0 } })!
    expect(putWords(store, page, ' \n ', { point: { x: 0, y: 0 } })).toBeUndefined()
    const [a, b] = placed(store.doc, [first, second])
    expect(a!.type).toBe('frame')
    const kids = (a as Frame).kids.map((id) => store.doc.block.get(id) as TextBlock)
    expect(kids.map((kid) => [kid.role, kid.md])).toEqual([
      ['h1', 'Shopping'],
      ['li', 'bread'],
      ['li', 'milk'],
    ])
    expect(a!.x + a!.w <= b!.x || b!.x + b!.w <= a!.x || a!.y + a!.h <= b!.y || b!.y + b!.h <= a!.y).toBe(true)
  })
})

describe('what a card says and how it draws a note', () => {
  it("says a file's size as people do", () => {
    expect([0, 1, 8, 999, 1000, 1049, 24_300, 999_499, 999_500, 3_140_000, 9_960_000, 250_000_000].map(sizeWords)).toEqual(['0 bytes', '1 byte', '8 bytes', '999 bytes', '1 KB', '1 KB', '24 KB', '999 KB', '1 MB', '3.1 MB', '10 MB', '250 MB'])
  })

  it('sets a note to the card only when it is words alone', () => {
    const doc = createDoc()
    const page = doc.pages[0]!
    expect(wordsAlone(doc)).toBe(true)
    const withPicture: Op[] = [
      { op: 'asset', hash: 'aa11', meta: { mime: 'image/png', w: 10, h: 10, bytes: 5 } },
      { op: 'add', block: { id: 'pic', r: 0, type: 'image', page, x: 0, y: 0, w: 1000, h: 1000, asset: 'aa11' } },
    ]
    expect(wordsAlone(apply(doc, withPicture).doc)).toBe(false)
    expect(wordsAlone(createDoc({ board: true }))).toBe(false)
  })
})
