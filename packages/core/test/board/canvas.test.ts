// A canvas (version 11): what it may hold, its arrows from side to side, its groups, the order it is read in, and what a
// hand makes on it.
import { describe, expect, it } from 'vitest'
import { stepsOf } from '../steps.js'
import {
  alongWith, apply, arrowRoute, become, besideCard, canvasOrder, CanvasLinks, CARD, cardAt, cardUnder, colourOps, createDoc, drawArrowOps, facing, fromFiles, heldBy, linksOf, merge, moveArrowOps, moveCardOps,
  newCardOps, outline, parseDoc, penOnBoard, plainOf, readBlocks, roomNear, roundCards,
  sameContent, sideNear, sidesBetween, structureProblems, toFiles, writtenVersion, type AreaBlock, type Block, type Box, type Doc, type Frame, type Op,
} from '../../src/index.js'
import { BOARD, CANVAS, MIXED } from '../fixtures/index.js'
import { asJson, expectError, step } from '../helpers.js'

const PAGE = 'p1'
const box = (x: number, y: number, w = 6500, h = 2000) => ({ x, y, w, h })
const card = (id: string, x: number, y: number, more: Record<string, unknown> = {}): Op => ({ op: 'add', block: { id, r: 0, type: 'frame', page: PAGE, ...box(x, y), kids: [], ...more } as Block })
const group = (id: string, x: number, y: number, w: number, h: number, more: Record<string, unknown> = {}): Op => ({ op: 'add', block: { id, r: 0, type: 'area', page: PAGE, x, y, w, h, name: id, ...more } as Block })
/** A canvas with these on it, its page called p1. */
function canvas(...ops: Op[]): Doc {
  const made = asJson(createDoc({ title: 'Plan', canvas: true }))
  const old = made.pages[0]!
  const doc = parseDoc({ ...made, pages: [PAGE], page: { [PAGE]: { ...made.page[old]!, id: PAGE } } })
  return ops.length === 0 ? doc : apply(doc, ops).doc
}
const to = (doc: Doc, id: string) => linksOf(doc.block.get(id))

describe('a canvas', () => {
  it('is a board that says so, written as version 11, and is one for good', () => {
    const doc = canvas()
    expect(doc).toMatchObject({ kind: 'board', canvas: true })
    expect(writtenVersion(doc)).toBe(11)
    expect(sameContent(fromFiles(toFiles(CANVAS)), CANVAS)).toBe(true)
    expect(toFiles(CANVAS)['doc.json']).toMatch(/"canvas": true/u)
    // A flowchart is written as before.
    expect(writtenVersion(createDoc({ board: true }))).toBe(6)
    expectError(() => apply(doc, [{ op: 'update', id: doc.id, set: { canvas: null } }]), 'bad_field')
    expect(structureProblems({ ...asJson(MIXED), canvas: true })).toContain('the note says it is a canvas, and it is not a board')
  })

  it('holds cards, and no steps; and a flowchart holds no cards', () => {
    const node: Op = { op: 'add', block: { id: 'n9', r: 0, type: 'node', page: PAGE, ...box(0, 0), shape: 'box', md: '' } }
    expectError(() => apply(canvas(), [node]), 'wrong_type', /canvas, which holds cards/u)
    const embed: Op = { op: 'add', block: { id: 'e9', r: 0, type: 'embed', page: PAGE, ...box(0, 90_000), note: 'ph1', name: 'Notes' } }
    expect(apply(canvas(), [embed]).doc.block.has('e9')).toBe(true)
    expectError(() => apply(BOARD, [embed]), 'wrong_type', /sits on a canvas/u)
    expectError(() => apply(MIXED, [{ ...embed, block: { ...embed.block, page: MIXED.pages[0]! } as Block }]), 'wrong_type')
    for (const field of [{ color: 'red' }, { least: 500 }, { to: [{ node: 'n1' }] }]) expectError(() => apply(BOARD, [{ op: 'update', id: 'f1', set: field }]), 'bad_field', /canvas/u)
    for (const field of [{ from: 'top' }, { at: 'left' }, { both: true }, { color: 'red' }]) expectError(() => apply(BOARD, [{ op: 'update', id: 'n4', set: { to: [{ node: 'n1', ...field }] } }]), 'bad_field', /canvas/u)
  })

  it('has cards that show a note or a file it keeps, one of them', () => {
    const embed = (fields: Record<string, unknown>): Op => ({ op: 'add', block: { id: 'e9', r: 0, type: 'embed', page: PAGE, ...box(0, 0), name: 'x', ...fields } as Block })
    expectError(() => apply(CANVAS, [embed({})]), 'bad_shape', /note \(note\) or a file/u)
    expectError(() => apply(CANVAS, [embed({ note: 'a', asset: 'bb22' })]), 'bad_shape')
    expectError(() => apply(CANVAS, [embed({ asset: 'cc33' })]), 'bad_ref', /asset cc33 does not exist/u)
    // A file still shown is not let go.
    expectError(() => apply(CANVAS, [{ op: 'asset', hash: 'bb22', meta: null }]), 'in_use', /Card e2/u)
    expect(apply(CANVAS, [{ op: 'remove', id: 'e2' }, { op: 'asset', hash: 'bb22', meta: null }]).doc.asset['bb22']).toBeUndefined()
  })
})

describe('arrows', () => {
  const two = canvas(card('a', 0, 0), card('b', 20_000, 0), card('c', 0, 10_000))

  it('join any two cards or groups, once each way', () => {
    const doc = step(two, [group('g', 40_000, 0, 9000, 9000), { op: 'update', id: 'a', set: { to: [{ node: 'b' }, { node: 'g', both: true }] } }, { op: 'update', id: 'g', set: { to: [{ node: 'a' }] } }]).doc
    expect(to(doc, 'a').map((link) => link.node)).toEqual(['b', 'g'])
    expectError(() => apply(two, [{ op: 'update', id: 'a', set: { to: [{ node: 'a' }] } }]), 'bad_shape', /itself/u)
    expectError(() => apply(two, [{ op: 'update', id: 'a', set: { to: [{ node: 'b' }, { node: 'b' }] } }]), 'bad_shape', /once/u)
    expectError(() => apply(two, [{ op: 'update', id: 'a', set: { to: [{ node: 'b', both: true, head: 'none' }] } }]), 'bad_shape', /both/u)
    expectError(() => apply(two, [{ op: 'update', id: 'a', set: { to: [{ node: 'zz' }] } }]), 'unknown_id', /two cards or groups/u)
    expectError(() => apply(CANVAS, [{ op: 'update', id: 'f2', set: { to: [{ node: 'k2' }] } }]), 'bad_ref', /ink/u)
    expectError(() => apply(CANVAS, [{ op: 'update', id: 'f2', set: { to: [{ node: 't1' }] } }]), 'bad_ref', /frame/u)
  })

  it('go with a card taken away, with its words and the ink on it, and all come back', () => {
    const { doc, inverse } = step(CANVAS, [{ op: 'remove', id: 'f2' }])
    for (const id of ['f2', 't3', 'k1']) expect(doc.block.has(id)).toBe(false)
    expect(to(doc, 'g1')).toEqual([])
    expect(to(doc, 'e2')).toEqual([])
    expect(sameContent(apply(doc, inverse).doc, CANVAS)).toBe(true)
  })

  it("leave a picture put into a card's words, with the ink on it and its colour, and come back when undone", () => {
    const start = apply(CANVAS, [{ op: 'update', id: 'i1', set: { color: 'blue', to: [{ node: 'f2' }] } }, { op: 'update', id: 'k2', set: { on: 'i1' } }]).doc
    const { doc, inverse } = step(start, [{ op: 'move', id: 'i1', to: { parent: 'f1', at: 2 } }])
    expect(doc.block.get('i1')).toEqual({ id: 'i1', r: doc.rev, type: 'image', parent: 'f1', asset: 'aa11', alt: 'A mountain lake' })
    expect(to(doc, 'f1').map((link) => link.node)).toEqual(['e1'])
    expect(doc.block.get('k2')).not.toHaveProperty('on')
    expect(plainOf(apply(doc, inverse).doc).page).toEqual(plainOf(start).page)
    expect(sameContent(apply(doc, inverse).doc, start)).toBe(true)
  })

  it('run between the nearest sides, or the sides they say', () => {
    expect(sidesBetween(box(0, 0), box(20_000, 0))).toEqual({ from: 'right', at: 'left' })
    expect(sidesBetween(box(20_000, 0), box(0, 0))).toEqual({ from: 'left', at: 'right' })
    expect(sidesBetween(box(0, 0), box(0, 10_000))).toEqual({ from: 'bottom', at: 'top' })
    expect(sidesBetween(box(0, 0), box(20_000, 0), 'top')).toMatchObject({ from: 'top' })
    const said = arrowRoute(box(0, 0), box(20_000, 0), { from: 'bottom', at: 'top' })
    expect(said).toMatchObject({ kind: 'curved', from: 'bottom', to: 'top' })
    expect([said.points[0], said.points.at(-1)]).toEqual([{ x: 3250, y: 2000 }, { x: 23_250, y: 0 }])
    expect(arrowRoute(box(0, 0), box(20_000, 0), { path: 'straight' })).toEqual({ kind: 'straight', points: [{ x: 6500, y: 1000 }, { x: 20_000, y: 1000 }], from: 'right', to: 'left', label: { x: 13_250, y: 1000 } })
  })

  it('are kept from change to change: only what a change reached is given out again', () => {
    const kept = new CanvasLinks()
    let doc = apply(two, [{ op: 'update', id: 'a', set: { to: [{ node: 'b', label: 'then' }, { node: 'c' }] } }]).doc
    const [first, second] = kept.update(doc, PAGE)
    expect(kept.changed).toBeUndefined()
    expect(first!.label).toBeDefined()
    // A card moved: its arrow anew, the other as it was.
    doc = apply(doc, [{ op: 'move', id: 'b', to: { page: PAGE, x: 21_000, y: 0 } }]).doc
    const [moved, still] = kept.update(doc, PAGE)
    expect(moved).not.toBe(first)
    expect(still).toBe(second)
    expect([...kept.changed!]).toEqual(['a>b'])
    expect([...kept.blocksChanged!.keys()]).toEqual(['b'])
    // A card gone, its arrow too.
    doc = apply(doc, [{ op: 'remove', id: 'c' }]).doc
    expect(kept.update(doc, PAGE).map((one) => one.to)).toEqual(['b'])
    expect(kept.changed!.has('a>c')).toBe(true)
    expect(kept.update(doc, PAGE)).toEqual(new CanvasLinks().update(doc, PAGE))
  })

  it('stay the very same while words are typed on a card, whose own change is told, and follow it once it moves', () => {
    const kept = new CanvasLinks()
    let doc = apply(two, [{ op: 'add', block: { id: 't9', r: 0, type: 'text', parent: 'b', role: 'p', indent: 0, md: 'One' } }, { op: 'update', id: 'a', set: { to: [{ node: 'b' }] } }]).doc
    const given = kept.update(doc, PAGE)
    doc = apply(doc, [{ op: 'update', id: 't9', set: { md: 'One more' } }]).doc
    expect(kept.update(doc, PAGE)).toBe(given)
    expect([kept.changed!.size, kept.blocksChanged!.size]).toEqual([0, 0])
    doc = apply(doc, [{ op: 'add', block: { id: 't10', r: 0, type: 'text', parent: 'b', role: 'p', indent: 0, md: 'Two' } }]).doc
    expect(kept.update(doc, PAGE)).toBe(given)
    expect([...kept.blocksChanged!]).toEqual([['b', { was: expect.anything() as unknown, now: doc.block.get('b') }]])
    doc = apply(doc, [{ op: 'move', id: 'b', to: { page: PAGE, x: 25_000, y: 500 } }]).doc
    expect(kept.update(doc, PAGE)).not.toBe(given)
    expect(kept.update(doc, PAGE)).toEqual(new CanvasLinks().update(doc, PAGE))
    // A card joined to another: a new arrow; its colour changed: none.
    doc = apply(doc, [{ op: 'update', id: 'b', set: { to: [{ node: 'c' }] } }]).doc
    expect(kept.update(doc, PAGE)).toHaveLength(2)
    const joined = kept.update(doc, PAGE)
    doc = apply(doc, [{ op: 'update', id: 'b', set: { color: 'red' } }]).doc
    expect(kept.update(doc, PAGE)).toBe(joined)
    expect([...kept.blocksChanged!.keys()]).toEqual(['b'])
  })
})

describe('arrows made by hand', () => {
  const start = canvas(card('a', 0, 0), card('b', 20_000, 0), card('c', 0, 10_000))
  const joined = apply(start, drawArrowOps(start, 'a', 'right', 'b', 'left')).doc

  it('join the sides they are drawn from and let go at, and take new sides when drawn again', () => {
    expect(to(joined, 'a')).toEqual([{ node: 'b', from: 'right', at: 'left' }])
    expect(drawArrowOps(joined, 'a', 'right', 'b', 'left')).toEqual([])
    const again = apply(joined, drawArrowOps(joined, 'a', 'top', 'b', 'top')).doc
    expect(to(again, 'a')).toEqual([{ node: 'b', from: 'top', at: 'top' }])
    expect(drawArrowOps(start, 'a', 'right', 'a', 'left')).toEqual([])
    // The other way is another arrow.
    expect(to(apply(joined, drawArrowOps(joined, 'b', 'bottom', 'a', 'bottom')).doc, 'b')).toHaveLength(1)
  })

  it('have either end taken to another side or another card, their words kept', () => {
    const said = apply(joined, [{ op: 'update', id: 'a', set: { to: [{ node: 'b', label: 'then', from: 'right', at: 'left', color: 'red' }] } }]).doc
    const turned = apply(said, moveArrowOps(said, 'a', 'b', 'to', 'b', 'bottom')).doc
    expect(to(turned, 'a')).toEqual([{ node: 'b', label: 'then', from: 'right', at: 'bottom', color: 'red' }])
    const led = apply(said, moveArrowOps(said, 'a', 'b', 'to', 'c', 'top')).doc
    expect(to(led, 'a')).toEqual([{ node: 'c', label: 'then', from: 'right', at: 'top', color: 'red' }])
    const left = apply(said, moveArrowOps(said, 'a', 'b', 'from', 'c', 'right')).doc
    expect(to(left, 'a')).toEqual([])
    expect(to(left, 'c')).toEqual([{ node: 'b', label: 'then', from: 'right', at: 'left', color: 'red' }])
    // Never onto the card at its other end, nor where there is one already.
    expect(moveArrowOps(said, 'a', 'b', 'to', 'a', 'top')).toEqual([])
    expect(moveArrowOps(said, 'a', 'b', 'from', 'b', 'top')).toEqual([])
    const both = apply(said, drawArrowOps(said, 'a', 'bottom', 'c', 'top')).doc
    expect(moveArrowOps(both, 'a', 'b', 'to', 'c', 'top')).toEqual([])
  })

  it('let go on the bare canvas make a card that faces them', () => {
    expect(facing(box(0, 0), 'right', { x: 20_000, y: 1200 })).toBe('left')
    expect(facing(box(0, 0), 'bottom', { x: 3000, y: 20_000 })).toBe('top')
    expect(facing(box(0, 0), 'top', { x: 3000, y: -20_000 })).toBe('bottom')
    expect(facing(box(0, 0), 'right', { x: 6500, y: 1000 })).toBe('left')
    const at = cardAt({ x: 20_000, y: 1000 }, 'left')
    expect(at).toEqual({ x: 20_000, y: 0, w: 6500, h: 2000 })
    const made = apply(start, newCardOps(PAGE, at, 'd', 'dt')).doc
    expect(made.block.get('d')).toMatchObject({ type: 'frame', least: 2000, kids: ['dt'] })
    expect(sideNear(box(0, 0, 60_000, 2000), { x: 500, y: 100 })).toBe('top')
  })
})

describe('groups', () => {
  it('hold what lies wholly inside them as they are now, other groups too', () => {
    const doc = canvas(group('g', 0, 0, 30_000, 20_000), group('in', 1000, 8000, 10_000, 9000), card('a', 1000, 1000), card('half', 28_000, 1000), card('deep', 1500, 9000), card('out', 90_000, 0))
    const held = (id: string): string[] => heldBy(doc, doc.block.get(id) as AreaBlock).sort()
    expect(held('g')).toEqual(['a', 'deep', 'in'])
    expect(held('in')).toEqual(['deep'])
    const moved = apply(doc, [{ op: 'move', id: 'half', to: { page: PAGE, x: 20_000, y: 1000 } }]).doc
    expect(heldBy(moved, moved.block.get('g') as AreaBlock)).toContain('half')
  })

  it('are read with what they hold right after them, cards along their arrows, ink after its card', () => {
    const doc = canvas(
      group('g', 0, 10_000, 30_000, 20_000), card('low', 1000, 20_000), card('high', 1000, 11_000), card('first', 90_000, 0), card('third', 90_000, 5000), card('second', 90_000, 50_000),
      { op: 'update', id: 'first', set: { to: [{ node: 'second' }] } }, { op: 'update', id: 'second', set: { to: [{ node: 'third' }] } },
      { op: 'add', block: { id: 'k', r: 0, type: 'ink', page: PAGE, ...box(1000, 20_000), strokes: [], on: 'high' } },
    )
    expect(canvasOrder(doc, doc.page[PAGE]!).map((block) => block.id)).toEqual(['first', 'second', 'third', 'g', 'high', 'k', 'low'])
  })

  it('the same size and place as another are read once each, and never go round', () => {
    const doc = canvas(...['g1', 'g2', 'g3'].map((id) => group(id, 0, 0, 9000, 9000)), card('a', 1000, 1000))
    expect(canvasOrder(doc, doc.page[PAGE]!).map((block) => block.id)).toEqual(['g1', 'g2', 'g3', 'a'])
  })

  it('by the thousand are read in a moment', { tags: ['slow'] }, () => {
    // Each inside the one before it; and side by side, where every one of them is looked at for each before it lies in none.
    const nested = (i: number): Op => group(`g${i}`, i, i, 100_000 - 2 * i, 100_000 - 2 * i)
    const apart = (i: number): Op => group(`g${i}`, (i % 100) * 3000, Math.floor(i / 100) * 3000, 2000, 2000)
    for (const made of [nested, apart]) {
      const [fifth, many] = [1200, 6000].map((count) => canvas(...Array.from({ length: count }, (_, i) => made(i)))) as [Doc, Doc]
      expect(canvasOrder(many, many.page[PAGE]!)).toHaveLength(6000)
      expect(stepsOf(() => canvasOrder(many, many.page[PAGE]!)) / stepsOf(() => canvasOrder(fifth, fifth.page[PAGE]!))).toBeLessThan(12)
    }
  })
})

describe('under a point, and under the pen', () => {
  const under = (x: number, y: number, reach = 0, except?: string) => cardUnder(CANVAS, 'p1', x, y, reach, except)?.id

  it('is the card in front, the nearest within reach, or a group by its edge', () => {
    expect(under(100, 100)).toBe('f1')
    expect(under(6600, 100)).toBeUndefined()
    expect(under(6600, 100, 150)).toBe('f1')
    expect(under(100, 100, 0, 'f1')).toBeUndefined()
    // Inside a group is the bare canvas; its edge is the group.
    expect(under(8000, 3000, 300)).toBeUndefined()
    expect(under(15_400, 3000, 300)).toBe('g1')
    expect(under(15_700, 3000, 300)).toBe('g1')
    // Ink is no card.
    expect(under(40_100, 400, 100)).toBeUndefined()
    const two = canvas(card('a', 0, 0), card('b', 100, 0))
    expect(cardUnder(two, 'p1', 200, 100)?.id).toBe('b')
    expect(cardUnder(two, 'p1', 50, 100)?.id).toBe('a')
  })

  const line = (...at: [number, number][]) => ({ points: at.flatMap(([x, y], i) => (i === 0 ? [{ x, y }] : Array.from({ length: 20 }, (_, n) => ({ x: at[i - 1]![0] + ((x - at[i - 1]![0]) * (n + 1)) / 20, y: at[i - 1]![1] + ((y - at[i - 1]![1]) * (n + 1)) / 20 })))) })

  it('a stroke from a card to another is an arrow between the sides it crossed; on one, its ink', () => {
    const doc = canvas(card('a', 0, 0), card('b', 12_000, 6000))
    expect(penOnBoard(doc, 'p1', line([3000, 1500], [3000, 7000], [12_500, 7000]))).toEqual({ kind: 'link', from: 'a', to: 'b', ops: [{ op: 'update', id: 'a', set: { to: [{ node: 'b', from: 'bottom', at: 'left' }] } }] })
    // The arrow's head at the card it began on: the other way round.
    expect(penOnBoard(doc, 'p1', { ...line([3000, 1500], [3000, 7000], [12_500, 7000]), head: () => ({ x: 3000, y: 1500 }) })).toMatchObject({ from: 'b', to: 'a', ops: [{ set: { to: [{ node: 'a', from: 'left', at: 'bottom' }] } }] })
    expect(penOnBoard(doc, 'p1', line([500, 500], [5000, 1500]))).toEqual({ kind: 'on', step: 'a' })
    expect(penOnBoard(doc, 'p1', line([500, 5000], [5000, 5500]))).toEqual({ kind: 'ink' })
    // A shape held still stays the shape, on a card or off it.
    const held = { kind: 'rect' as const, key: [0, 0, 3000, 0, 3000, 2000, 0, 2000, 0, 0] }
    expect(penOnBoard(doc, 'p1', { ...line([500, 500], [3000, 500], [3000, 1500], [500, 500]), held }).kind).toBe('on')
    expect(penOnBoard(doc, 'p1', { ...line([500, 5000], [3000, 5000]), held }).kind).toBe('ink')
  })
})

describe('cards moved, placed and coloured', () => {
  const places = (doc: Doc, ids: string[]) => ids.map((id) => { const block = doc.block.get(id) as Frame; return [block.x, block.y] })

  it('a group goes with all it holds, a card with the ink on it, each once', () => {
    expect([...alongWith(CANVAS, ['g1', 'f1'])].sort()).toEqual(['e1', 'f1', 'g1', 'i1'])
    const { doc } = step(CANVAS, moveCardOps(CANVAS, ['g1', 'f1'], 100, -50))
    expect(places(doc, ['g1', 'f1', 'i1', 'e1', 'f2'])).toEqual([[-400, -1550], [100, -50], [9100, -50], [100, 4950], [24_000, 0]])
    const one = step(CANVAS, moveCardOps(CANVAS, ['f2'], 100, 0)).doc
    expect(places(one, ['f2', 'k1', 'k2'])).toEqual([[24_100, 0], [24_600, 300], [40_000, 300]])
    expect(moveCardOps(CANVAS, ['f2'], 0, 0)).toEqual([])
    expect(moveCardOps(CANVAS, ['nothing'], 1, 1)).toEqual([])
  })

  it('a new card takes the nearest room, never on a card', () => {
    const lies = (box: Box): boolean => CANVAS.block.list().some((block) => 'page' in block && block.type !== 'area' && block.type !== 'ink' && block.x < box.x + box.w && box.x < block.x + block.w && block.y < box.y + box.h && box.y < block.y + block.h)
    expect(roomNear(CANVAS, 'p1', CARD, { x: 60_000, y: 0 })).toEqual({ x: 56_750, y: -1000, w: 6500, h: 2000 })
    for (let x = -5000; x < 40_000; x += 1700) for (let y = -4000; y < 24_000; y += 1300) expect(lies(roomNear(CANVAS, 'p1', CARD, { x, y })), `${x}, ${y}`).toBe(false)
    // One card so big that no place near has room: right of everything.
    const wide = createDoc({ canvas: true })
    const page = wide.pages[0]!
    const full = step(wide, newCardOps(page, { x: -200_000, y: -200_000, w: 400_000, h: 400_000 }, 'a1', 'a2')).doc
    expect(roomNear(full, page, CARD, { x: 0, y: 0 })).toMatchObject({ x: 202_000, y: -1000 })
  })

  it('goes beside another, or under the ones beside it already', () => {
    const f2 = CANVAS.block.get('f2') as Frame
    expect(besideCard(CANVAS, f2, 'after')).toEqual({ x: 32_500, y: 0, w: 6500, h: 2000 })
    expect(besideCard(CANVAS, f2, 'before')).toEqual({ x: 15_500, y: 0, w: 6500, h: 2000 })
    const { doc } = step(CANVAS, newCardOps('p1', besideCard(CANVAS, f2, 'after'), 'a1', 'a2'))
    expect(besideCard(doc, f2, 'after')).toMatchObject({ x: 32_500, y: 2500 })
  })

  it('a group goes round cards and their ink with room, and a colour only where it changes one', () => {
    expect(roundCards(CANVAS, ['f1', 'i1'])).toEqual({ x: -1000, y: -1000, w: 16_000, h: 6000 })
    expect(roundCards(CANVAS, [])).toBeUndefined()
    expect(colourOps(CANVAS, ['f1', 'f2', 'f1', 'k1', 'none'], 'red')).toEqual([{ op: 'update', id: 'f2', set: { color: 'red' } }])
    expect(colourOps(CANVAS, ['f1', 'f2'], null)).toEqual([{ op: 'update', id: 'f1', set: { color: null } }])
  })
})

describe('a canvas in words', () => {
  it('says its cards, groups and arrows in the outline and in full', () => {
    expect(outline(CANVAS)).toBe(
      [
        'Trip plan',
        'board p1',
        'g1 group "Before we go" → f2',
        'f1 card → i1 looks like, e1',
        '  t1 h2 Pack',
        '  t2 todo [x] Passport and tickets',
        'i1 image A mountain lake',
        'e1 note "Hotel notes"',
        'e2 file "tickets.pdf" → f2',
        'f2 card',
        '  t3 p Leave at six',
        'k1 ink (1 stroke) on f2',
        'k2 ink "do not forget"',
        'm1 math 2 \\times 48 = 96',
      ].join('\n'),
    )
    expect(readBlocks(CANVAS, ['g1', 'f1', 'e2'])).toBe('g1 group "Before we go" color=green → f2\n\nf1 card color=red holding t1, t2 → i1 looks like, e1\n## Pack\n\n- [x] Passport and *tickets*\n\ne2 file "tickets.pdf" color=orange → f2')
  })
})

describe('a canvas changed on two devices', () => {
  const change = (ops: Op[]): Doc => apply(CANVAS, ops).doc

  it('merges arrow by arrow, and lets go of one whose card went', () => {
    const mine = change([{ op: 'update', id: 'f2', set: { to: [{ node: 'e2', from: 'bottom' }], color: 'blue' } }])
    const theirs = change([{ op: 'update', id: 'f2', set: { to: [{ node: 'i1' }], least: 5000 } }, { op: 'remove', id: 'e2' }])
    const { doc } = merge(mine, theirs, { base: CANVAS, first: 'mine' })
    expect(structureProblems(doc)).toEqual([])
    expect(doc.canvas).toBe(true)
    expect(doc.block.get('f2')).toMatchObject({ color: 'blue', least: 5000, to: [{ node: 'i1' }] })
    expect(sameContent(become(mine, doc).doc, doc)).toBe(true)
  })

  it('keeps a file still shown on one side, and ink whose card the other took away', () => {
    const mine = change([{ op: 'remove', id: 'e2' }, { op: 'asset', hash: 'bb22', meta: null }, { op: 'remove', id: 'f2' }])
    const theirs = change([{ op: 'update', id: 'e2', set: { color: 'red' } }, { op: 'stroke', id: 'k1', at: 1, add: { pts: [0, 0, 100], color: 'ink', width: 'm' } }])
    const { doc } = merge(mine, theirs, { base: CANVAS, first: 'mine' })
    expect(structureProblems(doc)).toEqual([])
    expect(doc.asset['bb22']).toBeDefined()
    expect(doc.block.get('k1')).not.toHaveProperty('on')
  })
})
