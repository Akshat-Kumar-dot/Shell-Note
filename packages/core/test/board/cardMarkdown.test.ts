// A card's words written as Markdown and read back: the same paragraphs, whatever they say.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, cardMarkdown, cardWords, cardWordsOps, createDoc, idTaken, newCardOps, newId, parseInline, serializeInline, type CardWords, type Doc, type Frame } from '../../src/index.js'

const text = (role: string, md: string, more: Record<string, unknown> = {}): CardWords => ({ type: 'text', role, indent: 0, md, ...more }) as CardWords

/** A canvas with one card that holds these words. */
function carded(words: readonly CardWords[]): { doc: Doc; card: Frame } {
  let doc = createDoc({ canvas: true })
  const ids = new Set<string>()
  const fresh = (): string => {
    const id = newId((candidate) => idTaken(doc, candidate) || ids.has(candidate))
    ids.add(id)
    return id
  }
  const id = fresh()
  doc = apply(doc, [newCardOps(doc.pages[0]!, { x: 0, y: 0, w: 6500, h: 2000 }, id, id)[0]!, ...cardWordsOps(id, words, fresh)]).doc
  return { doc, card: doc.block.get(id) as Frame }
}
const written = (words: readonly CardWords[], plain = false): string => {
  const { doc, card } = carded(words)
  return cardMarkdown(doc, card, plain)
}

describe('a card written as Markdown', () => {
  it('has its headings, lists, to-dos, quotes, tables, formulas and diagrams', () => {
    const words = [
      text('h1', 'Plan'),
      text('p', 'First, *this*\nthen that'),
      text('li', 'one'),
      text('li', 'inside', { indent: 1 }),
      text('todo', 'to do'),
      text('todo', 'done', { done: true }),
      text('oli', 'first\nstill first'),
      text('oli', 'second'),
      text('quote', 'said\ntwice'),
      { type: 'table', rows: [['Day', 'Rain'], ['Mon', '3']], head: true } as CardWords,
      { type: 'math', tex: 'E = mc^2' } as CardWords,
      { type: 'diagram', lang: 'mermaid', src: 'flowchart TD\n  A --> B' } as CardWords,
    ]
    expect(written(words)).toBe(
      '# Plan\n\nFirst, *this*\nthen that\n\n- one\n  - inside\n- [ ] to do\n- [x] done\n1. first\n   still first\n2. second\n\n> said\n> twice\n\n| Day | Rain |\n| --- | --- |\n| Mon | 3 |\n\n$$\nE = mc^2\n$$\n\n```mermaid\nflowchart TD\n  A --> B\n```',
    )
    expect(cardWords(written(words))).toEqual(words)
  })

  it('keeps words that look like a heading, a list or a table as words', () => {
    const words = [text('p', '# not a heading\n- not a list\n1. nor this\n> nor a quote\n---\n| a | b |\n$$x'), text('p', 'a | b\n--- | ---'), text('li', '[ ] not a to-do\n- nor a list in it'), text('h2', 'C #')]
    expect(cardWords(written(words))).toEqual(words.map((each) => ({ ...each, md: serializeInline(parseInline((each as { md: string }).md)) })))
  })

  it('leaves colours out for another program, and gives a table its header', () => {
    expect(written([text('p', '[red]{color=red} words')], true)).toBe('red words')
    const table = { type: 'table', rows: [['a', 'b'], ['c', 'd']] } as CardWords
    expect(written([table], true)).toBe('|  |  |\n| --- | --- |\n| a | b |\n| c | d |')
    expect(cardWords(written([table]))).toEqual([table])
  })

  it('reads back the same, whatever a card says', () => {
    const line = fc.array(fc.constantFrom('#', '##', '-', '*', '+', '1.', '2)', '>', '[ ]', '[x]', '---', '***', '|', '$$', '$x$', '```', '~~~', 'a', 'b c', '**d**', ' ', '\\', '_e_', ':--', '`f`'), { minLength: 1, maxLength: 5 }).map((parts) => parts.join(' ').trim())
    const lines = fc.array(line, { minLength: 1, maxLength: 3 })
    const block = fc.record({ role: fc.constantFrom('p', 'h1', 'h3', 'li', 'oli', 'todo', 'quote'), lines, indent: fc.integer({ min: 0, max: 8 }) }).map(({ role, lines: said, indent }) => {
      const heading = role.startsWith('h')
      const md = serializeInline(parseInline(heading ? said.join(' ') : said.join('\n')))
      return text(role, md, role === 'li' || role === 'oli' || role === 'todo' ? { indent } : {})
    })
    const settled = (words: CardWords): boolean => {
      // Only words the note itself keeps as they are, one line's ends trimmed, none of its lines empty.
      const md = (words as { md: string }).md
      // A line that goes on inside code goes on from the line before it instead.
      return md !== '' && !/`[^`]*\n[^`]*`/u.test(md) && md.split('\n').every((one) => one !== '' && one === one.trim()) && serializeInline(parseInline(md)) === md
    }
    fc.assert(
      fc.property(fc.array(block.filter(settled), { minLength: 1, maxLength: 5 }), (words) => {
        expect(cardWords(written(words))).toEqual(words)
      }),
      { numRuns: 3000 },
    )
  })
})
