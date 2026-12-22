// A chart written out as code, and read back as itself, whatever its words hold.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { readCode } from '../../../src/board/code/mean.js'
import { chartOf, linkText, stepNames, stepText, writeCode } from '../../../src/board/code/write.js'
import { NodeShape, type ChartLink, type ChartNode } from '../../../src/index.js'

const step = (key: string, md: string, shape: NodeShape = 'box'): ChartNode => ({ key, shape, md })

describe('a chart written as code', () => {
  it('is as a person writes it', () => {
    const nodes = [step('A', 'Hard'), step('B', 'Round', 'round'), step('C', 'Decision', 'diamond'), step('D', 'Result 1'), step('E', 'Result 2'), step('F', 'F')]
    const links: ChartLink[] = [{ from: 'A', to: 'B', label: 'Text' }, { from: 'B', to: 'C' }, { from: 'C', to: 'D', label: 'One' }, { from: 'C', to: 'E', label: 'Two', line: 'dotted' }]
    expect(writeCode({ flow: 'down', nodes, links })).toBe(
      ['flowchart TD', '  A[Hard] -->|Text| B(Round)', '  B --> C{Decision}', '  C -->|One| D[Result 1]', '  C -.->|Two| E[Result 2]', '  F'].join('\n'),
    )
    expect(writeCode({ flow: 'right', nodes: [], links: [] })).toBe('flowchart LR')
  })

  it('has quotes only where words need them', () => {
    expect(stepText(step('A', 'Passed? Yes, 100 %!'))).toBe('A[Passed? Yes, 100 %!]')
    expect(stepText(step('A', 'Force (F)'))).toBe('A["Force (F)"]')
    expect(stepText(step('A', 'the end'))).toBe('A["the end"]')
    expect(stepText(step('A', ''))).toBe('A[" "]')
    expect(stepText(step('A', '**bold** words'))).toBe('A["`**bold** words`"]')
    expect(stepText(step('A', 'A', 'diamond'))).toBe('A{A}')
    expect(linkText({ label: 'yes' })).toBe('-->|yes|')
    expect(linkText({ label: 'a | b', head: 'none', line: 'thick' })).toBe('===|"a | b"|')
  })

  it('keeps what looks like a mark of Mermaid as it stands', () => {
    for (const md of ['say "hi"', '&lt; is <', '#quot;', '#35;', '&amp;amp;', '<b>x</b>', 'a <br/> b', 'fa:fa-car', '`code`', '``', '`', 'a--b', '-->', '1 < 2', '%% no', '; ]', '\\]', '🙂', 'x]:::warm', '@{ a }', '&', '|'])
      expect(readCode(`flowchart TD\n${stepText(step('A', md))} ${linkText({ label: md })} B`), md).toMatchObject({ problems: [], chart: { nodes: [{ key: 'A', md }, { key: 'B' }], links: [{ label: md }] } })
  })
})

describe('the names of steps in the code', () => {
  it('are their own, and s1, s2… for the others', () => {
    expect([...stepNames([{ id: 'a' }, { id: 'b', name: 's1' }, { id: 'c', name: 'A' }, { id: 'd', name: 'A' }, { id: 'e' }]).values()]).toEqual(['s2', 's1', 'A', 's3', 's4'])
  })

  it('name the links as well', () => {
    const nodes = [{ id: 'a', shape: 'box' as const, md: ' One  two ', to: [{ node: 'b', label: 'x' }, { node: 'gone' }] }, { id: 'b', shape: 'pill' as const, md: 'Two' }]
    expect(chartOf(nodes, 'up', stepNames(nodes))).toEqual({ flow: 'up', nodes: [step('s1', 'One two'), step('s2', 'Two', 'pill')], links: [{ from: 's1', to: 's2', label: 'x' }] })
  })
})

describe('any chart', () => {
  const key = fc.constantFrom('A', 'B', 'C', 'step-1', 'v1.2', 'end', 'style', 'click', 'graph', 'direction', 'o', 'x', '開始', 's_2', '7', 'subgraph')
  const words = fc.oneof(fc.constantFrom('A', 'end', 'Hard', 'Force (F)', '**bold**', '$x^2$', 'a_b_c', '[link](https://example.com)', '`c`'), fc.string({ unit: fc.constantFrom(...'ab1 #&;"<>/()[]{}|\\`*_-=.%:~@fa'.split(''), 'quot;', '&lt;', '--', '開', '🙂', '<br>', 'fa:fa-x'), maxLength: 14 })).map((text) => text.replace(/\s+/gu, ' ').trim())
  const nodes = fc.uniqueArray(fc.record({ key, shape: fc.constantFrom(...NodeShape.options), md: words }), { minLength: 1, maxLength: 8, selector: (each) => each.key })
  const join = fc.record({ from: fc.nat(7), to: fc.nat(7), label: fc.option(words.filter((text) => text !== ''), { nil: undefined }), line: fc.constantFrom(undefined, 'dotted' as const, 'thick' as const), head: fc.constantFrom(undefined, 'none' as const) })
  const byKey = (a: { key: string }, b: { key: string }): number => (a.key < b.key ? -1 : 1)

  it('reads back as itself, the links of each step in their order', () => {
    fc.assert(
      fc.property(nodes, fc.array(join, { maxLength: 10 }), fc.constantFrom('down' as const, 'right' as const, 'up' as const, 'left' as const), (made, joins, flow) => {
        const seen = new Set<string>()
        const links = joins.flatMap(({ from, to, label, line, head }): ChartLink[] => {
          const [a, b] = [made[from % made.length]!.key, made[to % made.length]!.key]
          if (a === b || seen.has(`${a}>${b}`)) return []
          seen.add(`${a}>${b}`)
          return [{ from: a, to: b, ...(label === undefined ? {} : { label }), ...(line === undefined ? {} : { line }), ...(head === undefined ? {} : { head }) }]
        })
        const src = writeCode({ flow, nodes: made, links })
        const { chart, problems } = readCode(src)
        expect(problems, src).toEqual([])
        expect(chart.flow).toBe(flow)
        expect([...chart.nodes].sort(byKey), src).toEqual([...made].sort(byKey))
        for (const { key: from } of made) expect(chart.links.filter((link) => link.from === from), src).toEqual(links.filter((link) => link.from === from))
        expect(chart.left).toEqual([])
      }),
      { numRuns: 4000 },
    )
  })
})
