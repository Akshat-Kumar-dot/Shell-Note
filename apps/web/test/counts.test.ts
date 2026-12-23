// The status line's counts of a note's words and steps, kept from one change to the next: on random changes to a note
// of pages, to a board and to a canvas, with their undos, they come out exactly as counting every block again.
import { describe, expect, it } from 'vitest'
import { apply, ValidationError, type Block, type Doc, type Op } from '@shellnote/core'
import { BOARD, CANVAS, MIXED } from '../../../packages/core/test/fixtures/index.js'
import { cloneDoc } from '../../../packages/core/test/helpers.js'
import { countChange, countsOf, wordsIn } from '../src/counts.js'

/** Every block counted again, as the status line counted before. */
const whole = (doc: Doc): { words: number; steps: number } => ({
  words: doc.block.list().reduce((sum, block) => sum + wordsIn(block), 0),
  steps: doc.block.list().filter((block) => (doc.canvas ? !['area', 'ink'].includes(block.type) && 'page' in block : block.type === 'node')).length,
})

/** A seeded random number from 0 up to 1, the same for the same seed. */
function randomFrom(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const WORDS = ['one', 'two words', '  spaced  out ', 'Σίσυφος', 'x', '', 'a\tb', '**bold** and _soft_']

/** A random change to `doc`: words typed or cut in a block, a block added or taken away. */
function changeOf(doc: Doc, random: () => number, n: number): Op[] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  const blocks = doc.block.list()
  const said = blocks.filter((block): block is Extract<Block, { md: string }> => 'md' in block && typeof block.md === 'string')
  const kind = random()
  if (kind < 0.45 && said.length > 0) {
    const block = pick(said)
    const at = Math.floor(random() * (block.md.length + 1))
    const del = Math.floor(random() * Math.min(4, block.md.length - at + 1))
    return [{ op: 'splice', id: block.id, field: 'md', at, del, ins: pick(WORDS) }]
  }
  if (kind < 0.7 && blocks.length > 0) return [{ op: 'remove', id: pick(blocks).id }]
  const id = `new${n}`
  if (doc.kind === 'board' && !doc.canvas) return [{ op: 'add', block: { id, r: 0, type: 'node', page: doc.pages[0]!, x: Math.floor(random() * 40000), y: Math.floor(random() * 40000), w: 4000, h: 1600, shape: 'box', md: pick(WORDS) } as Block }]
  if (doc.canvas && kind < 0.85) {
    const at = { page: doc.pages[0]!, x: Math.floor(random() * 40000), y: Math.floor(random() * 40000), w: 6000, h: 2000 }
    return [{ op: 'add', block: { id, r: 0, ...at, ...(random() < 0.5 ? { type: 'frame' } : { type: 'area', name: pick(WORDS) }) } as Block }]
  }
  const frames = blocks.filter((block) => block.type === 'frame')
  if (frames.length === 0) return []
  return [{ op: 'add', block: { id, r: 0, type: 'text', parent: pick(frames).id, role: 'p', md: pick(WORDS) } as Block }]
}

describe("the status line's counts", () => {
  for (const [name, start] of [['a note of pages', MIXED], ['a board', BOARD], ['a canvas', CANVAS]] as const) {
    it(`of ${name}, kept from change to change, are those of counting every block again`, () => {
      const random = randomFrom(name.length * 7919)
      let doc = start
      expect(countsOf(doc)).toEqual(whole(doc))
      const undos: Op[][] = []
      let made = 0
      for (let n = 0; n < 400; n++) {
        let next: { doc: Doc; inverse: Op[]; changed: string[] }
        try {
          next = random() < 0.25 && undos.length > 0 ? { ...apply(doc, undos.pop()!), inverse: [] } : apply(doc, changeOf(doc, random, n))
        } catch (error) {
          if (error instanceof ValidationError) continue
          throw error
        }
        if (next.inverse.length > 0) undos.push(next.inverse)
        countChange(doc, next.doc, next.changed)
        doc = next.doc
        made++
        expect(countsOf(doc)).toEqual(whole(doc))
      }
      // Most of the random changes are ones apply takes, so the counts are held to many.
      expect(made).toBeGreaterThan(250)
    })
  }

  it('of a note never counted are counted whole, from no change', () => {
    const after = apply(BOARD, [{ op: 'splice', id: 'n1', field: 'md', at: 0, del: 0, ins: 'Now ' }])
    const fresh = cloneDoc(BOARD)
    countChange(fresh, after.doc, after.changed)
    expect(countsOf(after.doc)).toEqual(whole(after.doc))
  })
})
