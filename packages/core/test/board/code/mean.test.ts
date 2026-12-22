// The third phase: what the tree means. A chart written in any of the ways Mermaid has is the chart it says.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { problemWords, readCode, wordsOf } from '../../../src/board/code/mean.js'
import { BRACKETS, MAX_CHART_NODES, MAX_LINKS, NodeShape, readFlowchart, type Chart, type ChartLink, type ChartNode } from '../../../src/index.js'

const chart = (src: string): Chart => {
  const { chart: read, problems } = readCode(src)
  expect(problems, src).toEqual([])
  return read
}

describe('the chart a flowchart means', () => {
  it('has each step once, with the last shape and words the code gives it', () => {
    expect(chart('A --> B\nA[First]\nB{Second?}\nB').nodes).toEqual([
      { key: 'A', shape: 'box', md: 'First' },
      { key: 'B', shape: 'diamond', md: 'Second?' },
    ])
    expect(chart('A[Words] --> A2\nA(  )').nodes[0]).toEqual({ key: 'A', shape: 'round', md: 'Words' })
  })

  it('shows a step by its name when nothing gives it words, and with none when quotes say so', () => {
    expect(chart('A').nodes[0]!.md).toBe('A')
    expect(chart('A[]').nodes[0]!.md).toBe('A')
    expect(chart('A[""]').nodes[0]!.md).toBe('')
    expect(chart('A[" "]').nodes[0]!.md).toBe('')
  })

  it('leaves words in quotes as they are written', () => {
    expect(chart('A["x -- y"]').nodes[0]!.md).toBe('x -- y')
    expect(chart('A["f(x) --|7| [y]"] --> B').nodes[0]!.md).toBe('f(x) --|7| [y]')
  })

  it('has one link a pair, none from a step to itself, and says so', () => {
    const read = chart('A --> B\nA -->|again| B\nB --> A\nA --> A')
    expect(read.links).toEqual([{ from: 'A', to: 'B' }, { from: 'B', to: 'A' }])
    expect(read.left).toHaveLength(2)
  })

  it('makes a link both ways two, and one backwards one', () => {
    expect(chart('A <-->|so| B').links).toEqual([{ from: 'A', to: 'B', label: 'so' }, { from: 'B', to: 'A', label: 'so' }])
    expect(chart('A <-- B').links).toEqual([{ from: 'B', to: 'A' }])
  })

  it('says what a board does not keep, once each', () => {
    expect(chart('subgraph X\nA:::warm --o B\nend\nsubgraph Y\nend\nclassDef warm fill:#fff\nclick A "x"\nA ~~~ C').left).toHaveLength(5)
    expect(chart('A --> B').left).toEqual([])
  })
})

describe('what does not read', () => {
  it('is said in order, and the rest is read', () => {
    const { chart: read, problems } = readCode('flowchart TD\nA --> B\nC -->\nD --> E\nF G')
    expect(read.nodes.map((node) => node.key)).toEqual(['A', 'B', 'D', 'E'])
    expect(problems.map((each) => each.line)).toEqual([3, 5])
    expect(problemWords(problems[0]!)).toBe('Line 3 of the flowchart does not read: a link leads nowhere. Write a step as A[words] and a link as A --> B, or A -->|yes| B with words on it.')
  })

  it('of the whole chart is one sentence', () => {
    for (const src of ['', '  \n%% only this', 'sequenceDiagram\nA->>B: hi', 'flowchart TD', `flowchart TD\n${Array.from({ length: MAX_CHART_NODES + 1 }, (_, i) => `n${i}`).join('\n')}`, `A --> ${Array.from({ length: MAX_LINKS + 1 }, (_, i) => `b${i}`).join(' & ')}`]) {
      const { problems } = readCode(src)
      expect(problems, src.slice(0, 40)).toHaveLength(1)
      expect(problems[0]!.whole, src.slice(0, 40)).toBe(true)
      expect(() => readFlowchart(src)).toThrow(problemWords(problems[0]!))
    }
  })

  it('is never a step called as a kind of diagram is', () => {
    expect(chart('block --> timeline').nodes).toHaveLength(2)
    expect(chart('pie[Bake it]').nodes).toHaveLength(1)
  })
})

describe('words', () => {
  it('lose the marks a board does not draw, and never what is written', () => {
    expect(wordsOf('a<br/>b')).toBe('a b')
    expect(wordsOf('<b>Big</b> &lt; 3 #quot;x#quot;')).toBe('Big < 3 "x"')
    expect(wordsOf('1 < 2 and 3 > 2')).toBe('1 < 2 and 3 > 2')
    expect(wordsOf('fa:fa-car Car')).toBe('Car')
  })
})

/** A chart written out, each statement in one of the ways Mermaid has for it, chosen by `pick`. */
function written(nodes: readonly ChartNode[], links: readonly ChartLink[], pick: () => number): string {
  const choose = <T>(...from: T[]): T => from[pick() % from.length]!
  const arrow = ({ label, line, head }: ChartLink): string => {
    const [dash, start, end] = line === 'dotted' ? ['-.-', '-.', '.-'] : line === 'thick' ? ['==', '==', '=='] : ['--', '--', '--']
    const tip = head === 'none' ? (line === 'dotted' ? '' : line === 'thick' ? '=' : '-') : '>'
    if (label === undefined) return choose(`${dash}${tip}`, line === undefined ? `---${tip}` : `${dash}${tip}`)
    return choose(`${dash}${tip}|${label}|`, `${dash}${tip}|"${label}"|`, `${start} ${label} ${end}${tip}`, `${start} "${label}" ${end}${tip}`)
  }
  const own = nodes.map(({ key, shape, md }) => {
    const [open, close] = BRACKETS[shape]
    const quoted = `"${md.replace(/"/gu, '#quot;')}"`
    return `${key}${open}${/^[\p{L}\p{N} .,?!-]*[\p{L}\p{N}.,?!]$/u.test(md) ? choose(md, quoted, ` ${md} `) : quoted}${close}`
  })
  const lines = [...own]
  for (const [i, each] of links.entries()) {
    const before = lines.at(-1)
    // On from the last link when it led here: A --> B --> C.
    if (i > 0 && links[i - 1]!.to === each.from && pick() % 2 === 0) lines[lines.length - 1] = `${before} ${arrow(each)} ${each.to}`
    else lines.push(`${each.from}${choose(' ', '  ')}${arrow(each)} ${each.to}`)
  }
  const [between, around] = choose(['\n', '  '], ['\r\n', ''], ['\n\n', '\t'], ['; ', ''])
  return [choose('flowchart TD', 'graph TB', 'flowchart TD;'), ...lines].map((line) => `${around}${line}`).join(between)
}

describe('any chart', () => {
  const key = fc.constantFrom('A', 'B', 'C', 'D', 'step-1', 'v1.2', 'ending', 'o', 'x', '開始', 's_2', '7')
  const word = fc.constantFrom('Hard', 'Force (F)', 'a; b', 'yes / no', 'x -- y', 'say "hi"', 'todo [ ] it', '開始 ✅', 'end', 'Passed?', '100 %', '')
  const node = fc.record({ key, shape: fc.constantFrom(...NodeShape.options), md: word })
  const nodes = fc.uniqueArray(node, { minLength: 1, maxLength: 7, selector: (each) => each.key })
  const link = fc.record({ from: fc.nat(6), to: fc.nat(6), label: fc.option(fc.constantFrom('yes', 'no way', '7', 'a, b'), { nil: undefined }), line: fc.constantFrom(undefined, 'dotted' as const, 'thick' as const), none: fc.boolean() })

  it('written in any of these ways reads as itself', () => {
    fc.assert(
      fc.property(nodes, fc.array(link, { maxLength: 8 }), fc.infiniteStream(fc.nat(99)), (made, joins, picks) => {
        const seen = new Set<string>()
        const links = joins.flatMap(({ from, to, label, line, none }): ChartLink[] => {
          const [a, b] = [made[from % made.length]!.key, made[to % made.length]!.key]
          if (a === b || seen.has(`${a}>${b}`)) return []
          seen.add(`${a}>${b}`)
          return [{ from: a, to: b, ...(label === undefined ? {} : { label }), ...(line === undefined ? {} : { line }), ...(none ? { head: 'none' as const } : {}) }]
        })
        const src = written(made, links, () => picks.next().value as number)
        const { chart: read, problems } = readCode(src)
        expect(problems, src).toEqual([])
        expect(read, src).toEqual({ flow: 'down', nodes: made, links, left: [] })
      }),
      { numRuns: 3000 },
    )
  })
})
