// What a thing put down is fastened to: decided by where it lies, on a sheet whose words are set in letters 2 mm wide, on
// lines of 6 mm that hold 40 letters, in a text 80 mm wide that begins 20 mm from the sheet's corner.
import { describe, expect, it } from 'vitest'
import { apply, drawingsOf, fastenedPlaces, fastenOps, marksOwnWord, placeStroke, SCHEMA_VERSION, sameContent, structureProblems, validateDoc, withPlaces, withTies, wordsIn, type Block, type Doc, type Frame, type LastStroke, type Op, type Stroke, type TextWords, type Tie } from '../../src/index.js'

const para = (id: string, md: string, parent = 'f'): Block => ({ id, r: 0, type: 'text', parent, role: 'p', indent: 0, md }) as Block
const frame = (id: string, x: number, y: number, kids: string[], h = 3000, w = 8000): Block => ({ id, r: 0, type: 'frame', page: 'p', x, y, w, h, kids }) as Block
const ink = (id: string, x: number, y: number, w = 1000, h = 500, tie?: Tie): Block =>
  ({ id, r: 0, type: 'ink', page: 'p', x, y, w, h, strokes: [{ pts: [0, 0, 128, w, h, 128], color: 'ink', width: 'm' }], ...(tie ? { tie } : {}) }) as Block
const note = (blocks: Block[], kind?: 'sketch'): Doc =>
  validateDoc({
    v: SCHEMA_VERSION, id: 'd', title: 'Notes', rev: 1, ...(kind ? { kind } : {}), pages: ['p'],
    page: { p: { id: 'p', w: 21000, h: 29700, bg: 'blank', long: true, free: blocks.filter((block) => 'page' in block).map((block) => block.id) } },
    block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: { ab12: { mime: 'image/png', w: 40, h: 30, bytes: 10 } }, rules: [],
  })

const LINE = 600
const PER_LINE = 40
/** Where the words lie in that setting; `gap` is room above some paragraphs. */
function grid(doc: Doc, gap: Record<string, number> = {}): TextWords {
  const spans = new Map<string, { id: string; top: number; bottom: number }>()
  const md = (id: string): string => (doc.block.get(id) as Block & { md?: string }).md ?? ''
  for (const block of doc.block.list()) {
    if (block.type !== 'frame') continue
    let y = 0
    for (const kid of block.kids) {
      y += gap[kid] ?? 0
      const h = Math.max(1, Math.ceil(md(kid).length / PER_LINE)) * LINE
      spans.set(kid, { id: kid, top: y, bottom: y + h })
      y += h
    }
  }
  const at: TextWords['at'] = (id, char) => {
    const span = spans.get(id)
    const top = span && span.top + Math.floor(char / PER_LINE) * LINE
    return top === undefined ? undefined : { x: (char % PER_LINE) * 200, top, bottom: top + LINE }
  }
  const inOrder = (text: Frame) => text.kids.map((kid) => spans.get(kid)!)
  return {
    at,
    of: (id) => (spans.has(id) ? { left: 0, ...spans.get(id)! } : undefined),
    words: (id) => wordsIn(md(id)).map(({ at: char, word }) => ({ char, left: at(id, char)!.x, right: at(id, char)!.x + word.length * 200, top: at(id, char)!.top, bottom: at(id, char)!.bottom })),
    band: (text, top, bottom) => {
      const first = inOrder(text).findIndex((span) => span.bottom > top)
      return inOrder(text).slice(Math.max(0, (first === -1 ? text.kids.length : first) - 1)).filter((span, i) => i === 0 || span.top < bottom)
    },
    foot: (text) => inOrder(text).at(-1)?.bottom ?? 0,
  }
}

/** a: two lines, "aaaa bbbb cccc … " ten words of four letters a line less one; b one line; c one line. */
const WORDS = 'the quick brown fox jumps over a lazy   dog and runs away'
const text = [frame('f', 2000, 2000, ['a', 'b', 'c'], 2400), para('a', WORDS), para('b', 'second one'), para('c', 'third')]
const GAP = { c: 1500 }
/** What `thing`, put on that sheet with `others`, is fastened to. */
const tieOf = (thing: Block, others: Block[] = [], gap: Record<string, number> = GAP): Tie | undefined => {
  const doc = note([...text, ...others, thing])
  const after = apply(doc, fastenOps(doc, grid(doc, gap), [thing.id])).doc
  expect(structureProblems(after)).toEqual([])
  return (after.block.get(thing.id) as Block & { tie?: Tie }).tie
}

describe('a thing put over words', () => {
  it('is on the word it goes round, though it laps into the lines and the words beside it', () => {
    // "fox" is letters 16 to 19 of the first line: 52 to 58 mm across, 20 to 26 mm down.
    const tie = tieOf(ink('i', 5100, 1900, 900, 800))
    expect(tie).toEqual({ text: 'a', at: 'over', char: 16, word: 'fox', dx: -100, dy: -100 })
  })

  it('an underline is on the first word it runs under, drawn through its foot or just below it', () => {
    expect(tieOf(ink('i', 2800, 2500, 3000, 20))).toMatchObject({ at: 'over', char: 4, word: 'quick' })
    // Under the last line of the text, whose words end at its foot.
    expect(tieOf(ink('i', 2050, 5400 + 60, 900, 40))).toMatchObject({ text: 'c', at: 'over', char: 0, word: 'third' })
  })

  it('a circle round a word on the second line is on that word', () => {
    // "dog" begins the second line.
    expect(tieOf(ink('i', 1950, 2500, 700, 800))).toMatchObject({ text: 'a', at: 'over', char: 40, word: 'dog' })
  })

  it('a stroke through a whole paragraph, or a box round it, is on its first word', () => {
    expect(tieOf(ink('i', 1950, 1950, 8000, 1300))).toMatchObject({ text: 'a', at: 'over', char: 0, word: 'the' })
  })

  it('a big drawing that only touches a word is not over it', () => {
    expect(tieOf(ink('i', 9700, 2400, 4000, 5000))).toMatchObject({ at: 'beside' })
  })
})

describe('a thing put beside a line', () => {
  it('is on the line it is level with, in the margin on either side', () => {
    expect(tieOf(ink('i', 1300, 2650, 400, 400))).toEqual({ text: 'a', at: 'beside', char: 40, word: 'dog', dx: -700, dy: 50 })
    expect(tieOf(ink('i', 10500, 3250, 400, 400))).toMatchObject({ text: 'b', at: 'beside', char: 0, word: 'second' })
  })

  it('right of a short line, inside the text’s box, is beside that line', () => {
    expect(tieOf(ink('i', 6000, 3250, 2000, 400))).toMatchObject({ text: 'b', at: 'beside', dx: 4000 })
  })

  it('further than 50 mm to the side is open paper', () => {
    expect(tieOf(ink('i', 14900, 2650, 400, 400))).toMatchObject({ at: 'beside' })
    expect(tieOf(ink('i', 15100, 2650, 400, 400))).toBeUndefined()
  })
})

describe('a thing put between paragraphs or under the text', () => {
  it('is below the paragraph above it', () => {
    // b ends 38 mm down the sheet, c begins at 53.
    expect(tieOf(ink('i', 3000, 4100, 1500, 700))).toEqual({ text: 'b', at: 'below', dx: 1000, dy: 300 })
  })

  it('is below the last one within 15 mm of it, and on open paper further down, above the text, or in a sketch', () => {
    // The text ends 59 mm down.
    expect(tieOf(ink('i', 3000, 5900 + 1500))).toEqual({ text: 'c', at: 'below', dx: 1000, dy: 1500 })
    expect(tieOf(ink('i', 3000, 5900 + 1501))).toBeUndefined()
    expect(tieOf(ink('i', 3000, 1000))).toBeUndefined()
    const sketch = note([...text, ink('i', 5100, 1900, 900, 800)], 'sketch')
    expect(fastenOps(sketch, grid(sketch), ['i'])).toEqual([])
  })

  it('moved to open paper, lets go; put back, is fastened again', () => {
    const tie: Tie = { text: 'b', at: 'below', dx: 0, dy: 0 }
    expect(tieOf(ink('i', 3000, 12000, 1000, 500, tie))).toBeUndefined()
  })
})

describe('a drawing', () => {
  it('hangs, whole, on what its topmost piece would', () => {
    const pieces = [ink('p1', 10500, 2050, 800, 400), ink('p2', 10500, 3000, 800, 900), ink('p3', 11500, 4500, 900, 900)]
    const doc = note([...text, ...pieces])
    const after = apply(doc, fastenOps(doc, grid(doc, GAP), ['p3'])).doc
    for (const [id, y] of [['p1', 2050], ['p2', 3000], ['p3', 4500]] as const) expect((after.block.get(id) as Block & { tie: Tie }).tie).toMatchObject({ text: 'a', at: 'beside', char: 0, dy: y - 2000 })
    // Nothing left to say.
    expect(fastenOps(after, grid(after, GAP), ['p1', 'p2', 'p3'])).toEqual([])
    // Another piece above takes them all with it.
    const more = apply(after, [{ op: 'add', block: ink('p0', 10500, 1700, 800, 200) }]).doc
    const all = apply(more, fastenOps(more, grid(more, GAP), ['p0'])).doc
    const holds = ['p0', 'p1', 'p2', 'p3'].map((id) => (all.block.get(id) as Block & { tie?: Tie }).tie?.text)
    expect(new Set(holds).size).toBe(1)
  })

  it('is open paper’s when its top is, and what lies over words is no part of it', () => {
    const far = [ink('p1', 3000, 7600, 800, 400), ink('p2', 3000, 8500, 800, 400)]
    expect(tieOf(ink('i', 3000, 9500), far)).toBeUndefined()
    // A circle on "third", 5 mm above a drawing: each by itself.
    const circle = ink('o', 1950, 5250, 1200, 700)
    const doc = note([...text, circle, ink('i', 3000, 6400)])
    const after = apply(doc, fastenOps(doc, grid(doc, GAP), ['o', 'i'])).doc
    expect((after.block.get('o') as Block & { tie: Tie }).tie).toMatchObject({ at: 'over', word: 'third' })
    expect((after.block.get('i') as Block & { tie: Tie }).tie).toMatchObject({ text: 'c', at: 'below' })
  })

  it('has no picture behind the text in it: that is held by the line it lies at, and never goes down before words typed over it', () => {
    const picture = (more: Record<string, unknown>): Block => ({ id: 'i', r: 0, type: 'image', page: 'p', asset: 'ab12', x: 2000, y: 2000, w: 8000, h: 8000, ...more }) as Block
    const doc = note([...text, picture({ behind: true }), ink('p1', 10500, 4000, 800, 400)])
    const after = apply(doc, fastenOps(doc, grid(doc, GAP), ['i', 'p1'])).doc
    expect((after.block.get('p1') as Block & { tie: Tie }).tie.text).toBe('b')
    expect((after.block.get('i') as Block & { tie: Tie }).tie.text).toBe('a')
    expect(drawingsOf(after)('i')).toBe('i')
    // Close under the last line: in front it hangs below the paragraph, behind it goes by the paragraph's first line.
    expect(tieOf(picture({ y: 6200, h: 2000 }))).toMatchObject({ text: 'c', at: 'below' })
    expect(tieOf(picture({ y: 6200, h: 2000, behind: true }))).toMatchObject({ text: 'c', at: 'beside', char: 0 })
  })

  it('is told by how its pieces lay before they went with their words', () => {
    const doc = note([ink('p1', 0, 0), ink('p2', 0, 1500), ink('p3', 0, 4000)])
    const now = drawingsOf(doc)
    expect(now('p1')).toBe(now('p2'))
    expect(now('p3')).not.toBe(now('p1'))
    const then = drawingsOf(doc, new Map([['p3', 2500]]))
    expect(then('p3')).toBe(then('p1'))
  })
})

describe('text boxes', () => {
  const side = (y: number, x = 11000): Block[] => [frame('g', x, y, ['k'], 600, 4000), para('k', 'aside', 'g')]
  const boxTie = (doc: Doc, id: string): Tie | undefined => (doc.block.get(id) as Block & { tie?: Tie }).tie

  it('is by the line its first line is level with, and one that begins higher is never by it', () => {
    const doc = note([...text, ...side(2650)])
    const after = apply(doc, fastenOps(doc, grid(doc, GAP), ['f', 'g'])).doc
    expect(boxTie(after, 'g')).toMatchObject({ text: 'a', at: 'beside', char: 40 })
    expect(boxTie(after, 'f')).toBeUndefined()
  })

  it('two level with each other: the right one goes with the left one', () => {
    const doc = note([...side(2000), ...text])
    const after = apply(doc, fastenOps(doc, grid(doc, GAP), ['g', 'f'])).doc
    expect([boxTie(after, 'f'), boxTie(after, 'g')?.text]).toEqual([undefined, 'a'])
  })
})

describe('an older note, opened', () => {
  it('has its things fastened where they lie, which changes nothing in it that another device would hear of', () => {
    const doc = note([...text, ink('i', 5100, 1900, 900, 800), ink('j', 3000, 12000)])
    const held = withTies(doc, fastenOps(doc, grid(doc, GAP), ['f', 'i', 'j']))
    expect((held.block.get('i') as Block & { tie: Tie }).tie).toMatchObject({ word: 'fox' })
    expect(held.block.get('j')).toBe(doc.block.get('j'))
    expect(held.rev).toBe(doc.rev)
    expect(structureProblems(held)).toEqual([])
    expect(sameContent(held, doc)).toBe(false)
    expect(withTies(doc, [])).toBe(doc)
  })

  it('goes with its words from then on', () => {
    const doc = note([...text, ink('i', 5100, 1900, 900, 800)])
    const held = withTies(doc, fastenOps(doc, grid(doc, GAP), ['i']))
    const ops: Op[] = [{ op: 'add', block: para('n', 'new first line'), at: 0 }]
    const typed = apply(held, ops).doc
    expect(withPlaces(typed, fastenedPlaces(typed, grid(typed, GAP))).block.get('i')).toMatchObject({ x: 5100, y: 2500 })
  })
})

describe('a stroke drawn right after another', () => {
  /** Strokes drawn on that sheet one after another, 300 ms between them, each through (x, y) points: how many drawings they come to. */
  const drawings = (...strokes: number[][]): number[][] => {
    let doc = note(text)
    let last: LastStroke | undefined
    let count = 0
    strokes.forEach((points, i) => {
      const stroke: Stroke = { pts: points.flatMap((n, k) => (k % 2 === 1 ? [n, 128] : [n])), color: 'ink', width: 'm' }
      const placed = placeStroke(doc, 'p', stroke, { now: i * 500, last, newId: () => `k${count++}`, apart: (block) => marksOwnWord(doc, grid(doc, GAP), block, stroke) })
      doc = apply(doc, placed.ops).doc
      last = { block: placed.block, at: i * 500 + 200 }
    })
    return doc.block.list().flatMap((block) => (block.type === 'ink' ? [block.strokes.map((stroke) => stroke.pts.length / 3)] : []))
  }
  /** A ring round a box, begun at its top. */
  const ring = (x: number, y: number, w: number, h: number): number[] =>
    Array.from({ length: 25 }, (_, i) => (i / 24) * 2 * Math.PI).flatMap((turn) => [Math.round(x + w / 2 + (Math.sin(turn) * w) / 2), Math.round(y + h / 2 - (Math.cos(turn) * h) / 2)])
  // "fox", on the first line; "second" is on the third, 32 to 38 mm down; "dog" begins the second.
  const FOX = ring(5100, 1900, 900, 800)

  it('is a drawing of its own when it marks a word on another line', () => {
    expect(drawings(FOX, [2000, 3850, 2600, 3860, 3200, 3850])).toHaveLength(2)
    expect(drawings(FOX, ring(1950, 2500, 700, 800))).toHaveLength(2)
    expect(drawings([2000, 2560, 2600, 2560], [2000, 3160, 2600, 3160])).toHaveLength(2)
    // A ring round words of two lines, then one of a third.
    expect(drawings(ring(1900, 1900, 5000, 1400), [2000, 3850, 3200, 3850])).toHaveLength(2)
  })

  it('goes on from the last one on the same line, on one word or two', () => {
    expect(drawings(FOX, [5200, 2580, 5800, 2580])).toHaveLength(1)
    expect(drawings([5200, 2560, 5800, 2560], [5200, 2680, 5800, 2680])).toHaveLength(1)
    expect(drawings(FOX, ring(2800, 1900, 1200, 800))).toHaveLength(1)
  })

  it('goes on from a ring round words of several lines, drawn inside it', () => {
    expect(drawings(ring(1900, 1900, 5000, 2100), [2000, 3150, 2600, 3150])).toHaveLength(1)
  })

  it('goes on from the last one where it lies on no word: a note beside the text, an arrow to it and its head', () => {
    const letters = [0, 1, 2, 3].map((i) => [10200 + i * 300, 2100, 10300 + i * 300, 2400, 10400 + i * 300, 2100])
    expect(drawings(FOX, [6000, 2300, 8000, 2700, 10100, 2300], [9900, 2200, 10100, 2300, 9900, 2400], ...letters)).toHaveLength(1)
    // From the ring down to a word two lines below.
    expect(drawings(FOX, [5400, 2700, 4000, 3300, 2500, 3500])).toHaveLength(1)
  })

  it('never pulls handwriting written over the words apart, its dots and crossings too', () => {
    // Between the first line and the second, reaching into both, over short words: "it is", the dots last.
    const row = [
      [4000, 2450, 4000, 2800], [4200, 2350, 4200, 2800], [4600, 2500, 4600, 2800], [4900, 2500, 4800, 2600, 4950, 2700, 4800, 2800],
      [4100, 2480, 4350, 2480], [4000, 2360, 4010, 2360], [4600, 2380, 4610, 2380],
    ]
    expect(drawings(...row)).toHaveLength(1)
    expect(drawings(row[0]!, [4000, 2950, 4100, 3000, 4000, 2700, 4300, 2600])).toHaveLength(1)
  })
})
