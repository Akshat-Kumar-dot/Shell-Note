// File format version 7 (28 November 2026): a board's areas. An area is a rectangle on a board's page, named, that
// prints as one page; it holds nothing and joins nothing, and nothing keeps clear of it. A note with no area is written
// as version 6 still, so an older app opens it; one with an area is written as version 7. Nothing in an older note
// changes.
import { describe, expect, it } from 'vitest'
import { apply, boardLinks, compileNote, createDoc, fromFiles, idTaken, merge, outline, parseDoc, readBlocks, sameContent, SCHEMA_VERSION, toFiles, writtenVersion, type Block, type Doc, type Op } from '../src/index.js'
import { BOARD, PHYSICS } from './fixtures/index.js'
import { asJson, expectError } from './helpers.js'

const page = BOARD.pages[0]!
/** An area as `add` takes it, round the whole chart of the board. */
const area = (id: string, more: Record<string, unknown> = {}): Block => ({ id, r: 0, type: 'area', page, x: -1000, y: -1000, w: 30000, h: 20000, name: 'Week 1', ...more }) as Block
const withArea = apply(BOARD, [{ op: 'add', block: area('a1'), at: 0 }]).doc
let made = 0
const run = (doc: Doc, input: Record<string, unknown>, more: Record<string, unknown> = {}) =>
  compileNote(doc, 'board.area', input, { page: 1, taken: (id: string) => idTaken(doc, id), ...more })
const added = (ops: readonly Op[]): Extract<Block, { type: 'area' }> => {
  const op = ops.find((one) => one.op === 'add')
  if (op?.op !== 'add' || op.block.type !== 'area') throw new Error('No area was added.')
  return op.block
}

describe('file format version 7', () => {
  it('is followed by version 8, which only adds (the long page), and opens a version 6 note unchanged but for its version', () => {
    expect(SCHEMA_VERSION).toBe(11)
    expect(parseDoc({ ...asJson(BOARD), v: 6 })).toEqual({ ...BOARD, v: SCHEMA_VERSION })
  })

  it('is written only for a board with an area: every other note is written as version 6, as before', () => {
    expect(writtenVersion(withArea)).toBe(7)
    expect(toFiles(withArea)['doc.json']).toMatch(/"v": 7,/u)
    expect(toFiles(BOARD)['doc.json']).toMatch(/"v": 6,/u)
    expect(toFiles(PHYSICS)['doc.json']).toMatch(/"v": 6,/u)
    // Its area taken away, the board is written as version 6 again.
    expect(toFiles(apply(withArea, [{ op: 'remove', id: 'a1' }]).doc)['doc.json']).toMatch(/"v": 6,/u)
  })

  it('keeps an area through saving and opening, at the back of the board', () => {
    const back = fromFiles(toFiles(withArea))
    expect(back.block.get('a1')).toEqual(withArea.block.get('a1'))
    expect(back.page[page]!.free[0]).toBe('a1')
  })

  it('makes, moves, sizes, renames and takes away an area, each undone exactly', () => {
    let doc = BOARD
    const changes: Op[][] = [
      [{ op: 'add', block: area('a1'), at: 0 }],
      [{ op: 'move', id: 'a1', to: { page, x: 500, y: -700 } }],
      [{ op: 'move', id: 'a1', to: { page, x: 500, y: -700, w: 40000, h: 25000 } }],
      [{ op: 'update', id: 'a1', set: { name: 'Week 2' } }],
      [{ op: 'remove', id: 'a1' }],
    ]
    for (const ops of changes) {
      const done = apply(doc, ops)
      expect(sameContent(apply(done.doc, done.inverse).doc, doc)).toBe(true)
      doc = done.doc
    }
    expect(doc.block.get('a1')).toBeUndefined()
  })

  it('takes nothing with an area taken away, and moves nothing with one moved or sized', () => {
    const moved = apply(withArea, [{ op: 'move', id: 'a1', to: { page, x: 4000, y: 3000, w: 9000, h: 9000 } }]).doc
    const gone = apply(withArea, [{ op: 'remove', id: 'a1' }]).doc
    for (const after of [moved, gone])
      for (const [id, block] of withArea.block.pairs()) if (id !== 'a1') expect(after.block.get(id)).toBe(block)
  })

  it('sits only on a board’s endless page, has a width and a height, and a name of one line', () => {
    expectError(() => apply(PHYSICS, [{ op: 'add', block: { ...area('a1'), page: PHYSICS.pages[0]! } as Block }]), 'wrong_type', /endless page/u)
    expect(() => apply(BOARD, [{ op: 'add', block: area('a1', { w: 0 }) }])).toThrow(/a width and a height/u)
    expect(() => apply(BOARD, [{ op: 'add', block: area('a1', { name: 'Week\n1' }) }])).toThrow(/one line/u)
    expect(() => apply(BOARD, [{ op: 'add', block: area('a1', { name: 'x'.repeat(81) }) }])).toThrow()
    // Sized by update as any block placed on a page is, never to nothing.
    expect(apply(withArea, [{ op: 'update', id: 'a1', set: { w: 100 } }]).doc.block.get('a1')).toMatchObject({ w: 100 })
    expect(() => apply(withArea, [{ op: 'update', id: 'a1', set: { w: 0 } }])).toThrow(/a width and a height/u)
    // Nor by a move that gives it a size: the note could not be saved with it (found by the file's random test).
    const page = withArea.pages[0]!
    expect(() => apply(withArea, [{ op: 'move', id: 'a1', to: { page, x: 0, y: 0, w: 0, h: 0 } }])).toThrow(/a width and a height/u)
    expect(apply(withArea, [{ op: 'move', id: 'a1', to: { page, x: 0, y: 0, w: 900, h: 700 } }]).doc.block.get('a1')).toMatchObject({ w: 900, h: 700 })
  })

  it('is in the outline and reads in full, its size in millimetres', () => {
    expect(outline(withArea)).toMatch(/^a1 area "Week 1" 300 × 200 mm$/mu)
    expect(readBlocks(withArea, ['a1'])).toMatch(/^a1 area "Week 1" 300 × 200 mm, printing as one page/u)
  })

  it('is kept clear of by nothing: a link’s words, and a step put where there is room, go where they went without it', () => {
    expect(boardLinks(withArea, page)).toEqual(boardLinks(BOARD, page))
    const near = { x: 20000, y: 4000 }
    const step = (doc: Doc): { x: number; y: number } => {
      const ops = compileNote(doc, 'board.add', { words: 'Elsewhere' }, { page: 1, taken: (id: string) => idTaken(doc, id), near }).ops
      const op = ops.find((one) => one.op === 'add')
      if (op?.op !== 'add' || !('x' in op.block)) throw new Error('No step was added.')
      return { x: op.block.x, y: op.block.y }
    }
    expect(step(withArea)).toEqual(step(BOARD))
  })

  it('board: area draws one round what is chosen, a block named, the view, or else everything, behind everything', () => {
    const [n1, n2, n3] = [BOARD.block.get('n1')!, BOARD.block.get('n2')!, BOARD.block.get('n3')!] as { x: number; y: number; w: number; h: number }[]
    const chosen = added(run(BOARD, { words: 'Week 1' }, { chosen: ['n1', 'n2'] }).ops)
    expect(chosen).toMatchObject({ name: 'Week 1', x: Math.min(n1!.x, n2!.x) - 1000, y: n1!.y - 1000, w: Math.max(n1!.x + n1!.w, n2!.x + n2!.w) - Math.min(n1!.x, n2!.x) + 2000, h: n2!.y + n2!.h - n1!.y + 2000 })
    expect(added(run(BOARD, { block: 'n3' }).ops)).toMatchObject({ x: n3!.x - 1000, y: n3!.y - 1000, w: n3!.w + 2000, h: n3!.h + 2000 })
    const view = { x: 100, y: 200, w: 30000, h: 20000 }
    expect(added(run(BOARD, {}, { view }).ops)).toMatchObject(view)
    // Nothing chosen and no view (the MCP server, the terminal with no board on the screen): round everything on it.
    expect(added(run(BOARD, {}).ops)).toMatchObject({ x: -500 - 1000, y: -1000 })
    const compiled = run(BOARD, { words: 'Week 1' }, { chosen: ['n1'] })
    const after = apply(BOARD, compiled.ops).doc
    expect(after.page[page]!.free[0]).toBe(compiled.made[0])
    expect(compiled.said).toMatch(/drew the area "Week 1"/u)
    made++
  })

  it('board: area names a new one Area 1, Area 2…, and renames an area named', () => {
    expect(added(run(BOARD, {}).ops).name).toBe('Area 1')
    expect(added(run(apply(BOARD, [{ op: 'add', block: area('a1', { name: 'Area 1' }), at: 0 }]).doc, {}).ops).name).toBe('Area 2')
    expect(run(withArea, { block: 'a1', words: 'Week 2' }).ops).toEqual([{ op: 'update', id: 'a1', set: { name: 'Week 2' } }])
    expect(run(withArea, { block: 'a1', words: 'Week 1' }).ops).toEqual([])
    expect(() => run(withArea, { block: 'a1' })).toThrow(/new name/u)
  })

  it('board: area is refused on an empty board, with what to do', () => {
    const empty = createDoc({ board: true })
    expect(() => run(empty, {})).toThrow(/The board is empty/u)
  })

  it('two devices: one renames an area while the other moves it, and both are kept', () => {
    const renamed = apply(withArea, [{ op: 'update', id: 'a1', set: { name: 'Week 2' } }]).doc
    const moved = apply(withArea, [{ op: 'move', id: 'a1', to: { page, x: 4000, y: 3000 } }]).doc
    const both = merge(renamed, moved, { base: withArea, first: 'mine' }).doc
    expect(both.block.get('a1')).toMatchObject({ name: 'Week 2', x: 4000, y: 3000 })
    expect(made).toBe(1)
  })
})
