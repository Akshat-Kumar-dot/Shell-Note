// File format version 11 (23 December 2026): the name a board's step has in its flowchart's code. Only a new, optional
// field: a board whose steps have none is written as the version it was, so an older app still opens it.
import { describe, expect, it } from 'vitest'
import { apply, fromFiles, merge, nodesOn, parseDoc, sameContent, SCHEMA_VERSION, toFiles, writtenVersion, type Doc, type Op } from '../src/index.js'
import { BOARD, MIXED, PHYSICS } from './fixtures/index.js'
import { asJson, expectError, step } from './helpers.js'

const [one, two] = nodesOn(BOARD, BOARD.pages[0]!)
const name = (id: string, to: string | null): Op => ({ op: 'update', id, set: { name: to } })
const nameOf = (doc: Doc, id: string): unknown => (doc.block.get(id) as { name?: string }).name

describe('file format version 11', () => {
  it('is the version, and opens a version 10 note unchanged but for its version', () => {
    expect(SCHEMA_VERSION).toBe(11)
    for (const note of [PHYSICS, MIXED, BOARD]) expect(parseDoc({ ...asJson(note), v: 10 })).toEqual(note)
  })

  it('is written only for a board with a step that has a name', () => {
    expect(writtenVersion(BOARD)).toBe(6)
    const after = step(BOARD, [name(one!.id, 'A')]).doc
    expect(writtenVersion(after)).toBe(11)
    expect(toFiles(after)['doc.json']).toMatch(/"v": 11,/u)
    expect(sameContent(fromFiles(toFiles(after)), after)).toBe(true)
    expect(writtenVersion(step(after, [name(one!.id, null)]).doc)).toBe(6)
  })

  it('holds a name the code can hold, in any script', () => {
    for (const good of ['A', 'step-1', 'v1.2', '開始', 'चरण', 's_2']) expect(nameOf(apply(BOARD, [name(one!.id, good)]).doc, one!.id)).toBe(good)
    for (const bad of ['', 'two words', 'A--B', '-a', 'a]', 'a.', 'x'.repeat(65)]) expectError(() => apply(BOARD, [name(one!.id, bad)]), 'bad_shape', /name/u)
  })

  it('merges a name given on one device with words typed on another', () => {
    const [mine, theirs] = [apply(BOARD, [name(one!.id, 'A')]).doc, apply(BOARD, [name(two!.id, 'B'), { op: 'update', id: one!.id, set: { md: 'Begin' } }]).doc]
    const merged = merge(mine, theirs, { base: BOARD, first: 'mine' }).doc
    expect(merged.block.get(one!.id)).toMatchObject({ name: 'A', md: 'Begin' })
    expect(nameOf(merged, two!.id)).toBe('B')
  })
})
