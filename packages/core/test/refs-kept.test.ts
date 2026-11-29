// What points to what (the ink on each step, the steps that link to it, the frame that continues in each frame) is
// handed on from one version of a note to the next, so taking a step away finds its ink and its links at once. Taken
// away after a run of changes, after a refused change, and from an older version changed again, a step must go exactly
// as it goes from a note opened afresh, where all of it is worked out from the start.
import { describe, expect, it } from 'vitest'
import { apply, parseDoc, plainOf, type Doc, type Op } from '../src/index.js'
import { BOARD } from './fixtures/index.js'

/** The same note, opened afresh: nothing handed on. */
const afresh = (doc: Doc): Doc => parseDoc(structuredClone(plainOf(doc)))
const remove = (id: string): Op[] => [{ op: 'remove', id }]
const node = (id: string, to: string[], y: number): Op => ({ op: 'add', block: { id, r: 0, type: 'node', page: 'p1', x: 40_000, y, w: 4000, h: 1600, shape: 'box', md: id, ...(to.length > 0 ? { to: to.map((target) => ({ node: target })) } : {}) } })
const ink = (id: string, on: string): Op => ({ op: 'add', block: { id, r: 0, type: 'ink', page: 'p1', x: 40_000, y: 0, w: 1000, h: 500, on, strokes: [{ pts: [0, 0, 128, 500, 400, 128], color: 'red', width: 'm' }] } })

describe('what points to what, handed on from change to change', () => {
  it('takes a step away with its ink and links, as a note opened afresh does', () => {
    // Taking a step away once makes what points to what; each change after hands it on. Made again for each step taken
    // away, since the version a step is taken from hands what points to what on to the next.
    const changed = (): Doc => {
      let doc = apply(BOARD, remove('n1')).doc
      doc = apply(doc, [node('s1', [], 30_000), node('s2', ['s1'], 34_000), ink('k9', 's1')]).doc
      doc = apply(doc, [node('s3', ['s1', 's2'], 38_000)]).doc
      doc = apply(doc, [{ op: 'update', id: 'k9', set: { on: 's2' } }]).doc
      doc = apply(doc, [{ op: 'update', id: 's2', set: { to: [] } }]).doc
      // A step already there linked anew: taking away the step it links to takes the link too.
      return apply(doc, [{ op: 'update', id: 's1', set: { to: [{ node: 's3' }] } }]).doc
    }
    for (const id of ['s1', 's2', 's3']) {
      const doc = changed()
      const kept = apply(doc, remove(id))
      const fresh = apply(afresh(doc), remove(id))
      expect(plainOf(kept.doc)).toEqual(plainOf(fresh.doc))
      expect(kept.inverse).toEqual(fresh.inverse)
    }
  })

  it('makes them again after a refused change, and when an older version is changed again', () => {
    const start = apply(BOARD, remove('n1')).doc
    const next = apply(start, [node('s1', [], 30_000), ink('k9', 's1')]).doc
    // Refused: nothing of it stays, and the next change works from the note as it is.
    expect(() => apply(next, [node('s2', ['nowhere'], 34_000)])).toThrow()
    expect(plainOf(apply(next, remove('s1')).doc)).toEqual(plainOf(apply(afresh(next), remove('s1')).doc))
    // The older version, changed again after the newer one took what points to what from it.
    const other = apply(start, [node('s5', [], 31_000), ink('k5', 's5')]).doc
    expect(plainOf(apply(other, remove('s5')).doc)).toEqual(plainOf(apply(afresh(other), remove('s5')).doc))
    expect(apply(other, remove('s5')).doc.block.has('k5')).toBe(false)
  })
})
