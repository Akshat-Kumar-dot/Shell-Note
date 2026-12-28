// File format version 12 (28 December 2026): what lies over words on a note's pages may be fastened to them, so that a
// circle round a word goes with it, to the next page too. No new field: `tie` was there already, for an endless sheet.
// A note whose pages hold nothing fastened is written as before, so an older app opens it.
import { describe, expect, it } from 'vitest'
import { apply, fromFiles, joinPages, parseDoc, SCHEMA_VERSION, structureProblems, toFiles, writtenVersion, type Block, type Op } from '../src/index.js'
import { BOARD, MIXED, PHYSICS } from './fixtures/index.js'
import { asJson, expectError, step } from './helpers.js'

const ink = (id: string, more: Record<string, unknown> = {}): Block =>
  ({ id, r: 0, type: 'ink', page: 'w1', x: 3000, y: 5000, w: 1000, h: 1000, strokes: [{ pts: [0, 0, 128, 1000, 1000, 128], color: 'ink', width: 'm' }], ...more }) as Block
const over = { text: 'p1', at: 'over', char: 0, dx: -100, dy: -50 } as const
const add = (block: Block): Op => ({ op: 'add', block })
const tied = apply(MIXED, [add(ink('i1', { tie: over }))]).doc

describe('file format version 12', () => {
  it('is the version, and opens a version 11 note unchanged but for its version', () => {
    expect(SCHEMA_VERSION).toBe(12)
    for (const doc of [MIXED, PHYSICS, BOARD]) expect(parseDoc({ ...asJson(doc), v: 11 })).toEqual(doc)
  })

  it('is written only for a note with something fastened on its pages', () => {
    expect(writtenVersion(tied)).toBe(12)
    expect(writtenVersion({ ...asJson(tied) })).toBe(12)
    expect(toFiles(tied)['doc.json']).toMatch(/"v": 12,/u)
    expect(fromFiles(toFiles(tied)).block.get('i1')).toEqual(tied.block.get('i1'))
    expect(writtenVersion(MIXED)).toBe(6)
    // On an endless sheet it is version 9 still.
    expect(writtenVersion(joinPages(tied))).toBe(9)
    expect(writtenVersion(apply(tied, [{ op: 'remove', id: 'i1' }]).doc)).toBe(6)
  })

  it('takes only what lies over words, and never a text box; on a board, nothing', () => {
    step(MIXED, [add(ink('i1', { tie: over }))])
    // The word may be on another page than the thing's: a text runs on from page to page.
    step(MIXED, [add(ink('i1', { page: MIXED.pages[1]!, tie: over }))])
    expectError(() => apply(MIXED, [add(ink('i1', { tie: { text: 'p1', at: 'below', dx: 0, dy: 0 } }))]), 'wrong_type', /only what lies over words/u)
    expectError(() => apply(MIXED, [add(ink('i1', { tie: { ...over, at: 'beside' } }))]), 'wrong_type', /leave tie out/u)
    const box = { id: 'fz', r: 0, type: 'frame', page: 'w1', x: 3000, y: 5000, w: 3000, h: 1000, kids: [], tie: over } as unknown as Block
    expectError(() => apply(MIXED, [add(box)]), 'wrong_type', /stays where it lies/u)
    const board = BOARD.pages[0]!
    const step1 = BOARD.block.list().find((block) => block.type === 'node')!.id
    expectError(() => apply(BOARD, [add(ink('i1', { page: board, tie: { ...over, text: step1 } }))]), 'wrong_type', /on a board/u)
    const json = asJson(tied)
    expect(structureProblems({ ...json, block: { ...json.block, i1: ink('i1', { tie: { ...over, at: 'beside' } }) } })).toEqual(['block i1 is fastened to p1, as what lies beside its words, on a page of paper'])
  })
})
