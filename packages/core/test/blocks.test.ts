// A note's blocks kept in parts (blocks.ts): what they hold and the order they give it always as a plain object of the
// same blocks would, through any run of blocks put in and taken out; the version before a change never changes; and a
// copy as plain data goes through JSON, never quietly through the browser's own copying.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { arrayIndex, Blocks, createDoc, plainOf, writtenVersion, type Block } from '../src/index.js'

const text = (id: string, md = id): Block => ({ id, r: 0, type: 'text', parent: 'f1', role: 'p', indent: 0, md })

/** Ids as a note's are, with some that are array indices ("12", "0") and some that only look like them ("012"). */
const ids = fc.oneof(fc.constantFrom('a', 'b', 'c', 'n1', 'n2', 'x7V2D4EC', '0', '1', '12', '007', '4294967294', '4294967295'), fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9_-]{0,5}$/u))
type Step = { put: string; md: string } | { drop: string }
const steps = fc.array(fc.oneof(fc.record({ put: ids, md: fc.string({ maxLength: 3 }) }), fc.record({ drop: ids })), { maxLength: 400 })

/** The same steps on a plain object and on the blocks, in one change or one at a time. */
function run(list: readonly Step[], oneChange: boolean): { plain: Record<string, Block>; blocks: Blocks; versions: [Blocks, Record<string, Block>][] } {
  const plain: Record<string, Block> = {}
  let blocks = Blocks.EMPTY
  const versions: [Blocks, Record<string, Block>][] = []
  const editing = oneChange ? blocks.edit() : undefined
  for (const step of list) {
    if ('put' in step) plain[step.put] = text(step.put, step.md)
    else delete plain[step.drop]
    if (editing) {
      if ('put' in step) editing.set(step.put, text(step.put, step.md))
      else editing.delete(step.drop)
    } else {
      blocks = 'put' in step ? blocks.with(text(step.put, step.md)) : blocks.without(step.drop)
      versions.push([blocks, { ...plain }])
    }
  }
  return { plain, blocks: editing ? editing.freeze() : blocks, versions }
}

describe('a note’s blocks in parts', () => {
  it('hold and give what a plain object of the same blocks does, in its order, through any run of changes', () => {
    fc.assert(
      fc.property(steps, fc.boolean(), (list, oneChange) => {
        const { plain, blocks } = run(list, oneChange)
        expect(blocks.ids()).toEqual(Object.keys(plain))
        expect(blocks.list()).toEqual(Object.values(plain))
        expect(blocks.pairs()).toEqual(Object.entries(plain))
        expect(blocks.size).toBe(Object.keys(plain).length)
        expect(JSON.stringify(blocks)).toBe(JSON.stringify(plain))
        // Ranked, they come in the same order.
        expect([...Object.keys(plain)].sort((a, b) => blocks.rank(a)! - blocks.rank(b)!)).toEqual(Object.keys(plain))
        for (const step of list) {
          const id = 'put' in step ? step.put : step.drop
          expect(blocks.get(id)).toEqual(Object.hasOwn(plain, id) ? plain[id] : undefined)
          expect(blocks.has(id)).toBe(Object.hasOwn(plain, id))
        }
      }),
      { numRuns: 300 },
    )
  })

  it('never change once made: every version before a change still holds what it held', () => {
    fc.assert(
      fc.property(steps, (list) => {
        const { versions } = run(list, false)
        for (const [blocks, plain] of versions) expect(blocks.pairs()).toEqual(Object.entries(plain))
      }),
      { numRuns: 100 },
    )
  })

  it('are made whole again when most slots are empty, still in their order', () => {
    let blocks = Blocks.from(Array.from({ length: 1000 }, (_, i) => text(`b${i}`)))
    for (let i = 0; i < 1000; i += 1) if (i % 10 !== 0) blocks = blocks.without(`b${i}`)
    blocks = blocks.with(text('b5'))
    expect(blocks.ids()).toEqual([...Array.from({ length: 100 }, (_, i) => `b${i * 10}`), 'b5'])
    expect(blocks.get('b990')).toEqual(text('b990'))
    expect(blocks.get('b991')).toBeUndefined()
  })

  it('share every part a change does not touch, so a change on 50,000 blocks costs what it touches', () => {
    const many = Blocks.from(Array.from({ length: 50_000 }, (_, i) => text(`b${i}`)))
    const one = many.with(text('b25000', 'changed'))
    expect(one.get('b25000')).toEqual(text('b25000', 'changed'))
    expect(many.get('b25000')).toEqual(text('b25000'))
    expect(one.get('b0')).toBe(many.get('b0'))
    // A thousand changes, each its own version, in far less time than copying the blocks a thousand times would take.
    const before = performance.now()
    let blocks = many
    for (let i = 0; i < 1000; i++) blocks = blocks.with(text(`b${(i * 37) % 50_000}`, `${i}`))
    expect(performance.now() - before).toBeLessThan(500)
    expect(blocks.size).toBe(50_000)
  })

  it('say what changed from any version to any other, however far apart, as looking at every block would', () => {
    fc.assert(
      fc.property(steps, fc.nat(), fc.nat(), (list, a, b) => {
        const versions = [Blocks.EMPTY, ...run(list, false).versions.map(([blocks]) => blocks)]
        const [before, after] = [versions[a % versions.length]!, versions[b % versions.length]!]
        const all = new Set([...before.ids(), ...after.ids()])
        expect(after.changedFrom(before).sort()).toEqual([...all].filter((id) => before.get(id) !== after.get(id)).sort())
        expect(after.changedFrom(after)).toEqual([])
      }),
      { numRuns: 300 },
    )
    // Made whole again in between, where every block has another place.
    let blocks = Blocks.from(Array.from({ length: 1000 }, (_, i) => text(`b${i}`)))
    const before = blocks
    for (let i = 0; i < 900; i++) blocks = blocks.without(`b${i}`)
    blocks = blocks.with(text('b950', 'changed'))
    expect(blocks.changedFrom(before).sort()).toEqual([...Array.from({ length: 900 }, (_, i) => `b${i}`), 'b950'].sort())
  })

  it('say what changed on 50,000 blocks without looking at them all', () => {
    const many = Blocks.from(Array.from({ length: 50_000 }, (_, i) => text(`b${i}`)))
    const one = many.edit().set('b25000', text('b25000', 'changed')).set('new', text('new')).delete('b7').freeze()
    expect(one.changedFrom(many).sort()).toEqual(['b25000', 'b7', 'new'])
    const times = Array.from({ length: 200 }, () => {
      const before = performance.now()
      one.changedFrom(many)
      return performance.now() - before
    })
    // Some 0.02 ms each; looking at every block takes 2 ms and more. The quickest, whatever else the computer is doing.
    expect(Math.min(...times)).toBeLessThan(0.5)
  })

  it('are kept in lists that are the very same ones where nothing changed, in the note’s order', () => {
    const many = Blocks.from([text('7'), ...Array.from({ length: 5000 }, (_, i) => text(`b${i}`)), text('3')])
    const all = (blocks: Blocks) => blocks.lists().flat().filter((block) => block !== undefined)
    expect(all(many)).toEqual(many.list())
    expect(many.lists().every((list, at) => list === many.lists()[at])).toBe(true)
    const one = many.edit().set('b2500', text('b2500', 'changed')).delete('b7').freeze()
    expect(all(one)).toEqual(one.list())
    const before = new Set(many.lists())
    expect(one.lists().filter((list) => !before.has(list))).toHaveLength(2)
    // The whole numbers come first, in a list of their own.
    expect(many.with(text('5')).lists()[0]!.map((block) => block!.id)).toEqual(['3', '5', '7'])
    expect(() => many.edit().lists()).toThrow(/being changed/u)
  })

  it('need the version that holds them all, the same counted by their lists as one by one', () => {
    const doc = createDoc()
    const kinds: ((id: string) => Block)[] = [
      (id) => text(id),
      (id) => ({ id, r: 0, type: 'area', page: doc.pages[0]!, x: 0, y: 0, w: 5000, h: 5000, name: 'Week 1' }),
      (id) => ({ ...text(id), above: 500 }) as Block,
      (id) => ({ id, r: 0, type: 'table', parent: 'f', cols: [3000], header: 'none', rows: [['a']], heights: [900] }) as unknown as Block,
      (id) => ({ id, r: 0, type: 'node', page: doc.pages[0]!, x: 0, y: 0, w: 3000, h: 1500, shape: 'box', md: 'A', name: 'start' }) as Block,
    ]
    const seen = new Set<number>()
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.nat(2000), fc.nat(kinds.length - 1)), { maxLength: 4 }), (put) => {
        let block = Blocks.from(Array.from({ length: 2000 }, (_, i) => text(`b${i}`)))
        for (const [at, kind] of put) {
          block = block.with(kinds[kind]!(`b${at}`))
          const now = { ...doc, block }
          const version = writtenVersion(now)
          expect(version).toBe(writtenVersion(plainOf(now)))
          seen.add(version)
        }
      }),
      { numRuns: 60 },
    )
    expect([...seen].sort((a, b) => a - b)).toEqual([6, 7, 8, 10, 11])
  })

  it('are changed only while being changed, and never by the browser’s own copying', () => {
    const blocks = Blocks.from([text('a')])
    expect(() => blocks.set('b', text('b'))).toThrow(/never change/u)
    expect(() => blocks.delete('a')).toThrow(/never change/u)
    const editing = blocks.edit()
    expect(editing.changing).toBe(true)
    editing.set('b', text('b'))
    expect(editing.freeze().changing).toBe(false)
    expect(blocks.ids()).toEqual(['a'])
    // As data, a note's blocks go through JSON; copied as they are, the browser refuses rather than copy none of them.
    expect(() => structuredClone(blocks)).toThrow()
    expect(JSON.parse(JSON.stringify({ block: blocks }))).toEqual({ block: { a: text('a') } })
  })

  it('know an array index as JavaScript does', () => {
    expect(['0', '12', '4294967294'].map(arrayIndex)).toEqual([0, 12, 4294967294])
    expect(['007', '4294967295', '1e3', '-1', '12a', ''].map(arrayIndex)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined])
    expect(Blocks.of({ b: text('b'), 12: text('12'), a: text('a'), 3: text('3') }).ids()).toEqual(['3', '12', 'b', 'a'])
  })

  it('find, test and choose blocks in their order', () => {
    const blocks = Blocks.from([text('a', 'one'), text('b', 'two'), text('c', 'one')])
    expect(blocks.find((block) => block.type === 'text' && block.md === 'one')?.id).toBe('a')
    expect(blocks.some((block) => block.id === 'c')).toBe(true)
    expect(blocks.filter((block) => block.type === 'text' && block.md === 'one').map((block) => block.id)).toEqual(['a', 'c'])
  })
})
