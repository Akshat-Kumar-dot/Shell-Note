import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { cardSize, linesOnCard, type TextBlock } from '../../src/index.js'

const text = (md: string, role: TextBlock['role'] = 'p', indent = 0): Pick<TextBlock, 'role' | 'indent' | 'md'> => ({ md, role, indent }) as Pick<TextBlock, 'role' | 'indent' | 'md'>

describe('the lines of words on a card', () => {
  it('gives a short line its own length, from the edge of the words', () => {
    const { h, lines } = linesOnCard(text('Tea'), 6500)
    expect(lines).toHaveLength(1)
    expect(lines[0]!.x).toBe(0)
    expect(lines[0]!.w).toBeGreaterThan(200)
    expect(lines[0]!.w).toBeLessThan(1500)
    expect(lines[0]!.y).toBeLessThan(h)
  })

  it('wraps long words to more lines on a narrow card than on a wide one', () => {
    const words = 'a line of words long enough to run on to more lines than one of them, whatever the card'
    const [narrow, wide] = [linesOnCard(text(words), 3000), linesOnCard(text(words), 12000)]
    expect(narrow.lines.length).toBeGreaterThan(wide.lines.length)
    expect(narrow.h).toBeGreaterThan(wide.h)
  })

  it('sets items in from the edge, further for each step in, and makes a heading larger', () => {
    expect(linesOnCard(text('one', 'li'), 6500).lines[0]!.x).toBe(600)
    expect(linesOnCard(text('one', 'todo', 2), 6500).lines[0]!.x).toBe(1800)
    expect(linesOnCard(text('one', 'h1'), 6500).lines[0]!.w).toBeGreaterThan(linesOnCard(text('one'), 6500).lines[0]!.w)
    expect(linesOnCard(text('one', 'h1'), 6500).lines[0]!.line).toBeGreaterThan(linesOnCard(text('one'), 6500).lines[0]!.line)
  })

  it('counts an empty line, which is as tall as any and has no words', () => {
    const { lines } = linesOnCard(text('one\n\nthree'), 6500)
    expect(lines).toHaveLength(3)
    expect(lines[1]!.w).toBe(0)
  })

  it('keeps every line on the card and one under another, whatever the words, and a card as tall as its blocks', () => {
    const roles: TextBlock['role'][] = ['p', 'h1', 'h2', 'h3', 'li', 'oli', 'todo', 'quote']
    const block = fc.record({ md: fc.string({ maxLength: 200 }), role: fc.constantFrom(...roles), indent: fc.integer({ min: 0, max: 4 }) })
    fc.assert(
      fc.property(fc.array(block, { minLength: 1, maxLength: 5 }), fc.integer({ min: 1500, max: 20000 }), (blocks, width) => {
        let sum = 0
        for (const one of blocks) {
          const { h, lines } = linesOnCard(one, width)
          expect(lines.length).toBeGreaterThan(0)
          lines.forEach((line, i) => {
            expect(line.w).toBeGreaterThanOrEqual(0)
            // As far as the card's right edge at most, but for a card with hardly any room, whose words have a little all the same.
            expect(line.x + line.w).toBeLessThanOrEqual(Math.max(width - 770, line.x + 600))
            expect(line.y).toBeGreaterThan(i === 0 ? 0 : lines[i - 1]!.y)
            expect(line.y).toBeLessThan(h)
          })
          sum += h
        }
        const tall = cardSize(blocks.map((one, i) => ({ ...one, type: 'text', id: `t${i}`, r: 0, parent: 'f' })) as Parameters<typeof cardSize>[0], width, 0).h
        expect(Math.abs(tall - sum)).toBeLessThanOrEqual(1000)
      }),
      { numRuns: 300 },
    )
  })
})
