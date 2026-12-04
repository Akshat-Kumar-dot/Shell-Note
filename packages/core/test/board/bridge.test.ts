// A step taken out of the middle of a chart: the steps that led into it lead on to where it led (A → B → C becomes
// A → C), each link with its own words and look, in one change with the removal, so that one undo puts both back. Only
// where that is clear: a decision, which led two ways, and a step that led nowhere leave a gap. Never a step leading to
// itself, nor twice to one step. The Delete key, the command line and the app's AI all take a step out alike (the
// command line in note/board.test.ts, the AI in board/ai.test.ts, what the AI's scope check allows in board/edit.test.ts).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, createDoc, editById, nodeSize, preparePointers, removalOps, sameContent, validateDoc, type Block, type Doc, type Link, type NodeBlock, type Op } from '../../src/index.js'

/** A board with one step for each key, linked as given: a string is a plain link, an object a link with its words and look. */
function chart(steps: Record<string, readonly (string | Link)[]>): Doc {
  const doc = createDoc({ board: true })
  const page = doc.pages[0]!
  const ops = Object.entries(steps).map(([id, to], i): Op => {
    const md = `Step ${id}`
    const size = nodeSize('box', md)
    const links = to.map((link) => (typeof link === 'string' ? { node: link } : link))
    return { op: 'add', block: { id, r: 0, type: 'node', page, x: 0, y: i * 3600, w: size.w, h: size.h, shape: 'box', md, ...(links.length > 0 ? { to: links } : {}) } as Block }
  })
  return apply(doc, ops).doc
}

/** The board once the Delete key took the steps `ids` out; one undo puts it all back as it was. */
function deleted(doc: Doc, ids: string[]): Doc {
  const { doc: after, inverse } = apply(doc, removalOps(doc, ids))
  validateDoc(after)
  expect(sameContent(apply(after, inverse).doc, doc)).toBe(true)
  return after
}

const links = (doc: Doc, id: string): Link[] | undefined => (doc.block.get(id) as NodeBlock).to

describe('a step taken out of a chart', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('leaves the step before it leading to the step after it, the link keeping its words and look', () => {
    const doc = chart({ a: [{ node: 'b', label: 'yes', path: 'curved', line: 'dotted' }], b: ['c'], c: [] })
    expect(links(deleted(doc, ['b']), 'a')).toEqual([{ node: 'c', label: 'yes', path: 'curved', line: 'dotted' }])
  })

  it('is one change with the removal, the join first, so that one undo puts both back', () => {
    const doc = chart({ a: ['b'], b: ['c'], c: [] })
    expect(removalOps(doc, ['b'])).toEqual([{ op: 'update', id: 'a', set: { to: [{ node: 'c' }] } }, { op: 'remove', id: 'b' }])
  })

  it('is the same for an agent editing by ids, through the MCP server', () => {
    const doc = chart({ a: ['b'], b: ['c'], c: [] })
    const done = editById({ doc, ops: [{ op: 'delete', ids: ['b'] }], baseRev: doc.rev })
    expect(links(done.result!.doc, 'a')).toEqual([{ node: 'c' }])
  })

  it('joins across several steps taken out in a row, for every step that led in', () => {
    const doc = chart({ a: ['b'], x: ['b'], b: ['c'], c: ['d'], d: [] })
    const after = deleted(doc, ['b', 'c'])
    expect(links(after, 'a')).toEqual([{ node: 'd' }])
    expect(links(after, 'x')).toEqual([{ node: 'd' }])
    // Only the steps that stay are changed: a step taken out goes as it was.
    const changed = removalOps(doc, ['b', 'c']).flatMap((op) => (op.op === 'update' ? [op.id] : []))
    expect(changed.sort()).toEqual(['a', 'x'])
  })

  it('keeps the other links of a step that led in, in their order', () => {
    const doc = chart({ a: ['x', 'b', 'y'], b: ['c'], c: [], x: [], y: [] })
    expect(links(deleted(doc, ['b']), 'a')).toEqual([{ node: 'x' }, { node: 'c' }, { node: 'y' }])
  })

  it('leaves a gap where it is not clear: after a decision, which led two ways, and after a step that led nowhere', () => {
    const decision = chart({ a: ['b'], b: [{ node: 'c', label: 'yes' }, { node: 'd', label: 'no' }], c: [], d: [] })
    expect(links(deleted(decision, ['b']), 'a')).toBeUndefined()
    // Nothing joined, nothing changed but the removal.
    expect(removalOps(decision, ['b'])).toEqual([{ op: 'remove', id: 'b' }])
    expect(links(deleted(chart({ a: ['b'], b: [] }), ['b']), 'a')).toBeUndefined()
    // Steps taken out that only lead round among themselves lead to no step that stays.
    expect(links(deleted(chart({ a: ['b'], b: ['c'], c: ['b'] }), ['b', 'c']), 'a')).toBeUndefined()
    const round = chart({ a: ['b'], b: ['c'], c: ['d'], d: ['c'] })
    expect(links(deleted(round, ['b', 'c', 'd']), 'a')).toBeUndefined()
    expect(removalOps(round, ['b', 'c', 'd']).filter((op) => op.op !== 'remove')).toEqual([])
  })

  it('never leads a step to itself, nor twice to one step: a link it had already stays as it was', () => {
    // A loop: the step taken out led back to the step before it.
    expect(links(deleted(chart({ a: ['b'], b: ['a'] }), ['b']), 'a')).toBeUndefined()
    const both = chart({ a: [{ node: 'b', label: 'round' }, { node: 'c', label: 'straight' }], b: ['c'], c: [] })
    expect(links(deleted(both, ['b']), 'a')).toEqual([{ node: 'c', label: 'straight' }])
    // Two steps taken out that led to one: one link, the first.
    const two = chart({ a: [{ node: 'b', label: 'first' }, { node: 'x', label: 'second' }], b: ['c'], x: ['c'], c: [] })
    expect(links(deleted(two, ['b', 'x']), 'a')).toEqual([{ node: 'c', label: 'first' }])
    // One joined and one it had already, beside another joined.
    const mixed = chart({ a: [{ node: 'b', label: 'round' }, { node: 'c', label: 'straight' }, 'x'], b: ['c'], c: [], x: ['y'], y: [] })
    expect(links(deleted(mixed, ['b', 'x']), 'a')).toEqual([{ node: 'c', label: 'straight' }, { node: 'y' }])
  })

  it('reads only the steps that led into those taken out, through what points to what, never every block', () => {
    const steps: Record<string, string[]> = {}
    for (let i = 0; i < 2000; i++) steps[`n${i}`] = i + 1 < 2000 ? [`n${i + 1}`] : []
    const doc = chart(steps)
    // As the board's screen does in a quiet moment.
    preparePointers(doc.block)
    const everything = (['forEach', 'list', 'ids', 'pairs', 'find', 'some', 'filter', 'toJSON'] as const).map((name) => vi.spyOn(doc.block, name))
    expect(removalOps(doc, ['n1000'])).toEqual([{ op: 'update', id: 'n999', set: { to: [{ node: 'n1001' }] } }, { op: 'remove', id: 'n1000' }])
    for (const spy of everything) expect(spy).not.toHaveBeenCalled()
  })
})
