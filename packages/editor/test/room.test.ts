// A frame that grows moves what lies below it, in its column, down out of its
// way, in the same undo step as the change that made it
// grow; what lies beside it, or far enough below, stays where it is.
import { apply, createDoc, type Block, type Doc, type Op } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { content } from '../../core/test/helpers.js'
import { EditorStore, roomOps } from '../src/index.js'

/** A frame placed on the page: x, y, w and h in 0.01 mm. */
const frameAt = (id: string, page: string, x: number, y: number, w: number, h: number): Op => ({
  op: 'add',
  block: { id, r: 0, type: 'frame', page, x, y, w, h, kids: [] } as Block,
})

/**
 * An A4 page: the frame `ff`, 20 mm from the top and 30 mm tall, in the left
 * column; `fb` 2 mm under it, `fe` 2 mm under that, `fc` far below, `fd`
 * beside it in the right column, and `fz` at the foot of the page.
 */
function page(): Doc {
  const doc = createDoc()
  const p = doc.pages[0]!
  return apply(doc, [
    { op: 'remove', id: doc.page[p]!.free[0]! },
    frameAt('ff', p, 2000, 2000, 8000, 3000),
    frameAt('fb', p, 2000, 5200, 8000, 2000),
    frameAt('fe', p, 2000, 7400, 8000, 1000),
    frameAt('fc', p, 2000, 20000, 8000, 2000),
    frameAt('fd', p, 11000, 5200, 8000, 2000),
    frameAt('fz', p, 2000, 27000, 8000, 2000),
  ]).doc
}

const yOf = (doc: Doc, id: string): number => (doc.block.get(id) as { y: number }).y

describe('a frame that grows', () => {
  it('moves what is just below it down, keeping its gap, and what that reaches in turn', () => {
    const doc = page()
    // 30 mm grows to 60 mm: its foot goes from 50 mm to 80 mm.
    const after = apply(doc, roomOps(doc, 'ff', 6000)).doc
    expect(yOf(after, 'fb')).toBe(8000 + 200)
    expect(yOf(after, 'fe')).toBe(8200 + 2000 + 200)
  })

  it('leaves what is beside it, or far enough below, where it is', () => {
    const doc = page()
    const after = apply(doc, roomOps(doc, 'ff', 6000)).doc
    expect(yOf(after, 'fd')).toBe(5200)
    expect(yOf(after, 'fc')).toBe(20000)
    // Grown far enough, the two it pushes reach that one too, which keeps 5 mm at most of its old gap.
    const far = apply(doc, roomOps(doc, 'ff', 20000)).doc
    expect(yOf(far, 'fe')).toBe(2000 + 20000 + 200 + 2000 + 200)
    expect(yOf(far, 'fc')).toBe(yOf(far, 'fe') + 1000 + 500)
  })

  it('runs over a picture that lies behind the text, on A4 pages and an endless sheet, and leaves one told to stay in its place', () => {
    const hash = 'ab12'
    const asset: Op = { op: 'asset', hash, meta: { mime: 'image/png', w: 40, h: 30, bytes: 10 } } as Op
    const pic = (id: string, more: Record<string, unknown> = {}): Op => ({ op: 'add', block: { id, r: 0, type: 'image', page: page0, asset: hash, x: 2000, y: 9000, w: 4000, h: 3000, ...more } as Block })
    const base = page()
    const page0 = base.pages[0]!
    const doc = apply(base, [asset, pic('behind', { behind: true }), pic('front')]).doc
    const moved = (ops: Op[]): string[] => ops.flatMap((op) => (op.op === 'move' ? [op.id] : []))
    expect(moved(roomOps(doc, 'ff', 9000))).toContain('front')
    expect(moved(roomOps(doc, 'ff', 9000))).not.toContain('behind')
    const sheet = apply(doc, [{ op: 'update', id: page0, set: { long: true } }, pic('stays', { fixed: true })]).doc
    expect(moved(roomOps(sheet, 'ff', 9000))).toContain('front')
    expect(moved(roomOps(sheet, 'ff', 9000))).not.toContain('behind')
    expect(moved(roomOps(sheet, 'ff', 9000))).not.toContain('stays')
  })

  it('pushes ink across the page’s line on to the next page, in the same undo step', () => {
    const base = page()
    const doc = apply(base, [{ op: 'add', block: { id: 'kk', r: 0, type: 'ink', page: base.pages[0]!, x: 2500, y: 24000, w: 3000, h: 1000, strokes: [{ pts: [0, 0, 128, 3000, 1000, 128], color: 'ink', width: 'm' }] } as Block }]).doc
    const store = new EditorStore(doc)
    store.apply(roomOps(doc, 'ff', 21500), { origin: 'layout' })
    const ink = store.doc.block.get('kk') as Extract<Block, { type: 'ink' }>
    expect(store.doc.pages).toHaveLength(2)
    // Below the frame it lay under, which went there with it.
    expect(ink).toMatchObject({ page: store.doc.pages[1], y: 2000 + 2000 + 500 })
    expect(store.undo()).toBe(true)
    expect(store.doc.block.get('kk')).toMatchObject({ page: doc.pages[0], y: 24000 })
    expect(store.doc.pages).toHaveLength(1)
  })

  it('pushes a frame past the foot of its page on to a new page, what lies below it too, and nothing up', () => {
    const doc = page()
    const after = apply(doc, roomOps(doc, 'ff', 23000)).doc
    expect(after.pages).toHaveLength(2)
    expect(yOf(after, 'fb')).toBe(2000 + 23000 + 200)
    for (const [id, y] of [['fe', 2000], ['fc', 2000 + 1000 + 500], ['fz', 2000 + 1000 + 500 + 2000 + 500]] as const) expect(after.block.get(id)).toMatchObject({ page: after.pages[1], y })
    expect(roomOps(doc, 'ff', 3000)).toEqual([])
    expect(roomOps(doc, 'ff', 1000)).toEqual([])
  })

  it('makes room in the same undo step as the change that made it grow', () => {
    const doc = page()
    const store = new EditorStore(doc)
    // Words typed into the frame, then the layout they set off, joined to them as the editor does.
    store.apply([{ op: 'add', block: { id: 't1', r: 0, type: 'text', parent: 'ff', role: 'p', indent: 0, md: 'More words' } as Block, at: 0 }])
    store.apply([{ op: 'update', id: 'ff', set: { h: 6000 } }, ...roomOps(store.doc, 'ff', 6000)], { origin: 'layout', join: true })
    expect(yOf(store.doc, 'fb')).toBe(8200)
    store.undo()
    expect(content(store.doc)).toEqual(content(doc))
  })
})
