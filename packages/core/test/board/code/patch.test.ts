// A change made on the board, carried into the code: what is untrue is written again where it stands, what is new comes
// at the end, and nothing else in the text moves.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { CodeChart, CodeLink, CodeNode } from '../../../src/board/code/change.js'
import { readCode } from '../../../src/board/code/mean.js'
import { readOwn, writeOwn } from '../../../src/board/code/own.js'
import { patchCode, patchOwn, sameChart, turnCode } from '../../../src/board/code/patch.js'
import { linkText, stepText } from '../../../src/board/code/write.js'
import { NodeShape } from '../../../src/index.js'

/** The code after the board was changed from what the code means. */
function patched(src: string, change: (chart: { nodes: CodeNode[]; links: CodeLink[] }) => void): string {
  const { chart, problems } = readCode(src, { empty: true })
  expect(problems).toEqual([])
  const next = { nodes: chart.nodes.map((node) => ({ ...node })), links: chart.links.map((link) => ({ ...link })) }
  change(next)
  const after: CodeChart = { flow: chart.flow, ...next }
  const out = patchCode(src, chart, after)
  const back = readCode(out, { empty: true })
  expect(back.problems, out).toEqual([])
  expect(sameChart(back.chart, after), out).toBe(true)
  return out
}
const node = (chart: { nodes: CodeNode[] }, key: string): CodeNode => chart.nodes.find((each) => each.key === key)!
const without = <T extends { from: string; to: string }>(links: T[], from: string, to: string): T[] => links.filter((link) => link.from !== from || link.to !== to)

describe('a change on the board, in Mermaid', () => {
  const SRC = '%% the plan\nflowchart TD\n    A[Hard] -->|Text| B(Round)\n    %% why\n\n    B --> C{Decision}\n    C -->|One| D[Result 1]\n    C -->|Two| E[Result 2]\n'

  it('is no change when nothing changed', () => {
    expect(patched(SRC, () => undefined)).toBe(SRC)
  })

  it('writes the words of a step where they stand', () => {
    expect(patched(SRC, (chart) => void (node(chart, 'B').md = 'Rounder'))).toBe(SRC.replace('B(Round)', 'B(Rounder)'))
    expect(patched(SRC, (chart) => void (node(chart, 'C').shape = 'hexagon'))).toBe(SRC.replace('C{Decision}', 'C{{Decision}}'))
    expect(patched('graph LR\nA --> B\nB --> C', (chart) => void (node(chart, 'B').md = 'Two'))).toBe('graph LR\nA --> B[Two]\nB --> C')
    // The last place that says its words says them; a class stays.
    expect(patched('graph LR\nA[a] --> B\nA[b]:::red --> C', (chart) => void (node(chart, 'A').md = 'c'))).toBe('graph LR\nA[a] --> B\nA[c]:::red --> C')
  })

  it('writes a link where it stands', () => {
    expect(patched(SRC, (chart) => void (chart.links[2]!.label = 'Yes'))).toBe(SRC.replace('|One|', '|Yes|'))
    expect(patched(SRC, (chart) => void (chart.links[1]!.line = 'dotted'))).toBe(SRC.replace('B --> C', 'B -.-> C'))
    expect(patched('graph LR\nA -- old words --> B', (chart) => void delete chart.links[0]!.label)).toBe('graph LR\nA --> B')
  })

  it('takes out a link, its steps still said', () => {
    expect(patched(SRC, (chart) => void (chart.links = without(chart.links, 'A', 'B')))).toBe(SRC.replace('A[Hard] -->|Text| B(Round)', 'A[Hard]\n    B(Round)'))
    expect(patched('graph LR\nA --> B --> C', (chart) => void (chart.links = without(chart.links, 'A', 'B')))).toBe('graph LR\nA\nB --> C')
    expect(patched('graph LR\nA --> B --> C', (chart) => void (chart.links = without(chart.links, 'B', 'C')))).toBe('graph LR\nA --> B\nC')
    expect(patched('graph LR\nA --> B\nB --> A', (chart) => void (chart.links = without(chart.links, 'B', 'A')))).toBe('graph LR\nA --> B')
    expect(patched('graph LR; A --> B; B --> C', (chart) => void (chart.links = without(chart.links, 'B', 'C')))).toBe('graph LR; A --> B; C')
  })

  it('takes out a step and its links', () => {
    const gone = (key: string) => (chart: { nodes: CodeNode[]; links: CodeLink[] }): void => {
      chart.nodes = chart.nodes.filter((each) => each.key !== key)
      chart.links = chart.links.filter((link) => link.from !== key && link.to !== key)
    }
    expect(patched(SRC, gone('E'))).toBe(SRC.replace('    C -->|Two| E[Result 2]\n', ''))
    expect(patched(SRC, gone('B'))).toBe(SRC.replace('A[Hard] -->|Text| B(Round)', 'A[Hard]').replace('B --> C{Decision}', 'C{Decision}'))
    expect(patched('graph LR\nA --> B & C --> D', gone('B'))).toBe('graph LR\nA --> C --> D')
    expect(patched('graph LR\nA', gone('A'))).toBe('graph LR')
  })

  it('writes what is new after the rest, as the rest is written', () => {
    const more = (chart: { nodes: CodeNode[]; links: CodeLink[] }): void => {
      chart.nodes.push({ key: 's1', shape: 'round', md: 'New one' })
      chart.links.push({ from: 'E', to: 's1', label: 'then' })
    }
    expect(patched(SRC, more)).toBe(`${SRC.trimEnd()}\n    E -->|then| s1(New one)\n`)
    expect(patched(SRC.replaceAll('\n', '\r\n'), more)).toBe(`${SRC.trimEnd()}\n    E -->|then| s1(New one)\n`.replaceAll('\n', '\r\n'))
    expect(patched('graph LR\nA', (chart) => void chart.nodes.push({ key: 's1', shape: 'box', md: '' }))).toBe('graph LR\nA\ns1[" "]')
    // Not inside a group it is no part of, nor after the styles.
    expect(patched('graph LR\nsubgraph One\n  A --> B\nend\nstyle A fill:#fff', (chart) => void chart.links.push({ from: 'B', to: 'A' }))).toBe('graph LR\nsubgraph One\n  A --> B\nend\n  B --> A\nstyle A fill:#fff')
  })

  it('changes a link one arrow makes among several', () => {
    expect(patched('graph LR\nA --> B & C', (chart) => void (chart.links[1]!.label = 'x'))).toBe('graph LR\nA --> B\nA -->|x| C')
    expect(patched('graph LR\nA <--> B', (chart) => void (chart.links = without(chart.links, 'B', 'A')))).toBe('graph LR\nA --> B')
  })

  it('keeps a mistake typed since, and mends round it', () => {
    const src = 'graph LR\nA[Hard] --> B\nC[open\nB --> D'
    const before: CodeChart = { flow: 'right', nodes: [{ key: 'A', shape: 'box', md: 'Hard' }, { key: 'B', shape: 'box', md: 'B' }], links: [{ from: 'A', to: 'B' }] }
    const out = patchCode(src, before, { ...before, nodes: [{ key: 'A', shape: 'box', md: 'Harder' }, before.nodes[1]!] })
    expect(out).toBe(src.replace('Hard', 'Harder'))
  })

  it('turns the way it runs in its first line', () => {
    const chart = readCode('graph LR;\nA --> B').chart
    expect(turnCode('%% x\ngraph LR;\nA --> B', { ...chart, flow: 'down' })).toBe('%% x\ngraph TD;\nA --> B')
    expect(turnCode('A --> B', { ...chart, flow: 'up' })).toBe('flowchart BT\nA --> B')
  })
})

describe('a change on the board, in ShellNote code', () => {
  const SRC = '# the plan\nflowchart down\nstep A "Hard" box at 20,10 size 40x16 color blue\nstep B "Round" round\n\n# how\nlink A -> B "Text" dotted\narea "Page 1" at 0,0 size 210x297\n'
  const change = (src: string, by: (chart: { flow: CodeChart['flow']; nodes: CodeNode[]; links: CodeLink[]; areas: NonNullable<CodeChart['areas']>[number][] }) => void): string => {
    const { chart, problems } = readOwn(src)
    expect(problems).toEqual([])
    const next = structuredClone({ flow: chart.flow, nodes: [...chart.nodes], links: [...chart.links], areas: [...(chart.areas ?? [])] })
    by(next)
    const after: CodeChart = { ...next, whole: true }
    const out = patchOwn(src, chart, after)
    const back = readOwn(out)
    expect(back.problems, out).toEqual([])
    expect(sameChart(back.chart, after, true), out).toBe(true)
    return out
  }

  it('writes a line again where it stands', () => {
    expect(change(SRC, (chart) => void (chart.nodes[0]!.at = { x: 0, y: 550 }))).toBe(SRC.replace('at 20,10', 'at 0,5.5'))
    expect(change(SRC, (chart) => void (chart.nodes[1]!.md = 'Rounder'))).toBe(SRC.replace('"Round"', '"Rounder"'))
    expect(change(SRC, (chart) => void (chart.links[0]!.path = 'curved'))).toBe(SRC.replace('dotted', 'dotted curved'))
    expect(change(SRC, (chart) => void (chart.areas[0]!.name = 'Front'))).toBe(SRC.replace('Page 1', 'Front'))
    expect(change(SRC, (chart) => void (chart.flow = 'right'))).toBe(SRC.replace('flowchart down', 'flowchart right'))
    // A place the code does not say stays unsaid.
    const { chart } = readOwn(SRC)
    expect(patchOwn(SRC, chart, { ...chart, nodes: [chart.nodes[0]!, { ...chart.nodes[1]!, at: { x: 9, y: 9 } }] })).toBe(SRC)
  })

  it('takes a line out, and puts what is new after its like', () => {
    expect(change(SRC, (chart) => void chart.links.pop())).toBe(SRC.replace('link A -> B "Text" dotted\n', ''))
    expect(
      change(SRC, (chart) => {
        chart.nodes.push({ key: 's1', shape: 'box', md: 'New' })
        chart.links.push({ from: 'B', to: 's1' })
      }),
    ).toBe(SRC.replace('step B "Round" round\n', 'step B "Round" round\nstep s1 "New" box\n').replace('dotted\n', 'dotted\nlink B -> s1\n'))
    expect(change('step A\nstep B\nlink A <-> B', (chart) => void chart.links.pop())).toBe('step A\nstep B\nlink A -> B')
  })
})

describe('any change on any board', () => {
  const KEYS = ['A', 'B', 'C', 'D', 'E', 'F']
  const words = fc.constantFrom('One', 'Two words', '', 'Is it (really) "so"?', 'end', '**bold** x', 'a --> b')
  const label = fc.constantFrom(undefined, 'yes', 'no | maybe', 'x')
  const looks = fc.record({ label, line: fc.constantFrom(undefined, 'dotted' as const, 'thick' as const), head: fc.constantFrom(undefined, 'none' as const) })
  type Known<T> = { [K in keyof T]: Exclude<T[K], undefined> }
  const known = <T extends object>(from: T): Partial<Known<T>> => Object.fromEntries(Object.entries(from).filter(([, value]) => value !== undefined)) as Partial<Known<T>>
  const nodeOf = fc.record({ shape: fc.constantFrom(...NodeShape.options), md: words })

  /** A flowchart as somebody types it: chains, steps side by side, words said once or twice, comments, groups, blank lines. */
  const written = fc
    .array(
      fc.record({
        chain: fc.array(fc.tuple(fc.uniqueArray(fc.tuple(fc.constantFrom(...KEYS), fc.option(nodeOf, { nil: undefined, freq: 2 })), { minLength: 1, maxLength: 2, selector: ([key]) => key }), looks, fc.constantFrom('', '', '', '<')), { minLength: 1, maxLength: 4 }),
        indent: fc.constantFrom('', '  ', '\t'),
        ending: fc.constantFrom('\n', '\n', '\n\n', '; ', '\n%% keep\n', '\r\n'),
      }),
      { minLength: 1, maxLength: 6 },
    )
    .map((lines) => {
      let src = 'flowchart LR\n'
      for (const { chain, indent, ending } of lines) {
        src += indent
        chain.forEach(([group, look, tail], i) => {
          if (i > 0) src += ` ${tail === '<' && look.line === undefined && look.head === undefined ? '<' : ''}${linkText(known(look))} `
          src += group.map(([key, said]) => (said ? stepText({ key, ...said }) : key)).join(' & ')
        })
        src += ending
      }
      return src
    })
    .filter((src) => {
      const { problems, chart } = readCode(src)
      return problems.length === 0 && chart.nodes.length > 0
    })

  const change = fc.oneof(
    fc.record({ do: fc.constant('words' as const), at: fc.nat(20), to: nodeOf }),
    fc.record({ do: fc.constant('drop' as const), at: fc.nat(20) }),
    fc.record({ do: fc.constant('add' as const), at: fc.nat(20), to: nodeOf, look: looks }),
    fc.record({ do: fc.constant('unlink' as const), at: fc.nat(20) }),
    fc.record({ do: fc.constant('look' as const), at: fc.nat(20), look: looks }),
    fc.record({ do: fc.constant('link' as const), at: fc.nat(20), from: fc.nat(20), look: looks }),
  )
  type Change = typeof change extends fc.Arbitrary<infer T> ? T : never

  function changed(from: CodeChart, changes: readonly Change[]): CodeChart {
    let nodes = from.nodes.map((each) => ({ ...each }))
    let links = from.links.map((each) => ({ ...each }))
    let count = 0
    for (const each of changes) {
      if (each.do === 'add') {
        const key = `s${++count}`
        const other = nodes[each.at % Math.max(1, nodes.length)]
        nodes.push({ key, ...each.to, md: each.to.md })
        if (other) links.push({ from: other.key, to: key, ...known(each.look) })
        continue
      }
      if (nodes.length === 0) continue
      const one = nodes[each.at % nodes.length]!
      const link = links[each.at % Math.max(1, links.length)]
      if (each.do === 'words') Object.assign(one, each.to)
      else if (each.do === 'drop') {
        nodes = nodes.filter((other) => other !== one)
        links = links.filter(({ from: a, to: b }) => a !== one.key && b !== one.key)
      } else if (each.do === 'unlink') links = links.filter((other) => other !== link)
      else if (each.do === 'look' && link) links[links.indexOf(link)] = { from: link.from, to: link.to, ...known(each.look) }
      else if (each.do === 'link') {
        const from = nodes[each.from % nodes.length]!
        if (from !== one && !links.some((other) => other.from === from.key && other.to === one.key)) links.push({ from: from.key, to: one.key, ...known(each.look) })
      }
    }
    return { ...from, nodes, links }
  }

  it('leaves Mermaid that reads as the board does, every comment kept', () => {
    fc.assert(
      fc.property(written, fc.array(change, { minLength: 1, maxLength: 4 }), (src, changes) => {
        const { chart } = readCode(src)
        const after = changed(chart, changes)
        const out = patchCode(src, chart, after)
        const back = readCode(out, { empty: true })
        expect(back.problems, `${src}\n=>\n${out}`).toEqual([])
        expect(sameChart(back.chart, after), `${src}\n=>\n${out}`).toBe(true)
        expect(out.split('%% keep')).toHaveLength(src.split('%% keep').length)
        // Once mended, nothing is left to mend.
        expect(patchCode(out, back.chart, after)).toBe(out)
      }),
      { numRuns: 3000 },
    )
  })

  it('leaves ShellNote code that reads as the board does, every comment kept', () => {
    fc.assert(
      fc.property(written, fc.array(change, { minLength: 1, maxLength: 4 }), fc.constantFrom('\n', '\r\n'), fc.array(fc.nat(12), { maxLength: 3 }), (src, changes, end, notes) => {
        const chart: CodeChart = { ...readCode(src).chart, whole: true, areas: [{ name: 'All', x: 0, y: 0, w: 1000, h: 1000 }] }
        const lines = writeOwn(chart).split('\n')
        for (const at of notes) lines.splice(at % (lines.length + 1), 0, '# keep')
        const own = lines.join(end)
        const after = changed(chart, changes)
        const out = patchOwn(own, chart, after)
        const back = readOwn(out)
        expect(back.problems, out).toEqual([])
        expect(sameChart(back.chart, after, true), out).toBe(true)
        expect(out.split('# keep')).toHaveLength(notes.length + 1)
        expect(patchOwn(out, back.chart, after)).toBe(out)
      }),
      { numRuns: 1500 },
    )
  })
})
