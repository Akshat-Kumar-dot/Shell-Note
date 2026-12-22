// What an assistant and the AI read of what is fastened to words: each thing under the block it belongs to, with the
// word it is over or the line it is beside; and an export has it there, its lists numbered on past it.
import { describe, expect, it } from 'vitest'
import { blockDetail, blocksList, linearise, outline, readBlocks, readingOrder, SCHEMA_VERSION, toMarkdown, validateDoc, type Block, type Doc, type Tie } from '../../src/index.js'
import { spotIn, spotNear } from '../../src/note/place.js'

const para = (id: string, md: string, parent = 'f', role = 'p'): Block => ({ id, r: 0, type: 'text', parent, role, indent: 0, md }) as Block
const frame = (id: string, x: number, y: number, kids: string[], tie?: Tie): Block => ({ id, r: 0, type: 'frame', page: 'p', x, y, w: 8000, h: 3000, kids, ...(tie ? { tie } : {}) }) as Block
const ink = (id: string, y: number, tie?: Tie, text?: string): Block =>
  ({ id, r: 0, type: 'ink', page: 'p', x: 12000, y, w: 1000, h: 500, strokes: [{ pts: [0, 0, 128, 1000, 500, 128], color: 'ink', width: 'm' }], ...(text ? { text } : {}), ...(tie ? { tie } : {}) }) as Block
const note = (...blocks: Block[]): Doc =>
  validateDoc({
    v: SCHEMA_VERSION, id: 'doc', title: 'Meeting', rev: 1, pages: ['p'],
    page: { p: { id: 'p', w: 21000, h: 29700, bg: 'blank', long: true, free: blocks.filter((block) => 'page' in block).map((block) => block.id) } },
    block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: {}, rules: [],
  })

const doc = note(
  frame('f', 2000, 2000, ['a', 'b', 'c']),
  para('a', 'Meet the team on Thursday at noon'),
  para('b', 'Bring the "plan".', 'f', 'oli'),
  para('c', 'And tea.', 'f', 'oli'),
  // Put down in another order than they are read in.
  ink('loose', 20000),
  ink('low', 6000, { text: 'b', at: 'below', dx: 10000, dy: 500 }),
  frame('g', 12000, 2500, ['s'], { text: 'b', at: 'beside', char: 0, word: 'Bring', dx: 10000, dy: 0 }),
  para('s', 'By Monday', 'g'),
  ink('mark', 2600, { text: 's', at: 'over', char: 3, word: 'Monday', dx: 0, dy: 0 }),
  ink('ring', 1900, { text: 'a', at: 'over', char: 17, word: 'Thursday', dx: -100, dy: -100 }, 'circle'),
  ink('tick', 3100, { text: 'b', at: 'over', char: 10, word: '"plan".', dx: 0, dy: 0 }),
)

describe('what is fastened to words, as it is read', () => {
  it('comes right after the block it is fastened to, a text box with what is fastened to its own words', () => {
    const order = ['f', 'a', 'ring', 'b', 'g', 's', 'mark', 'tick', 'low', 'c', 'loose']
    expect(linearise(doc).map(({ block }) => block.id)).toEqual(order)
    expect([...readingOrder(doc)].map(({ block }) => block.id)).toEqual(order)
  })

  it('is said in the outline, under that block', () => {
    expect(outline(doc)).toBe(
      [
        'Meeting',
        'page 1/1 p',
        'f frame',
        '  a p Meet the team on Thursday at noon',
        '    ring ink "circle" over "Thursday"',
        '  b oli Bring the "plan".',
        '    g frame beside the line of "Bring"',
        '      s p By Monday',
        '        mark ink (1 stroke) over "Monday"',
        '    tick ink (1 stroke) over "\'plan\'."',
        '    low ink (1 stroke) below it',
        '  c oli And tea.',
        'loose ink (1 stroke)',
      ].join('\n'),
    )
  })

  it('is said of a block read in full, by the block’s id', () => {
    expect(readBlocks(doc, ['ring', 'low', 'loose'])).toBe('ring ink 1 stroke, over "Thursday" in a\ncircle\n\nlow ink 1 stroke (not read), below b\n\nloose ink 1 stroke (not read)')
    expect(blockDetail(doc, 'g')).toContain('beside the line of "Bring" in b')
  })

  it('is in the list the app’s AI works from', () => {
    const lines = blocksList(doc).split('\n')
    expect(lines).toContainEqual(expect.stringMatching(/^ {6}ring · handwriting, 1 stroke · read as "circle" · over "Thursday" · at /u))
    expect(lines.map((line) => line.trim().split(' ')[0])).toEqual(['note', 'page', 'f', 'a', 'ring', 'b', 'g', 's', 'mark', 'tick', 'low', 'c', 'loose'])
  })

  it('is exported there, and does not end the list it stands in', () => {
    const picture = { id: 'i', r: 0, type: 'math', page: 'p', x: 12000, y: 3000, w: 1000, h: 500, tex: 'E = mc^2', tie: { text: 'b', at: 'beside', char: 0, word: 'Bring', dx: 0, dy: 0 } } as Block
    const { markdown } = toMarkdown(note(frame('f', 2000, 2000, ['a', 'b', 'c']), para('a', 'Meet'), para('b', 'Bring', 'f', 'oli'), para('c', 'Tea', 'f', 'oli'), picture))
    expect(markdown).toMatch(/1\. Bring\n\n\$\$\s*E = mc\^2\s*\$\$\n\n2\. Tea/u)
  })
})

describe('a place found for a block on an endless sheet', () => {
  const size = { w: 4000, h: 2000 }
  it('is as far down as the block it goes by, past where the first A4 page would end', () => {
    const others = [{ x: 2000, y: 2000, w: 8000, h: 60000 }]
    expect(spotNear(doc, 'p', { x: 2000, y: 45000, w: 8000, h: 600 }, 'beside', size, others)).toEqual({ x: 10300, y: 45000 })
    expect(spotNear(doc, 'p', { x: 2000, y: 61400, w: 8000, h: 600 }, 'below', size, others)).toEqual({ x: 2000, y: 62300 })
  })

  it('at the bottom is right under everything on the sheet', () => {
    expect(spotIn(doc, 'p', 'bottom left', size, [{ x: 2000, y: 2000, w: 17000, h: 60000 }])).toEqual({ x: 2000, y: 62300 })
  })
})
