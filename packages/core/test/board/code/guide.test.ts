// The guide to a flowchart's code (docs/flowchart-code.md) says what the reader does: every example in it reads, and
// every shape and way it names is one.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readCode } from '../../../src/board/code/mean.js'
import { readOwn } from '../../../src/board/code/own.js'
import { NodeShape } from '../../../src/index.js'

const guide = readFileSync(new URL('../../../../../docs/flowchart-code.md', import.meta.url), 'utf8').replace(/\r\n/gu, '\n')
const [mermaid, own] = guide.split("## ShellNote's own code") as [string, string]
const block = (text: string): string => /```\w*\n([\s\S]*?)\n```/u.exec(text)![1]!

describe('the guide to the code', () => {
  it('shows a Mermaid flowchart that reads', () => {
    const { chart, problems } = readCode(block(mermaid))
    expect(problems).toEqual([])
    expect(chart?.nodes.map((node) => node.shape)).toEqual(['box', 'round', 'diamond', 'box', 'box'])
  })

  it('shows each shape in its brackets', () => {
    const shapes = [...mermaid.slice(mermaid.indexOf('its words in brackets'), mermaid.indexOf("Mermaid's longer form")).matchAll(/`([^`]+)`/gu)].map(([, brackets]) => {
      const { chart, problems } = readCode(`flowchart TD\n  A${brackets}`)
      expect(problems, brackets).toEqual([])
      return chart!.nodes[0]!.shape
    })
    expect([...new Set(shapes)].sort()).toEqual([...NodeShape.options].sort())
    for (const line of ['A@{ shape: diamond, label: "Passed?" }', 'A["f(x) = [1, 2]"]', 'A & B --> C', 'A --> B --> C']) {
      expect(mermaid).toContain(`\`${line}\``)
      expect(readCode(`flowchart TD\n  ${line}`).problems, line).toEqual([])
    }
    for (const link of ['-->', '---', '-.->', '==>', '-->|words|', '-- words -->']) {
      expect(mermaid).toContain(`\`${link}\``)
      expect(readCode(`flowchart TD\n  A ${link} B`), link).toMatchObject({ problems: [], chart: { links: [{ from: 'A', to: 'B' }] } })
    }
  })

  it("shows ShellNote's own code, and every word of its table means what it says", () => {
    const { chart, problems } = readOwn(block(own))
    expect(problems).toEqual([])
    expect(chart).toMatchObject({ flow: 'down', nodes: [{ key: 'A', at: { x: 2000, y: 1000 } }, { key: 'B', color: 'blue' }], links: [{ line: 'dotted', path: 'curved', label: 'Link text' }], areas: [{ w: 21000, h: 29700 }] })
    const row = own.split('\n').find((line) => line.startsWith('| `step A'))!
    const shapes = [...row.slice(row.indexOf('its shape:')).matchAll(/`([^`]+)`/gu)].map(([, shape]) => shape!)
    expect([...shapes].sort()).toEqual([...NodeShape.options].sort())
    for (const shape of shapes) expect(readOwn(`step A "x" ${shape}`)).toMatchObject({ problems: [], chart: { nodes: [{ shape }] } })
    expect(readOwn('step A "say ""hello"""').chart.nodes[0]!.md).toBe('say "hello"')
  })
})
