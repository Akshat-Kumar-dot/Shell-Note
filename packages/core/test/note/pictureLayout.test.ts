// How a picture lies: each layout to each other as one change, undone whole; where a picture leaving its text goes on
// the page, and where one coming off the page goes in the text; and the command that says it in words.
import { describe, expect, it } from 'vitest'
import { apply } from '../../src/apply.js'
import { idTaken } from '../../src/ids.js'
import { compileNote, type NoteInput } from '../../src/note/compile.js'
import { pictureLayoutOf, layoutOps, PICTURE_LAYOUTS, placeInText, type OnPage, type PictureLayout } from '../../src/note/pictureLayout.js'
import { estimatedLay } from '../../src/pages/run.js'
import { SCHEMA_VERSION, type Block, type Doc } from '../../src/schema/doc.js'
import { validateDoc } from '../../src/validate/doc.js'

type Picture = Extract<Block, { type: 'image' }>

const words = (id: string, parent = 'f'): Block => ({ id, r: 0, type: 'text', parent, role: 'p', indent: 0, md: 'Waves carry energy from place to place without carrying matter with them.' }) as Block
const text = (kids: string[], more: Record<string, unknown> = {}): Block => ({ id: 'f', r: 0, type: 'frame', page: 'p', x: 2000, y: 2000, w: 17000, h: 20000, kids, ...more }) as Block
/** A picture twice as wide as it is high: 170 mm of text shows it at its own 100 mm. */
const picture = (more: Record<string, unknown>): Block => ({ id: 'i', r: 0, type: 'image', asset: 'ab12', ...more }) as Block

function note(blocks: Block[], page: Record<string, unknown> = {}): Doc {
  const free = blocks.filter((block) => 'page' in block).map((block) => block.id)
  return validateDoc({
    v: SCHEMA_VERSION,
    id: 'd1',
    title: 'Waves',
    rev: 1,
    pages: ['p'],
    page: { p: { id: 'p', w: 21000, h: 29700, bg: 'blank', free, ...page } },
    block: Object.fromEntries(blocks.map((block) => [block.id, block])),
    asset: { ab12: { mime: 'image/png', w: 378, h: 189, bytes: 10 } },
    rules: [],
  })
}
const inText = (more: Record<string, unknown> = {}, page?: Record<string, unknown>): Doc => note([text(['a', 'i', 'b']), words('a'), picture({ parent: 'f', ...more }), words('b')], page)
const onPage = (more: Record<string, unknown> = {}, page?: Record<string, unknown>): Doc => note([text(['a', 'b']), words('a'), words('b'), picture({ page: 'p', x: 3000, y: 2100, w: 8500, h: 4250, ...more })], page)

const lay = (doc: Doc, layout: PictureLayout, place?: OnPage): Doc => {
  const ops = layoutOps(doc, 'i', layout, estimatedLay(doc), () => 'new1', place)
  const { doc: after, inverse } = apply(doc, ops)
  // One change, undone whole.
  expect(apply(after, inverse).doc.block.get('i')).toEqual({ ...doc.block.get('i'), r: expect.any(Number) })
  return after
}
const pictureOf = (doc: Doc): Picture => doc.block.get('i') as Picture
const kids = (doc: Doc, id = 'f'): string[] => (doc.block.get(id) as { kids: string[] }).kids

describe('how a picture lies', () => {
  it('goes from each layout to each other', () => {
    const from: Record<PictureLayout, Doc> = { text: inText(), left: inText({ wrap: 'left' }), right: inText({ wrap: 'right' }), behind: onPage({ behind: true }), front: onPage() }
    for (const now of PICTURE_LAYOUTS) {
      expect(pictureLayoutOf(pictureOf(from[now]))).toBe(now)
      for (const next of PICTURE_LAYOUTS) expect(pictureLayoutOf(pictureOf(lay(from[now], next)))).toBe(next)
      expect(layoutOps(from[now], 'i', now, estimatedLay(from[now]), () => 'new1')).toEqual([])
    }
  })

  it('put at a side, leaves the words room: a wide one is made narrower, any other keeps its width', () => {
    expect(pictureOf(lay(inText({ width: 1000 }), 'left'))).toMatchObject({ wrap: 'left', width: 400 })
    expect(pictureOf(lay(inText({ width: 550 }), 'right'))).toMatchObject({ wrap: 'right', width: 550 })
    expect(pictureOf(lay(inText(), 'left'))).not.toHaveProperty('width')
    expect(pictureOf(lay(inText({ wrap: 'left', width: 300 }), 'text'))).toMatchObject({ width: 300 })
    expect(pictureOf(lay(inText({ wrap: 'left', width: 300 }), 'text'))).not.toHaveProperty('wrap')
  })

  it('leaves its text for the page where it lay, at the size it was drawn, and leaves its width in the text behind', () => {
    const doc = inText({ width: 500 })
    const place = placeInText(doc, 'i', estimatedLay(doc))!
    expect(place).toMatchObject({ page: 'p', x: 2000 + 4250, w: 8500, h: 4250 })
    expect(place.y).toBeGreaterThan(2400)
    expect(place.y).toBeLessThan(4500)
    const after = lay(doc, 'behind')
    expect(pictureOf(after)).toMatchObject({ page: 'p', x: place.x, y: place.y, w: 8500, h: 4250, behind: true })
    expect(pictureOf(after)).not.toHaveProperty('width')
    expect(kids(after)).toEqual(['a', 'b'])
    // Where it is drawn, when that is known.
    expect(pictureOf(lay(doc, 'front', { page: 'p', x: 5000, y: 6000, w: 8000, h: 4000 }))).toMatchObject({ x: 5000, y: 6000, w: 8000, h: 4000 })
  })

  it('at the right of its text, leaves it from there', () => {
    const doc = inText({ wrap: 'right', width: 300 })
    expect(placeInText(doc, 'i', estimatedLay(doc))).toMatchObject({ x: 2000 + 17000 - 5100, w: 5100, h: 2550 })
  })

  it('leaves an empty paragraph to type in when it was all its text held', () => {
    const after = lay(note([text(['i']), picture({ parent: 'f' })]), 'behind')
    expect(kids(after)).toEqual(['new1'])
    expect(after.block.get('new1')).toMatchObject({ type: 'text', role: 'p', md: '' })
  })

  it('comes off the page into the text it lies over, before the block it lies above, as wide as it was', () => {
    const top = lay(onPage(), 'text')
    expect(kids(top)).toEqual(['i', 'a', 'b'])
    expect(pictureOf(top)).toMatchObject({ parent: 'f', width: 500 })
    expect(kids(lay(onPage({ y: 15000 }), 'left'))).toEqual(['a', 'b', 'i'])
    expect(pictureOf(lay(onPage({ w: 17000, h: 8500 }), 'right'))).toMatchObject({ wrap: 'right', width: 400 })
    // Behind and in its place are the page's: they stay there.
    expect(pictureOf(lay(onPage({ behind: true }), 'text'))).not.toHaveProperty('behind')
  })

  it('goes into the nearest text, and into one of its own where the page has none', () => {
    const two = note([text(['a'], { w: 7000 }), words('a'), { ...text(['c']), id: 'g', x: 11000, w: 8000 } as Block, words('c', 'g'), picture({ page: 'p', x: 12000, y: 2100, w: 4000, h: 2000 })])
    expect(pictureOf(lay(two, 'text'))).toMatchObject({ parent: 'g', width: 500 })
    const none = lay(note([picture({ page: 'p', x: 3000, y: 7000, w: 8500, h: 4250 })]), 'text')
    expect(none.block.get('new1')).toMatchObject({ type: 'frame', page: 'p', x: 2000, y: 7000, w: 17000, kids: ['i'] })
  })
})

describe('picture.layout', () => {
  const run = (doc: Doc, input: NoteInput) => {
    const compiled = compileNote(doc, 'picture.layout', { block: 'the picture', ...input }, { page: 1, made: [], taken: (id) => idTaken(doc, id) })
    return { ...compiled, doc: apply(doc, compiled.ops).doc }
  }

  it('lays a picture as it is told, and says so', () => {
    const { doc, said } = run(inText(), { layout: 'right' })
    expect(pictureOf(doc).type === 'image' && pictureLayoutOf(pictureOf(doc))).toBe('right')
    expect(said).toBe('i is at the right of the text, the words beside it')
    expect(run(inText(), { layout: 'text' }).said).toBe('i is in the text, on a line of its own already: nothing changed')
  })

  it('keeps one in its place on the page, where it could move with the words', () => {
    const long = { long: true }
    const stays = run(onPage({}, long), { stay: true })
    expect(pictureOf(stays.doc)).toMatchObject({ fixed: true })
    expect(stays.said).toBe('i stays in its place')
    expect(pictureOf(run(stays.doc, { stay: false }).doc)).not.toHaveProperty('fixed')
    expect(pictureOf(run(inText({}, long), { layout: 'behind', stay: true }).doc)).toMatchObject({ behind: true, fixed: true })
    // On A4 pages, one in front of the words; one behind them always stays.
    expect(pictureOf(run(onPage(), { stay: true }).doc)).toMatchObject({ fixed: true })
    expect(() => run(onPage({ behind: true }), { stay: true })).toThrow('it always stays')
    expect(() => run(inText(), { layout: 'behind', stay: true })).toThrow('it always stays')
    expect(() => run(inText({}, long), { stay: true })).toThrow('endless sheet')
    expect(() => run(inText(), {})).toThrow('Say how it lies')
  })
})
