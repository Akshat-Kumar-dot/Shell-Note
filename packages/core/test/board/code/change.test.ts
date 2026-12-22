// The chart a code means, put on the board that is there: what stays keeps its place, what is new lies on nothing, and
// the board then is the chart, whatever was there before.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { codeOps, NO_STEPS, type CodeChart, type CodeSteps } from '../../../src/board/code/change.js'
import { readCode } from '../../../src/board/code/mean.js'
import { chartOf, lineOf, stepNames } from '../../../src/board/code/write.js'
import { apply, createDoc, nodesOn, NodeShape, validateDoc, type Block, type Doc, type Id, type NodeBlock, type Op } from '../../../src/index.js'

let count = 0
const newId = (): Id => `n${++count}`
const board = (): Doc => createDoc({ title: 'Board', board: true })
const page = (doc: Doc): Id => doc.pages[0]!
const step = (doc: Doc, name: string): NodeBlock => {
  const found = nodesOn(doc, page(doc)).find((node) => node.name === name || node.md === name)
  expect(found, name).toBeDefined()
  return found!
}
const placeOf = ({ x, y, w, h }: NodeBlock): object => ({ x, y, w, h })

/** A board shown as code, and the code changed: each `type` is one pause. */
function typing(from: Doc = board()) {
  let doc = from
  const nodes = nodesOn(doc, page(doc))
  let steps: CodeSteps = { ids: new Map([...stepNames(nodes)].map(([id, name]) => [name, id])), put: new Map() }
  let flow = 'down'
  return {
    type(src: string): Op[] {
      const { chart, problems } = readCode(src)
      expect(problems, src).toEqual([])
      const done = codeOps(doc, page(doc), chart, steps, newId, { turned: chart.flow !== flow })
      flow = chart.flow
      steps = done.steps
      if (done.ops.length > 0) doc = validateDoc(apply(doc, done.ops).doc)
      return done.ops
    },
    apply(ops: Op[]): void {
      doc = validateDoc(apply(doc, ops).doc)
    },
    get doc() {
      return doc
    },
    step: (name: string): NodeBlock => step(doc, name),
    get steps() {
      return steps
    },
  }
}

const over = (a: NodeBlock, b: NodeBlock): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('code put on a board', () => {
  it('makes the chart, each step with its name, and nothing the second time', () => {
    const code = typing()
    code.type('flowchart TD\nA[Hard] -->|Text| B(Round)\nB --> C{Decision}')
    expect(nodesOn(code.doc, page(code.doc)).map((node) => [node.name, node.md, node.shape])).toEqual([['A', 'Hard', 'box'], ['B', 'Round', 'round'], ['C', 'Decision', 'diamond']])
    expect(code.step('A').to).toEqual([{ node: code.step('B').id, label: 'Text' }])
    expect(code.step('B').y).toBeGreaterThan(code.step('A').y)
    expect(code.type('flowchart TD\nA[Hard] -->|Text| B(Round)\nB --> C{Decision}')).toEqual([])
  })

  it('leaves the steps that stay where they are, moved by hand or not', () => {
    const code = typing()
    code.type('flowchart TD\nA --> B')
    code.apply([{ op: 'move', id: code.step('A').id, to: { page: page(code.doc), x: 30_000, y: -9000 } }])
    const [a, b] = [placeOf(code.step('A')), placeOf(code.step('B'))]
    code.type('flowchart TD\nA --> B\nB --> C\nA --> D')
    expect(placeOf(code.step('A'))).toEqual(a)
    expect(placeOf(code.step('D'))).not.toEqual(placeOf(code.step('C')))
    expect(code.step('B').x === (b as NodeBlock).x || code.step('B').y === (b as NodeBlock).y).toBe(true)
  })

  it('puts a new step after the one that leads to it, and beside where that leads already', () => {
    const code = typing()
    code.type('flowchart TD\nA --> B')
    code.type('flowchart TD\nA --> B\nA --> C')
    const [b, c] = [code.step('B'), code.step('C')]
    expect(c.y).toBe(b.y)
    expect(c.x).toBeGreaterThan(b.x + b.w)
  })

  it('places a step typed on its own again when it is joined, until it is moved by hand', () => {
    const code = typing()
    code.type('flowchart TD\nA --> B\nX')
    const alone = code.step('X')
    expect(alone.x).toBeGreaterThan(code.step('B').x + code.step('B').w)
    code.type('flowchart TD\nA --> B\nB --> X')
    expect(code.step('X').id).toBe(alone.id)
    expect(code.step('X').y).toBeGreaterThan(code.step('B').y)
    expect(Math.abs(code.step('X').x + code.step('X').w / 2 - code.step('B').x - code.step('B').w / 2)).toBeLessThanOrEqual(1)
    code.apply([{ op: 'move', id: alone.id, to: { page: page(code.doc), x: 50_000, y: 50_000 } }])
    code.type('flowchart TD\nA --> B\nB --> X\nA --> X')
    expect(code.step('X')).toMatchObject({ x: 50_000, y: 50_000 })
  })

  it('knows a step by its words, or by what it is joined to, when its name is typed anew', () => {
    const code = typing()
    code.type('flowchart TD\nA --> B[Read it]\nB --> C1')
    const [b, c] = [code.step('B').id, code.step('C1').id]
    code.type('flowchart TD\nA --> Book[Read it]\nBook --> C1')
    expect(code.step('Book').id).toBe(b)
    code.type('flowchart TD\nA --> Book[Read it]\nBook --> C12')
    expect(code.step('C12')).toMatchObject({ id: c, md: 'C12' })
  })

  it('takes out what the code has no more, and changes what it says otherwise', () => {
    const code = typing()
    code.type('flowchart TD\nA --> B --> C\nA -->|x| C')
    const a = code.step('A')
    code.type('flowchart TD\nA((A long enough name)) -.->|y| C')
    expect(nodesOn(code.doc, page(code.doc))).toHaveLength(2)
    expect(code.step('A')).toMatchObject({ id: a.id, shape: 'circle', md: 'A long enough name', to: [{ label: 'y', line: 'dotted' }] })
    expect(code.step('A').w).toBeGreaterThan(a.w)
  })

  it('keeps what Mermaid cannot say: a colour, a size of its own, a curve, ink, and what it does not show', () => {
    const doc = board()
    const on = page(doc)
    const start = validateDoc(
      apply(doc, [
        { op: 'add', block: { id: 'b', r: 0, type: 'node', page: on, x: 0, y: 6000, w: 9000, h: 5000, shape: 'box', md: 'Two', color: 'blue' } as Block },
        { op: 'add', block: { id: 'a', r: 0, type: 'node', page: on, x: 0, y: 0, w: 3000, h: 1000, shape: 'box', md: 'One', to: [{ node: 'b', path: 'curved', label: 'x' }] } as Block },
        { op: 'add', block: { id: 'k', r: 0, type: 'ink', page: on, x: 0, y: 6000, w: 100, h: 100, strokes: [{ pts: [0, 0, 128, 100, 100, 128], color: 'ink', width: 'm' }], on: 'b' } as Block },
      ]).doc,
    )
    const code = typing(start)
    expect([...code.steps.ids.keys()]).toEqual(['s1', 's2'])
    expect(code.type('flowchart TD\ns2[One] -->|x| s1[Two]')).toEqual([])
    code.apply([{ op: 'add', block: { id: 'late', r: 0, type: 'node', page: on, x: 40_000, y: 0, w: 3000, h: 1000, shape: 'box', md: 'Late' } as Block }])
    code.type('flowchart TD\ns2[One] -->|y| s1[Two]')
    expect(step(code.doc, 'One').to).toEqual([{ node: 'b', path: 'curved', label: 'y' }])
    expect(step(code.doc, 'Two')).toMatchObject({ color: 'blue', w: 9000, h: 5000 })
    expect(step(code.doc, 'Two').name).toBeUndefined()
    expect(step(code.doc, 'Late').id).toBe('late')
    expect(code.doc.block.has('k')).toBe(true)
  })

  it('lays the whole out again when the way it runs is changed', () => {
    const code = typing()
    code.type('flowchart TD\nA --> B')
    code.type('flowchart LR\nA --> B')
    expect(code.step('B').x).toBeGreaterThan(code.step('A').x + code.step('A').w)
  })

  it('puts another chart where the one it replaces stood', () => {
    const code = typing()
    code.type('flowchart TD\nA --> B')
    code.apply(['A', 'B'].map((name) => ({ op: 'move', id: code.step(name).id, to: { page: page(code.doc), x: 20_000, y: name === 'A' ? 8000 : 12_000 } })))
    code.type('flowchart TD\nLater[One thing] --> Then[Another]')
    expect(Math.min(...nodesOn(code.doc, page(code.doc)).map((node) => node.x))).toBe(20_000)
    expect(Math.min(...nodesOn(code.doc, page(code.doc)).map((node) => node.y))).toBe(8000)
  })
})

describe('a code that says everything', () => {
  const whole = (chart: Partial<CodeChart>): CodeChart => ({ flow: 'down', nodes: [], links: [], areas: [], whole: true, ...chart })

  it('is all there is: places, sizes, colours, curves and areas', () => {
    let doc = board()
    const nodes = [{ key: 'A', shape: 'box' as const, md: 'One', at: { x: 500, y: 700 }, size: { w: 6000, h: 2000 }, color: 'blue' as const }, { key: 'B', shape: 'pill' as const, md: 'Two' }]
    const first = codeOps(doc, page(doc), whole({ nodes, links: [{ from: 'A', to: 'B', path: 'curved' }], areas: [{ name: 'Page 1', x: 0, y: 0, w: 21_000, h: 29_700 }] }), NO_STEPS, newId)
    doc = validateDoc(apply(doc, first.ops).doc)
    expect(step(doc, 'A')).toMatchObject({ x: 500, y: 700, w: 6000, h: 2000, color: 'blue', to: [{ path: 'curved' }] })
    expect(doc.block.list().filter((block) => block.type === 'area')).toMatchObject([{ name: 'Page 1', w: 21_000 }])
    const b = placeOf(step(doc, 'B'))
    const next = codeOps(doc, page(doc), whole({ nodes: [{ key: 'A', shape: 'box', md: 'One', at: { x: 0, y: 0 } }, nodes[1]!], links: [{ from: 'A', to: 'B' }], areas: [{ name: 'All', x: 0, y: 0, w: 21_000, h: 29_700 }] }), first.steps, newId)
    doc = validateDoc(apply(doc, next.ops).doc)
    expect(step(doc, 'A')).toMatchObject({ x: 0, y: 0, w: 6000, to: [{ node: step(doc, 'B').id }] })
    expect(step(doc, 'A').color).toBeUndefined()
    expect(step(doc, 'A').to![0]!.path).toBeUndefined()
    expect(placeOf(step(doc, 'B'))).toEqual(b)
    expect(doc.block.list().filter((block) => block.type === 'area')).toMatchObject([{ name: 'All' }])
    expect(codeOps(doc, page(doc), whole({}), next.steps, newId).ops.map((op) => op.op)).toEqual(['remove', 'remove', 'remove'])
  })
})

describe('any code after any other', () => {
  const key = fc.constantFrom('A', 'B', 'C', 'D', 'E', 's1', 's2')
  const node = fc.record({ key, shape: fc.constantFrom(...NodeShape.options), md: fc.constantFrom('A', 'One', 'Two words', 'A step that says a good deal more', '') })
  const chart = fc
    .record({
      flow: fc.constantFrom('down' as const, 'right' as const, 'up' as const, 'left' as const),
      nodes: fc.uniqueArray(node, { maxLength: 7, selector: (each) => each.key }),
      joins: fc.array(fc.record({ from: fc.nat(6), to: fc.nat(6), label: fc.constantFrom(undefined, 'yes'), line: fc.constantFrom(undefined, 'dotted' as const) }), { maxLength: 9 }),
    })
    .map(({ flow, nodes, joins }): CodeChart => {
      const seen = new Set<string>()
      const links = joins.flatMap(({ from, to, label, line }) => {
        const [a, b] = [nodes[from]?.key, nodes[to]?.key]
        if (a === undefined || b === undefined || a === b || seen.has(`${a}>${b}`)) return []
        seen.add(`${a}>${b}`)
        return [{ from: a, to: b, ...(label ? { label } : {}), ...(line ? { line } : {}) }]
      })
      return { flow, nodes, links }
    })
  const sorted = (from: Pick<CodeChart, 'nodes' | 'links'>): object => ({
    nodes: from.nodes.map(({ key, shape, md }) => `${key} ${shape} ${md}`).sort(),
    links: from.links.map(({ from: a, to, label, line }) => `${a}>${to} ${label ?? ''} ${line ?? ''}`).sort(),
  })

  it('makes the board that chart, moves nothing that stays, lays nothing on anything, and is undone whole', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(chart, fc.option(fc.tuple(fc.nat(6), fc.integer({ min: -9000, max: 9000 }), fc.integer({ min: -9000, max: 9000 })), { nil: undefined })), { minLength: 1, maxLength: 5 }), (charts) => {
        let doc = board()
        const on = page(doc)
        let steps = NO_STEPS
        for (const [next, moved] of charts) {
          const before = new Map(nodesOn(doc, on).map((each) => [each.id, each]))
          const done = codeOps(doc, on, next, steps, newId)
          if (done.ops.length > 0) {
            const { doc: after, inverse } = apply(doc, done.ops)
            validateDoc(after)
            const back = apply(after, inverse).doc
            expect(new Map(nodesOn(back, on).map((each) => [each.id, { ...each, r: 0 }]))).toEqual(new Map([...before].map(([id, each]) => [id, { ...each, r: 0 }])))
            doc = after
          }
          const nodes = nodesOn(doc, on)
          const names = new Map([...done.steps.ids].map(([name, id]) => [id, name]))
          expect(sorted(chartOf(nodes, next.flow, names))).toEqual(sorted(next))
          for (const each of nodes) {
            expect(names.get(each.id)).toBe(each.name)
            const old = before.get(each.id)
            // Where it was, or about the same middle when its words made it another size; one the code put itself may go.
            if (old && !steps.put.has(each.id) && lineOf(old.md) === lineOf(each.md) && old.shape === each.shape) expect(placeOf(each)).toEqual(placeOf(old))
            if (!old) for (const other of nodes) if (other !== each && !before.has(other.id)) expect(over(each, other), `${each.name} on ${other.name}`).toBe(false)
          }
          expect(codeOps(doc, on, next, done.steps, newId).ops).toEqual([])
          steps = done.steps
          const one = moved && nodes[moved[0]]
          if (one) doc = apply(doc, [{ op: 'move', id: one.id, to: { page: on, x: one.x + moved[1], y: one.y + moved[2] } }]).doc
        }
      }),
      { numRuns: 600 },
    )
  })
})
