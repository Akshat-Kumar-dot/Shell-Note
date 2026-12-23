// A card's Markdown read into its paragraphs, line by line.
import { describe, expect, it } from 'vitest'
import { cardTextOps } from '../../src/index.js'
import { Namer } from '../arbitraries.js'
import { CANVAS } from '../fixtures/index.js'

function read(markdown: string): unknown[] {
  const namer = new Namer()
  return cardTextOps('f1', markdown, () => namer.id(CANVAS)).map((op) => {
    if (op.op !== 'add') throw new Error('only blocks are added')
    return Object.fromEntries(Object.entries(op.block).filter(([field]) => !['id', 'r', 'parent'].includes(field)))
  })
}
const p = (md: string) => ({ type: 'text', role: 'p', indent: 0, md })

describe('a card read from Markdown', () => {
  it('has a line for a line, and a paragraph for a gap', () => {
    expect(read('one\ntwo\n\nthree')).toEqual([p('one\ntwo'), p('three')])
    expect(read('one\r\ntwo')).toEqual([p('one\ntwo')])
    expect(read('')).toEqual([p('')])
    expect(read('  \n\n ')).toEqual([p('')])
  })

  it('knows headings, lists, to-dos and quotes with nothing between them', () => {
    expect(read('# Plan\nfirst\n- a\n  - b\n\t\t- c\n1. one\n2) two\n- [ ] to do\n- [x] done\n> said\n> twice\n#### Deep ##\n#notaheading')).toEqual([
      { type: 'text', role: 'h1', indent: 0, md: 'Plan' },
      p('first'),
      { type: 'text', role: 'li', indent: 0, md: 'a' },
      { type: 'text', role: 'li', indent: 1, md: 'b' },
      { type: 'text', role: 'li', indent: 2, md: 'c' },
      { type: 'text', role: 'oli', indent: 0, md: 'one' },
      { type: 'text', role: 'oli', indent: 0, md: 'two' },
      { type: 'text', role: 'todo', indent: 0, md: 'to do' },
      { type: 'text', role: 'todo', indent: 0, md: 'done', done: true },
      { type: 'text', role: 'quote', indent: 0, md: 'said\ntwice' },
      { type: 'text', role: 'h3', indent: 0, md: 'Deep' },
      p('#notaheading'),
    ])
  })

  it('knows tables, formulas and diagrams, and keeps code as code', () => {
    expect(read('| a | b |\n| --- | --- |\n| 1 | 2 |')).toEqual([{ type: 'table', rows: [['a', 'b'], ['1', '2']], head: true }])
    expect(read('$$x^2$$\n$$\ny\n$$')).toEqual([{ type: 'math', tex: 'x^2' }, { type: 'math', tex: 'y' }])
    expect(read('```mermaid\npie\n  "a" : 1\n```\nafter')).toEqual([{ type: 'diagram', lang: 'mermaid', src: 'pie\n  "a" : 1' }, p('after')])
    expect(read('```js\nlet a = `b`\n\n  c()\n```')).toEqual([p('`` let a = `b` ``\n\n`  c()`')])
    expect(read('---\n***')).toEqual([p('')])
    // Not closed: all of it, to the end.
    expect(read('```\nopen')).toEqual([p('`open`')])
    expect(read('$$\nopen')).toEqual([{ type: 'math', tex: 'open' }])
  })

  it('keeps the words of any text, in time that grows with its length', () => {
    const signs = ['#', '-', '*', '>', '`', '```\n', '$$', '|', '[ ]', '1.', '~~~\n', '\t', '\n', '\n\n', 'word', ' ', '\\', '&', '<b>']
    let seed = 7
    const next = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648)
    for (let i = 0; i < 400; i++) {
      const said = Array.from({ length: 30 }, () => signs[next() % signs.length]!).join('')
      const words = said.split('word').length - 1
      expect(JSON.stringify(read(said)).split('word').length - 1, JSON.stringify(said)).toBe(words)
    }
    const from = performance.now()
    read('- [ '.repeat(50_000))
    read('`'.repeat(100_000))
    read('> a\n'.repeat(20_000))
    expect(performance.now() - from).toBeLessThan(3000)
  })
})
