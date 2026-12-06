// Where a text's lines lie, estimated from its words where nothing draws the note (the MCP server): the editor's type
// sizes and spacing, each letter half its size wide. Body text is 11 pt, 3.88 mm, its lines 1.45 of that apart.
import { describe, expect, it } from 'vitest'
import { cutPages, estimatedLines, SCHEMA_VERSION, validateDoc, type Block, type Doc, type Frame } from '../../src/index.js'
import { lineCount } from '../../src/pages/estimate.js'

/** A point, in 0.01 mm. */
const PT = 2540 / 72
const BODY = 11 * PT

/** A note of one long page of A4 holding a text box 170 mm wide, 20 mm down, of these blocks. */
function textOf(blocks: readonly Record<string, unknown>[], asset: Record<string, unknown> = {}): { doc: Doc; box: Frame } {
  const kids = blocks.map((block) => ({ r: 0, parent: 'f', ...block }) as Block)
  const box = { id: 'f', r: 0, type: 'frame', page: 'p1', x: 2000, y: 2000, w: 17000, h: 3000, kids: kids.map((kid) => kid.id) } as Block
  const doc = validateDoc({ v: SCHEMA_VERSION, id: 'd1', title: 'Waves', rev: 7, pages: ['p1'], page: { p1: { id: 'p1', w: 21000, h: 29700, bg: 'blank', free: ['f'], long: true } }, block: Object.fromEntries([box, ...kids].map((block) => [block.id, block])), asset, rules: [] })
  return { doc, box: doc.block.get('f') as Frame }
}
const paragraph = (id: string, md: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ id, type: 'text', role: 'p', indent: 0, md, ...more })

describe('how many lines words take', () => {
  it('wraps at spaces, breaks a word longer than a line anywhere, and starts a line at each line break', () => {
    expect(lineCount('', 10)).toBe(1)
    expect(lineCount('aaa bbb ccc', 7)).toBe(2)
    expect(lineCount('aaa bbb ccc', 6)).toBe(3)
    expect(lineCount('abcdefghij', 4)).toBe(3)
    expect(lineCount('one\ntwo', 10)).toBe(2)
    // A letter of the wide scripts of East Asia is as wide as two.
    expect(lineCount('\u{65e5}\u{672c}\u{8a9e}', 4)).toBe(2)
  })
})

describe('a text’s lines, estimated', () => {
  it('gives a paragraph lines of its size, as many as its words fill across its box', () => {
    // 87 letters fill a line of 11 pt across 170 mm; 88 take two.
    const { doc, box } = textOf([paragraph('a', 'a'.repeat(87)), paragraph('b', 'a'.repeat(88))])
    const lines = estimatedLines(doc)(box)
    expect(lines.map((line) => line.block)).toEqual(['a', 'b', 'b'])
    expect(lines[0]).toEqual({ block: 'a', top: 0, bottom: Math.round(BODY * 1.45) })
    // The next paragraph below the room under this one: 0.35 of its size.
    expect(lines[1]!.top).toBe(Math.round(BODY * 1.45 + 0.35 * BODY))
  })

  it('sets a heading at its size with the room about it, and keeps the room a block keeps above it', () => {
    const { doc, box } = textOf([paragraph('h', 'Waves', { role: 'h1' }), paragraph('a', 'Words.', { above: 1000 })])
    const [heading, words] = estimatedLines(doc)(box)
    const em = 20 * PT
    expect(heading).toEqual({ block: 'h', top: Math.round(0.2 * em), bottom: Math.round(0.2 * em + em * 1.2) })
    // Below the heading, the room under it (larger than the paragraph's above it, none), and the 10 mm kept above.
    expect(words!.top).toBe(Math.round(0.2 * em + em * 1.2 + 0.45 * em + 1000))
  })

  it('adds the room kept above a block to the room below the block before and above its own, never taking the larger', () => {
    // As the editor draws it: the kept room is a gap of its own between the two blocks, so their rooms do not overlap.
    const { doc, box } = textOf([paragraph('a', 'Words.'), paragraph('h', 'Waves', { role: 'h1', above: 1000 })])
    const [words, heading] = estimatedLines(doc)(box)
    expect(heading!.top).toBe(Math.round(BODY * 1.45 + 0.35 * BODY + 1000 + 0.2 * 20 * PT))
    expect(words!.bottom).toBe(Math.round(BODY * 1.45))
  })

  it('narrows a list item, and sets a block at its own size', () => {
    // 87 letters fill a line of body text: in a list item, 6 mm narrower, they take two; at 9 pt, one.
    const md = 'a'.repeat(87)
    const { doc, box } = textOf([paragraph('a', md, { role: 'li' }), paragraph('b', md, { style: { size: 's' } })])
    expect(estimatedLines(doc)(box).map((line) => line.block)).toEqual(['a', 'a', 'b'])
  })

  it('sets a picture as wide as it is, at most as wide as its box, as tall as its shape makes it, its caption under it', () => {
    // 800 × 600 pixels is 212 mm across: in a box 170 mm wide, it is 170 × 127.5 mm.
    const { doc, box } = textOf([{ id: 'i', type: 'image', asset: 'ab12', caption: 'A wave.' }], { ab12: { mime: 'image/png', w: 800, h: 600, bytes: 1000 } })
    const [picture, caption] = estimatedLines(doc)(box)
    const room = 0.4 * 11 * PT
    expect(picture).toEqual({ block: 'i', top: Math.round(room), bottom: Math.round(room + 12750) })
    // The caption 1.5 mm below it.
    expect(caption).toMatchObject({ block: 'i', top: Math.round(room + 12750 + 150) })
  })

  it('sets each row of a table as tall as its tallest cell', () => {
    // Two columns of 85 mm, less 3 mm at the sides of each cell: 60 letters take two lines there.
    const { doc, box } = textOf([{ id: 't', type: 'table', rows: [['One', 'Two'], ['a'.repeat(60), 'b']] }])
    const rows = estimatedLines(doc)(box)
    // A line of 5.6 mm, and 2.3 mm about each row.
    expect(rows.map((row) => row.bottom - row.top)).toEqual([793, 1355])
  })

  it('works out a box’s lines once, and from them the pages of a long note', () => {
    // 200 one-line paragraphs, each with the room under it 6.985 mm: 36 to a page, so 6 pages.
    const { doc, box } = textOf(Array.from({ length: 200 }, (_, i) => paragraph(`a${i}`, 'Words.')))
    const lines = estimatedLines(doc)
    expect(lines(box)).toBe(lines(box))
    expect(cutPages(doc, lines)).toHaveLength(6)
  })
})
