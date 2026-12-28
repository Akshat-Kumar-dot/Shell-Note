// Where a fastened thing lies: as far from its word, its line or its paragraph as it was put, wherever they are now.
import { describe, expect, it } from 'vitest'
import { apply, estimatedLines, estimatedWords, fastenedPlaces, SCHEMA_VERSION, sameContent, validateDoc, withPlaces, type Block, type Doc, type Tie, type WordPlaces } from '../../src/index.js'
import { lineStarts } from '../../src/pages/estimate.js'

const para = (id: string, md: string, parent = 'f'): Block => ({ id, r: 0, type: 'text', parent, role: 'p', indent: 0, md }) as Block
const frame = (id: string, x: number, y: number, kids: string[], tie?: Tie): Block => ({ id, r: 0, type: 'frame', page: 'p', x, y, w: 17000, h: 3000, kids, ...(tie ? { tie } : {}) }) as Block
const ink = (id: string, x: number, y: number, tie?: Tie): Block =>
  ({ id, r: 0, type: 'ink', page: 'p', x, y, w: 1000, h: 600, strokes: [{ pts: [0, 0, 128, 1000, 600, 128], color: 'ink', width: 'm' }], ...(tie ? { tie } : {}) }) as Block
const note = (blocks: Block[]): Doc =>
  validateDoc({
    v: SCHEMA_VERSION, id: 'd', title: 'Notes', rev: 1, pages: ['p'],
    page: { p: { id: 'p', w: 21000, h: 29700, bg: 'blank', long: true, free: blocks.filter((block) => 'page' in block).map((block) => block.id) } },
    block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: {}, rules: [],
  })
const at = (doc: Doc, id: string): { x: number; y: number } => {
  const block = doc.block.get(id) as Block & { x: number; y: number }
  return { x: block.x, y: block.y }
}

/** Words set in letters 2 mm wide, on lines of 6 mm holding ten letters each, paragraphs one under another. */
const grid = (doc: Doc): WordPlaces => {
  const tops = new Map<string, number>()
  const count = (id: string): number => Math.max(1, Math.ceil((doc.block.get(id) as Block & { md: string }).md.length / 10))
  for (const block of doc.block.list()) {
    if (block.type !== 'frame') continue
    let y = 0
    for (const kid of block.kids) {
      tops.set(kid, y)
      y += count(kid) * 600
    }
  }
  return {
    of: (id) => (tops.has(id) ? { left: 0, top: tops.get(id)!, bottom: tops.get(id)! + count(id) * 600 } : undefined),
    at: (id, char) => (tops.has(id) ? { x: (char % 10) * 200, top: tops.get(id)! + Math.floor(char / 10) * 600, bottom: tops.get(id)! + Math.floor(char / 10) * 600 + 600 } : undefined),
  }
}

describe('where a fastened thing lies', () => {
  const doc = note([
    frame('f', 2000, 2000, ['a', 'b']), para('a', 'aaaa bbbb cccc dddd'), para('b', 'eeee'),
    ink('over', 0, 0, { text: 'a', at: 'over', char: 10, dx: -100, dy: -50 }),
    ink('beside', 0, 0, { text: 'a', at: 'beside', char: 10, dx: 8000, dy: 20 }),
    ink('below', 0, 0, { text: 'b', at: 'below', dx: 300, dy: 400 }),
    ink('free', 900, 900),
  ])

  it('is from its word, from its line at the text’s edge, or from the paragraph’s foot', () => {
    expect(Object.fromEntries(fastenedPlaces(doc, grid(doc)))).toEqual({ over: { page: 'p', x: 1900, y: 2550 }, beside: { page: 'p', x: 10000, y: 2620 }, below: { page: 'p', x: 2300, y: 4200 } })
  })

  it('goes with the words, and nothing else does', () => {
    const typed = apply(doc, [{ op: 'update', id: 'a', set: { md: 'New words. aaaa bbbb cccc dddd' } }]).doc
    const placed = withPlaces(typed, fastenedPlaces(typed, grid(typed)))
    expect(at(placed, 'over')).toEqual({ x: 1900 + 200, y: 2000 + 1200 - 50 })
    expect(at(placed, 'below')).toEqual({ x: 2300, y: 2000 + 2400 + 400 })
    expect(at(placed, 'free')).toEqual({ x: 900, y: 900 })
    expect(placed.rev).toBe(typed.rev)
    expect(sameContent(placed, typed)).toBe(true)
    // Placed, there is nothing left to do; and a hair's breadth is none.
    expect(fastenedPlaces(placed, grid(typed)).size).toBe(0)
    expect(withPlaces(placed, new Map())).toBe(placed)
    const off = withPlaces(placed, new Map([['over', { page: 'p', x: 2110, y: 3140 }]]))
    expect(fastenedPlaces(off, grid(typed), 20).size).toBe(0)
  })

  it('a text box goes with its words, and what is fastened to the words in it goes with it', () => {
    const boxed = note([
      ink('i', 0, 0, { text: 'c', at: 'over', char: 0, dx: 10, dy: 20 }),
      frame('g', 0, 0, ['c'], { text: 'a', at: 'beside', char: 10, dx: 9000, dy: 0 }), para('c', 'side note', 'g'),
      frame('f', 2000, 2000, ['a']), para('a', 'aaaa bbbb cccc'),
    ])
    expect(Object.fromEntries(fastenedPlaces(boxed, grid(boxed)))).toEqual({ g: { page: 'p', x: 11000, y: 2600 }, i: { page: 'p', x: 11010, y: 2620 } })
  })

  it('is left where the note has it when its words are not known', () => {
    const none: WordPlaces = { at: () => undefined, of: () => undefined }
    expect(fastenedPlaces(doc, none).size).toBe(0)
  })
})

describe('words’ places, estimated', () => {
  const words = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')
  const doc = note([frame('f', 2000, 2000, ['a', 'b']), para('a', words), para('b', 'After.')])
  const places = estimatedWords(doc)

  it('lie on the lines estimated for the text, further right along a line', () => {
    const lines = estimatedLines(doc)(doc.block.get('f') as Extract<Block, { type: 'frame' }>).filter((line) => line.block === 'a')
    expect(lines.length).toBeGreaterThan(2)
    expect(places.of('a')).toEqual({ left: 0, top: lines[0]!.top, bottom: lines.at(-1)!.bottom })
    const first = places.at('a', 0)!
    const second = places.at('a', 6)!
    expect(first).toMatchObject({ x: 0, top: lines[0]!.top })
    expect(second.top).toBe(first.top)
    expect(second.x).toBeGreaterThan(first.x)
    expect(places.at('a', words.length)!.top).toBe(lines.at(-1)!.top)
    expect(places.of('gone')).toBeUndefined()
  })

  it('a line begins at a word, or inside one longer than a line', () => {
    expect(lineStarts('one two three', 7)).toEqual([0, 8])
    expect(lineStarts('one\ntwo', 20)).toEqual([0, 4])
    const long = lineStarts('a'.repeat(25), 10)
    expect(long[0]).toBe(0)
    expect(long).toHaveLength(3)
    expect(lineStarts('', 10)).toEqual([0])
  })
})
