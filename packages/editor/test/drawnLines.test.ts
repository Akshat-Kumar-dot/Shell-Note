// A paragraph's lines from the boxes the browser gives its words (drawnLines.ts): what a long note's pages are cut by
// when it prints. The boxes come from the browser; here they are made up, in pixels.
import { describe, expect, it } from 'vitest'
import { linesOfBoxes, type Span } from '../src/drawnLines.js'

describe("a paragraph's lines", () => {
  it('are one line where the words lie level, a bold word or a smaller one beside the rest', () => {
    expect(linesOfBoxes([{ top: 2, bottom: 20 }, { top: 4, bottom: 18 }, { top: 2, bottom: 20 }], 0, 22)).toEqual([{ top: 0, bottom: 22 }])
  })

  it('meet halfway between two lines of words, and run from the top of the words to their foot', () => {
    const boxes = [
      { top: 2, bottom: 18 },
      { top: 26, bottom: 42 },
      { top: 50, bottom: 66 },
    ]
    expect(linesOfBoxes(boxes, 0, 68)).toEqual([
      { top: 0, bottom: 22 },
      { top: 22, bottom: 46 },
      { top: 46, bottom: 68 },
    ])
  })

  it('are told apart where a heading set tight makes the boxes of two lines overlap a little', () => {
    expect(linesOfBoxes([{ top: 0, bottom: 26 }, { top: 24, bottom: 50 }], 1, 49)).toEqual([
      { top: 1, bottom: 25 },
      { top: 25, bottom: 49 },
    ])
  })

  it('keep a raised or lowered word, and a larger one, on its line', () => {
    const lines = linesOfBoxes(
      [
        { top: 10, bottom: 30 },
        { top: 6, bottom: 20 },
        { top: 20, bottom: 32 },
        { top: 4, bottom: 34 },
        { top: 40, bottom: 60 },
      ],
      4,
      62,
    )
    expect(lines).toHaveLength(2)
    expect(lines[0]).toEqual({ top: 4, bottom: 37 })
  })

  it('come in any order, and an empty box is no line', () => {
    expect(linesOfBoxes([{ top: 26, bottom: 42 }, { top: 30, bottom: 30 }, { top: 2, bottom: 18 }], 0, 44)).toEqual([
      { top: 0, bottom: 22 },
      { top: 22, bottom: 44 },
    ])
  })

  it('are one line from top to foot when there are no words to box', () => {
    expect(linesOfBoxes([], 5, 25)).toEqual([{ top: 5, bottom: 25 }])
  })

  it('are as many as the lines drawn, cover the paragraph from top to foot, and hold each line of words', () => {
    // Lines of words one below another, of their own heights, a little apart or a little overlapping; each line's
    // words in boxes of their own, each over most of the line's height, given in any order. Made at random, the same
    // each run.
    let seed = 20261206
    const random = (): number => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const between = (low: number, high: number): number => low + Math.floor(random() * (high - low + 1))
    for (let run = 0; run < 2000; run++) {
      let y = between(0, 40)
      const rows: Span[] = []
      const boxes: Span[] = []
      for (let n = between(1, 12); n > 0; n--) {
        const height = between(10, 60)
        const row = { top: y, bottom: y + height }
        rows.push(row)
        for (let words = between(1, 5); words > 0; words--) boxes.push({ top: row.top + random() * 0.1 * height, bottom: row.bottom - random() * 0.1 * height })
        y = row.bottom + between(-2, 12)
      }
      const top = rows[0]!.top - 1
      const bottom = rows.at(-1)!.bottom + 1
      // Shuffled, as the browser gives the boxes of words in marks of their own after the rest.
      const given = boxes.map((box) => ({ box, key: random() })).sort((a, b) => a.key - b.key).map(({ box }) => box)
      const lines = linesOfBoxes(given, top, bottom)
      expect(lines).toHaveLength(rows.length)
      expect(lines[0]!.top).toBe(top)
      expect(lines.at(-1)!.bottom).toBe(bottom)
      lines.forEach((found, i) => {
        if (i > 0) expect(found.top).toBe(lines[i - 1]!.bottom)
        // The middle of each line of words lies in its line.
        const middle = (rows[i]!.top + rows[i]!.bottom) / 2
        expect(found.top).toBeLessThan(middle)
        expect(found.bottom).toBeGreaterThan(middle)
      })
    }
  })
})
