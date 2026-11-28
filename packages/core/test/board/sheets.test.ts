// A board as it prints: each area on a sheet of A4 of its own, turned the way it is longer and fitted inside a margin
// of 10 mm, in reading order; the chosen ones when some are; a board with none whole on one sheet.
import { describe, expect, it } from 'vitest'
import { A4, apply, boardSheets, createDoc, SHEET_MARGIN, sheetFor, type Block, type Doc } from '../../src/index.js'
import { BOARD, PHYSICS } from '../fixtures/index.js'

const page = BOARD.pages[0]!
const area = (id: string, x: number, y: number, w: number, h: number): Block => ({ id, r: 0, type: 'area', page, x, y, w, h, name: id }) as Block
const withAreas = (...areas: Block[]): Doc => apply(BOARD, areas.map((block) => ({ op: 'add', block, at: 0 }))).doc

describe('a sheet', () => {
  it('is A4 upright for a tall area and turned for a wide one, what it prints fitted inside the margin and in its middle', () => {
    const tall = sheetFor({ x: 0, y: 0, w: 10000, h: 20000 })
    expect(tall.size).toEqual({ w: A4.w, h: A4.h })
    const wide = sheetFor({ x: 500, y: -300, w: 40000, h: 20000 })
    expect(wide.size).toEqual({ w: A4.h, h: A4.w })
    // 277 × 190 mm of room: the wide area is held by its width.
    expect(wide.scale).toBeCloseTo((A4.h - 2 * SHEET_MARGIN) / 40000, 9)
    expect(wide.at.x).toBeCloseTo(SHEET_MARGIN, 6)
    expect(wide.at.y).toBeCloseTo((A4.w - 20000 * wide.scale) / 2, 6)
    // A small area is made to fit too: drawn larger.
    expect(sheetFor({ x: 0, y: 0, w: 5000, h: 3000 }).scale).toBeGreaterThan(1)
  })
})

describe('a board’s sheets', () => {
  it('are its areas, top to bottom and then left to right, whatever the order they were drawn in', () => {
    const doc = withAreas(area('low', 0, 30000, 9000, 9000), area('right', 20000, 0, 9000, 9000), area('left', 0, 0, 9000, 9000))
    expect(boardSheets(doc).map((sheet) => sheet.area)).toEqual(['left', 'right', 'low'])
    expect(boardSheets(doc)[0]!.region).toEqual({ x: 0, y: 0, w: 9000, h: 9000 })
  })

  it('are the areas chosen when some are, and every area when what is chosen holds none', () => {
    const doc = withAreas(area('a', 0, 0, 9000, 9000), area('b', 20000, 0, 9000, 9000))
    expect(boardSheets(doc, ['b', 'n1']).map((sheet) => sheet.area)).toEqual(['b'])
    expect(boardSheets(doc, ['n1']).map((sheet) => sheet.area)).toEqual(['a', 'b'])
  })

  it('are one sheet of the whole board when it has no area, a little room round it; one empty sheet for an empty board', () => {
    const [whole] = boardSheets(BOARD)
    expect(boardSheets(BOARD)).toHaveLength(1)
    expect(whole!.area).toBeUndefined()
    // Round every step, the text box and the ink, 5 mm further.
    expect(whole!.region).toEqual({ x: -500 - 500, y: -500, w: 12500 + 500 + 1000, h: 10600 + 1000 })
    expect(boardSheets(createDoc({ board: true }))).toHaveLength(1)
  })

  it('are none for a note that is no board', () => {
    expect(boardSheets(PHYSICS)).toEqual([])
  })
})
