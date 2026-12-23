// A board's links kept from one change to the next (BoardLinks): after any change, what it gives is exactly what
// working everything out again gives (boardLinks), and a link it says nothing changed about is given as it was. One
// chart of many steps takes time in step with its size, and a change on a big board only as long as what it reaches.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, BoardLinks, boardLinks, createDoc, linkKey, nodeSize, type Block, type Doc, type Link, type NodeBlock, type Op } from '../../src/index.js'

const SHAPES = ['box', 'diamond', 'pill', 'circle'] as const
const WORDS = [undefined, 'yes', 'no', 'next post', 'again'] as const
const PATHS = [undefined, 'straight', 'curved'] as const

/** A step on a coarse grid, so that some lie level with others and the page's list decides between them. */
const stepArb = fc.record({ col: fc.nat(5), row: fc.nat(9), shape: fc.nat(3) })
const linkArb = fc.record({ from: fc.nat(40), to: fc.nat(40), word: fc.nat(4), path: fc.nat(2) })
/** One change: its kind, and numbers that choose what it changes and how. */
const changeArb = fc.record({ kind: fc.nat(14), a: fc.nat(1000), b: fc.nat(1000), c: fc.integer({ min: -40, max: 40 }), d: fc.integer({ min: -40, max: 40 }) })
type Change = { kind: number; a: number; b: number; c: number; d: number }

function boardFrom(steps: readonly { col: number; row: number; shape: number }[], links: readonly { from: number; to: number; word: number; path: number }[], boxes: readonly number[]): Doc {
  const doc = createDoc({ board: true })
  const page = doc.pages[0]!
  const ids = steps.map((_, i) => `n${i}`)
  const to = new Map<string, Link[]>()
  for (const { from, to: target, word, path } of links) {
    const [a, b] = [ids[from % ids.length]!, ids[target % ids.length]!]
    const list = to.get(a) ?? []
    if (a === b || list.some((link) => link.node === b) || list.length >= 4) continue
    list.push({ node: b, ...(WORDS[word] ? { label: WORDS[word] } : {}), ...(PATHS[path] ? { path: PATHS[path] } : {}) })
    to.set(a, list)
  }
  const ops: Op[] = steps.map((step, i) => {
    const shape = SHAPES[step.shape % SHAPES.length]!
    const md = `Step ${i}`
    const size = nodeSize(shape, md)
    return { op: 'add', block: { id: ids[i]!, r: 0, type: 'node', page, x: step.col * 6000, y: step.row * 3000, w: size.w, h: size.h, shape, md, ...(to.has(ids[i]!) ? { to: to.get(ids[i]!) } : {}) } as Block }
  })
  boxes.forEach((at, i) => ops.push({ op: 'add', block: { id: `f${i}`, r: 0, type: 'frame', page, x: (at % 7) * 5000 - 2000, y: (at % 11) * 2500, w: 6000, h: 900, kids: [] } as Block }))
  return apply(doc, ops).doc
}

const nodesOf = (doc: Doc, page: string): NodeBlock[] => doc.page[page]!.free.flatMap((id) => (doc.block.get(id)?.type === 'node' ? [doc.block.get(id) as NodeBlock] : []))

/** What a change does to a board: none when it has nothing to change. */
function opsOf(doc: Doc, page: string, { kind, a, b, c, d }: Change, made: { n: number }): Op[] | undefined {
  const nodes = nodesOf(doc, page)
  const one = nodes[a % Math.max(1, nodes.length)]
  const other = nodes[b % Math.max(1, nodes.length)]
  const frames = doc.page[page]!.free.filter((id) => doc.block.get(id)?.type === 'frame')
  switch (kind) {
    case 0:
      return one && [{ op: 'move', id: one.id, to: { page, x: one.x + c * 200, y: one.y + d * 200 } }]
    case 1:
      // Far, to before or after other charts.
      return one && [{ op: 'move', id: one.id, to: { page, x: ((a % 9) - 4) * 6000, y: ((b % 15) - 7) * 3000 } }]
    case 2:
      return one && [{ op: 'move', id: one.id, to: { page, x: one.x, y: one.y, w: Math.max(1000, one.w + c * 60), h: Math.max(800, one.h + d * 40) } }]
    case 3:
      return one && [{ op: 'splice', id: one.id, field: 'md', at: one.md.length, del: 0, ins: c % 2 === 0 ? ' and more' : 'x' }]
    case 4:
      if (!one || !other || one.id === other.id || one.to?.some((link) => link.node === other.id) || (one.to?.length ?? 0) >= 4) return undefined
      return [{ op: 'update', id: one.id, set: { to: [...(one.to ?? []), { node: other.id, ...(WORDS[a % 5] ? { label: WORDS[a % 5] } : {}) }] } }]
    case 5:
      return one?.to && [{ op: 'update', id: one.id, set: { to: one.to.length > 1 ? one.to.slice(1) : null } }]
    case 6: {
      const word = WORDS[b % 5]
      return one?.to && [{ op: 'update', id: one.id, set: { to: one.to.map((link, i) => (i === 0 ? { node: link.node, ...(word ? { label: word } : {}), ...(link.path ? { path: link.path } : {}) } : link)) } }]
    }
    case 7: {
      const path = PATHS[b % 3]
      return one?.to && [{ op: 'update', id: one.id, set: { to: one.to.map((link, i) => (i === 0 ? { node: link.node, ...(link.label ? { label: link.label } : {}), ...(path ? { path } : {}) } : link)) } }]
    }
    case 8: {
      const id = `m${made.n++}`
      const size = nodeSize('box', 'New')
      const add: Op = { op: 'add', block: { id, r: 0, type: 'node', page, x: (a % 6) * 6000, y: (b % 10) * 3000, w: size.w, h: size.h, shape: 'box', md: 'New' } as Block }
      return one && c > 0 ? [add, { op: 'update', id: one.id, set: { to: [...(one.to ?? []).slice(0, 3), { node: id }] } }] : [add]
    }
    case 9:
      return one && nodes.length > 1 ? [{ op: 'remove', id: one.id }] : undefined
    case 10: {
      const frame = frames[a % Math.max(1, frames.length)]
      if (frame && c > 10) return [{ op: 'remove', id: frame }]
      if (frame && c > -10) return [{ op: 'move', id: frame, to: { page, x: (b % 7) * 5000 - 2000, y: (a % 11) * 2500 } }]
      return [{ op: 'add', block: { id: `g${made.n++}`, r: 0, type: 'frame', page, x: (b % 7) * 5000, y: (a % 11) * 2500, w: 6000, h: 900, kids: [] } as Block }]
    }
    case 11:
      return [{ op: 'add', block: { id: `k${made.n++}`, r: 0, type: 'ink', page, x: (one?.x ?? 0) + 200, y: (one?.y ?? 0) + 200, w: 1200, h: 600, strokes: [{ pts: [0, 0, 128, 600, 300, 140], color: 'red', width: 'm' }], ...(one && c > 0 ? { on: one.id } : {}) } as Block }]
    case 13:
      return one && [{ op: 'update', id: one.id, set: { shape: SHAPES[b % SHAPES.length]! } }]
    case 14:
      // Onto another step's very place: the page's list decides between the two.
      return one && other && [{ op: 'move', id: one.id, to: { page, x: other.x, y: other.y } }]
    default:
      return undefined
  }
}

describe('a board’s links kept from one change to the next', () => {
  it('are, after every change and every undo, exactly what working them all out again gives', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 24 }), fc.array(linkArb, { maxLength: 40 }), fc.array(fc.nat(100), { maxLength: 4 }), fc.array(changeArb, { minLength: 1, maxLength: 16 }), (steps, links, boxes, changes) => {
        let doc = boardFrom(steps, links, boxes)
        const page = doc.pages[0]!
        const kept = new BoardLinks()
        let given = kept.update(doc, page)
        expect(given).toEqual(boardLinks(doc, page))
        const undos: Op[][] = []
        const made = { n: 0 }
        for (const change of changes) {
          const ops = change.kind === 12 ? undos.pop() : opsOf(doc, page, change, made)
          if (!ops) continue
          let result
          try {
            result = apply(doc, ops)
          } catch {
            continue
          }
          if (change.kind !== 12) undos.push(result.inverse)
          const old = doc
          doc = result.doc
          const before = new Map(given.map((link) => [linkKey(link.from, link.to), link]))
          given = kept.update(doc, page)
          expect(given).toEqual(boardLinks(doc, page))
          // The blocks of the page it says changed are those that did.
          if (kept.blocksChanged) {
            const all = new Set([...old.page[page]!.free, ...doc.page[page]!.free])
            expect([...kept.blocksChanged.keys()].sort()).toEqual([...all].filter((id) => old.block.get(id) !== doc.block.get(id)).sort())
            for (const [id, one] of kept.blocksChanged) expect([one.was, one.now]).toEqual([old.block.get(id), doc.block.get(id)])
          }
          // Each link found by its key, at its place in the reading order.
          given.forEach((link, i) => {
            const key = linkKey(link.from, link.to)
            expect(kept.at(key)).toBe(i)
            expect(kept.link(key)).toBe(link)
          })
          // A link it says nothing changed about is the one given before; one gone is said to have changed.
          const changed = kept.changed
          if (!changed) continue
          const now = new Set<string>()
          for (const link of given) {
            const key = linkKey(link.from, link.to)
            now.add(key)
            if (!changed.has(key)) expect(link).toBe(before.get(key))
          }
          for (const key of before.keys()) if (!now.has(key)) expect(changed.has(key)).toBe(true)
        }
      }),
      { numRuns: 600 },
    )
  })

  it('try again the words that kept clear of a link’s words, once that link’s turn comes after theirs', () => {
    // "Step 2" put on "Step 7"'s very place reads before it, the page's list deciding; put back, its link's words come
    // after the others' again, and the words of "Step 7"'s link, which had kept clear of them, go where they belong.
    const board = createDoc({ board: true })
    const page = board.pages[0]!
    const step = (id: string, x: number, y: number, w: number, h: number, shape: NodeBlock['shape'], to?: Link[]): Op => ({ op: 'add', block: { id, r: 0, type: 'node', page, x, y, w, h, shape, md: `Step ${id.slice(1)}`, ...(to ? { to } : {}) } as Block })
    const doc = apply(board, [
      step('n0', 6578, 24000, 4200, 1500, 'pill', [{ node: 'n3', label: 'next post' }]),
      step('n1', 12000, 3000, 5100, 2600, 'diamond', [{ node: 'n0', label: 'no', path: 'curved' }]),
      step('n2', 0, 9000, 4900, 1500, 'hexagon', [{ node: 'n3', label: 'yes', path: 'straight' }]),
      step('n3', 6000, 24000, 3400, 1500, 'box'),
      step('n7', 6000, 6000, 5100, 2600, 'diamond', [{ node: 'n0', label: 'yes', path: 'curved' }]),
    ]).doc
    const kept = new BoardLinks()
    kept.update(doc, page)
    const onto = apply(doc, [{ op: 'move', id: 'n2', to: { page, x: 6000, y: 6000 } }])
    expect(kept.update(onto.doc, page)).toEqual(boardLinks(onto.doc, page))
    const back = apply(onto.doc, onto.inverse).doc
    expect(kept.update(back, page)).toEqual(boardLinks(back, page))
  })
})

/** One chart running down, `count` steps long: every fifth a decision whose "no" leads two steps back. */
function longChart(count: number, charts = 1): Doc {
  const doc = createDoc({ board: true })
  const page = doc.pages[0]!
  const ops: Op[] = []
  for (let c = 0; c < charts; c++)
    for (let i = 0; i < count; i++) {
      const n = c * count + i
      const decision = i % 5 === 4
      const [shape, md] = decision ? (['diamond', `Passed ${n}?`] as const) : (['box', `Step ${n}`] as const)
      const size = nodeSize(shape, md)
      const to: Link[] = []
      if (i + 1 < count) to.push(decision ? { node: `n${n + 1}`, label: 'yes' } : { node: `n${n + 1}` })
      if (decision && i >= 2) to.push({ node: `n${n - 2}`, label: 'no' })
      ops.push({ op: 'add', block: { id: `n${n}`, r: 0, type: 'node', page, x: (c % 30) * 9000 + Math.round((5000 - size.w) / 2), y: Math.floor(c / 30) * (count * 3600 + 6000) + i * 3600, w: size.w, h: size.h, shape, md, ...(to.length > 0 ? { to } : {}) } as Block })
    }
  return apply(doc, ops).doc
}

/** The fastest of five runs: a slow run or two, on a busy computer such as a shared test machine, decides nothing. */
function timed(run: () => void): number {
  let fastest = Infinity
  for (let i = 0; i < 5; i++) {
    const before = performance.now()
    run()
    fastest = Math.min(fastest, performance.now() - before)
  }
  return fastest
}

describe('a board’s links, on a big board', () => {
  it('take time in step with the size of one long chart: eight times the steps, some eight times as long', () => {
    // A way back was given every other step of its chart, and looked through them all: eight times the steps took
    // some sixty-four times as long.
    const [small, big] = [longChart(1000), longChart(8000)]
    const page = (doc: Doc): string => doc.pages[0]!
    timed(() => boardLinks(small, page(small)))
    expect(timed(() => boardLinks(big, page(big))) / Math.max(1, timed(() => boardLinks(small, page(small))))).toBeLessThan(20)
  })

  it('take, after a change, only as long as what the change reaches: a step moved on a board of 10,000', () => {
    const doc = longChart(10, 1000)
    const page = doc.pages[0]!
    const kept = new BoardLinks()
    const build = timed(() => new BoardLinks().update(doc, page))
    kept.update(doc, page)
    const step = doc.block.get('n4005') as NodeBlock
    // One move for each of timed's five runs.
    const moves = [1, 2, 3, 4, 5].map((i) => apply(doc, [{ op: 'move', id: step.id, to: { page, x: step.x + i * 300, y: step.y } }]).doc)
    let i = 0
    const change = timed(() => kept.update(moves[i++]!, page))
    expect(kept.update(moves[2]!, page)).toEqual(boardLinks(moves[2]!, page))
    expect(change * 10).toBeLessThan(build)
  })
})
