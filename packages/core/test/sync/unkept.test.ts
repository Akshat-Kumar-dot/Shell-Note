// What a note's page leaves as it goes, put into the note again: whichever of its versions was kept in the end, and
// whatever else was done to the note since.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, createDoc, Unkept, unkept, validateDoc, withUnkept, type Doc, type Op } from '../../src/index.js'
import { sameContent } from '../../src/sync/diff.js'
import { Namer, planTransaction, transactions } from '../arbitraries.js'
import { FIXTURES } from '../fixtures/index.js'
import { content } from '../helpers.js'

/** As it is read back from where it was left. */
const left = (...versions: Doc[]): Unkept | undefined => {
  const made = unkept(versions)
  return made && Unkept.parse(JSON.parse(JSON.stringify(made)))
}
const edit = (doc: Doc, ...ops: Op[]): Doc => apply(doc, ops).doc
const words = (id: string, md: string): Op => ({ op: 'update', id, set: { md } })
const md = (doc: Doc, id: string): string | undefined => (doc.block.get(id) as { md?: string } | undefined)?.md
/** The words of every paragraph, in order. */
const all = (doc: Doc): (string | undefined)[] => {
  const frame = doc.block.list().find((block) => block.type === 'frame')!
  return (frame as { kids: string[] }).kids.map((id) => md(doc, id))
}

/** A note of three paragraphs: a, b and c. */
function note(): { doc: Doc; frame: string } {
  const start = createDoc()
  const frame = start.block.ids()[0]!
  const add = (id: string, md: string): Op => ({ op: 'add', block: { id, r: 0, type: 'text', parent: frame, role: 'p', indent: 0, md } })
  return { doc: edit(start, add('a', 'Pack the tent.'), add('b', 'Leave on Friday morning.'), add('c', 'Back by night.')), frame }
}

describe('what a page leaves of a note', () => {
  it('is nothing when nothing has changed since it was kept', () => {
    const { doc } = note()
    expect(unkept([doc])).toBeUndefined()
    expect(unkept([doc, doc, { ...doc, rev: doc.rev + 4 }])).toBeUndefined()
  })

  it('is the change alone, however long the note', () => {
    const { doc } = note()
    const now = edit(doc, words('b', 'Leave on Friday morning, early.'))
    expect(unkept([doc, now])).toEqual({ steps: [{ ops: [words('b', 'Leave on Friday morning, early.')], back: [words('b', 'Leave on Friday morning.')] }] })
  })

  it('goes into the note as it was kept, once: put in again, nothing changes', () => {
    const { doc } = note()
    const now = edit(edit(doc, words('b', 'Leave at once.')), { op: 'remove', id: 'c' })
    const what = left(doc, now)!
    const again = withUnkept(doc, what)!
    expect(content(again)).toEqual(content(now))
    expect(again.rev).toBeGreaterThan(doc.rev)
    expect(withUnkept(again, what)).toBeUndefined()
    expect(withUnkept(now, what)).toBeUndefined()
  })

  it('is whole when the write under way as the page went ended after all: its words are not kept twice', () => {
    const { doc } = note()
    const half = edit(doc, words('b', 'Leave on Friday morning, ear'))
    const now = edit(half, words('b', 'Leave on Friday morning, early.'))
    const what = left(doc, half, now)!
    expect(what.steps).toHaveLength(2)
    for (const kept of [doc, half]) expect(all(withUnkept(kept, what)!)).toEqual(['Pack the tent.', 'Leave on Friday morning, early.', 'Back by night.'])
    expect(withUnkept(now, what)).toBeUndefined()
  })

  it('joins what was changed elsewhere since: another paragraph, other words of the same one, its title', () => {
    const { doc } = note()
    const what = left(doc, edit(doc, words('b', 'Leave on Friday morning, early.')))!
    const elsewhere = edit(doc, words('a', 'Pack the tent and the stove.'), words('b', 'Leave on Monday morning.'), { op: 'update', id: doc.id, set: { title: 'Trip' } })
    const joined = withUnkept(elsewhere, what)!
    expect(all(joined)).toEqual(['Pack the tent and the stove.', 'Leave on Monday morning, early.', 'Back by night.'])
    expect(joined.title).toBe('Trip')
    expect(withUnkept(joined, what)).toBeUndefined()
  })

  it('keeps both where the very same words were changed in two ways', () => {
    const { doc } = note()
    const what = left(doc, edit(doc, words('b', 'Leave on Saturday.')))!
    const joined = withUnkept(edit(doc, words('b', 'Leave on Sunday.')), what)!
    expect(all(joined)).toEqual(['Pack the tent.', 'Leave on Saturday.', 'Leave on Sunday.', 'Back by night.'])
  })

  it('rubs out the stroke rubbed out last, whether that was kept or not, and never another', () => {
    const start = createDoc()
    const page = start.pages[0]!
    const stroke = (x: number) => ({ pts: [x, 0, 128, x + 10, 10, 128], color: 'ink' as const, width: 'm' as const })
    const doc = edit(start, { op: 'add', block: { id: 'ink', r: 0, type: 'ink', page, x: 0, y: 0, w: 100, h: 100, strokes: [stroke(1), stroke(1), stroke(2)] } })
    const typed = edit(doc, { op: 'update', id: doc.id, set: { title: 'Drawn' } })
    const now = edit(typed, { op: 'stroke', id: 'ink', at: 0, remove: true })
    const strokes = (doc: Doc) => (doc.block.get('ink') as { strokes: unknown[] }).strokes
    const what = left(doc, typed, now)!
    for (const kept of [doc, typed]) expect(strokes(withUnkept(kept, what)!)).toEqual([stroke(1), stroke(2)])
    expect(withUnkept(now, what)).toBeUndefined()
    // Drawn on elsewhere since it was kept: there are as many as before, and still no other is rubbed out.
    const more = edit(now, { op: 'stroke', id: 'ink', at: 2, add: stroke(9) })
    const then = strokes(withUnkept(more, left(typed, now)!) ?? more)
    expect(then).toHaveLength(3)
    expect(then).toEqual(expect.arrayContaining([stroke(1), stroke(2), stroke(9)]))
  })

  it('leaves out only what no longer has a place: a paragraph taken out since, not the one beside it', () => {
    const { doc, frame } = note()
    const what = left(doc, edit(doc, words('b', 'Leave at once.'), words('c', 'Back by noon.'), { op: 'add', block: { id: 'd', r: 0, type: 'text', parent: frame, role: 'p', indent: 0, md: 'Call home.' } }))!
    expect(all(withUnkept(edit(doc, { op: 'remove', id: 'b' }), what)!)).toEqual(['Pack the tent.', 'Back by noon.', 'Call home.'])
    const alone = left(doc, edit(doc, words('b', 'Leave at once.')))!
    expect(withUnkept(edit(doc, { op: 'remove', id: 'b' }), alone)).toBeUndefined()
  })

  it('any changes, in any of the note’s versions, give the note as it was when its page went', () => {
    const plan = fc.tuple(transactions, transactions)
    fc.assert(
      fc.property(fc.constantFrom(...Object.values(FIXTURES)), plan, (start, [first, second]) => {
        const namer = new Namer()
        const run = (from: Doc, plan: typeof first): Doc => plan.reduce((doc, seeds) => { const { ops } = planTransaction(namer, doc, seeds); return ops.length > 0 ? apply(doc, ops).doc : doc }, from)
        const half = run(start, first)
        const now = run(half, second)
        const what = left(start, half, now)
        if (!what) {
          expect(sameContent(start, now)).toBe(true)
          return
        }
        for (const kept of [start, half, now]) {
          const again = withUnkept(kept, what) ?? kept
          expect(content(again)).toEqual(content(now))
          validateDoc(JSON.parse(JSON.stringify(again)))
        }
      }),
      { numRuns: 150 },
    )
  })

  it('any changes made elsewhere since leave a note that can be opened, and taken in once', () => {
    fc.assert(
      fc.property(fc.constantFrom(...Object.values(FIXTURES)), transactions, transactions, (start, here, there) => {
        const namer = new Namer()
        const run = (from: Doc, plan: typeof here): Doc => plan.reduce((doc, seeds) => { const { ops } = planTransaction(namer, doc, seeds); return ops.length > 0 ? apply(doc, ops).doc : doc }, from)
        const what = left(start, run(start, here))
        if (!what) return
        const other = run(start, there)
        const joined = withUnkept(other, what)
        if (!joined) return
        validateDoc(JSON.parse(JSON.stringify(joined)))
        const twice = withUnkept(joined, what)
        if (twice) validateDoc(JSON.parse(JSON.stringify(twice)))
      }),
      { numRuns: 150 },
    )
  })
})
