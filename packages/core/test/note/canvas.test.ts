// A canvas's commands, as the terminal writes them: a card added, joined, coloured, taken into a group; and a card
// named in words.
import { describe, expect, it } from 'vitest'
import { apply, compileNote, createDoc, idTaken, linksOf, referTo, structureProblems, type AreaBlock, type Doc, type Frame, type NoteInput, type TextBlock } from '../../src/index.js'
import { BOARD, CANVAS } from '../fixtures/index.js'

function run(command: string, input: NoteInput, doc: Doc = CANVAS, more: Record<string, unknown> = {}) {
  const compiled = compileNote(doc, command, input, { page: 1, taken: (id) => idTaken(doc, id), ...more })
  const after = compiled.ops.length > 0 ? apply(doc, compiled.ops).doc : doc
  expect(structureProblems(after)).toEqual([])
  return { ...compiled, doc: after }
}
const refusal = (command: string, input: NoteInput, doc: Doc = CANVAS): string => {
  try {
    run(command, input, doc)
  } catch (error) {
    return (error as Error).message
  }
  return 'taken'
}
const words = (doc: Doc, id: string): string[] => (doc.block.get(id) as Frame).kids.map((kid) => { const block = doc.block.get(kid) as TextBlock; return `${block.role} ${block.md}` })

describe('board.add on a canvas', () => {
  it('makes a card of Markdown near the middle of the view, or anywhere there is room', () => {
    const { doc, made, said } = run('board.add', { words: '# Food\n- bread\n- [x] milk', colour: 'green' }, CANVAS, { near: { x: 60_000, y: 60_000 } })
    expect(doc.block.get(made[0]!)).toMatchObject({ type: 'frame', x: 56_750, y: 58_400, w: 6500, h: 3200, least: 2000, color: 'green' })
    expect(words(doc, made[0]!)).toEqual(['h1 Food', 'li bread', 'todo milk'])
    expect(said).toMatch(/added a card/u)
    // Where a card lies already, beside it.
    const near = run('board.add', { words: 'Beside' }, CANVAS, { near: { x: 27_000, y: 1000 } })
    const card = near.doc.block.get(near.made[0]!) as Frame
    for (const block of CANVAS.block.list()) if ('page' in block && block.type !== 'area' && block.type !== 'ink') expect(card.x + card.w <= block.x || block.x + block.w <= card.x || card.y + card.h <= block.y || block.y + block.h <= card.y, block.id).toBe(true)
  })

  it('makes one with no words for a person to type in, on an empty canvas too', () => {
    const empty = createDoc({ canvas: true })
    const { doc, made } = run('board.add', {}, empty, { near: { x: 0, y: 0 } })
    expect(doc.block.get(made[0]!)).toMatchObject({ x: -3250, y: -1000 })
    expect(words(doc, made[0]!)).toEqual(['p '])
  })

  it('joins one after or before another', () => {
    const after = run('board.add', { after: 'Leave at six', words: 'Then the bus' })
    expect(linksOf(after.doc.block.get('f2'))).toEqual([{ node: after.made[0], from: 'right', at: 'left' }])
    expect(after.doc.block.get(after.made[0]!)).toMatchObject({ x: 32_500, y: 0 })
    const before = run('board.add', { before: 'f2', words: 'Wake up' }, after.doc)
    expect(linksOf(before.doc.block.get(before.made[0]!))).toEqual([{ node: 'f2', from: 'right', at: 'left' }])
    // One more after the same card goes under the first.
    const more = run('board.add', { after: 'f2', words: 'Or a taxi' }, after.doc).doc.block.list().find((block) => 'page' in block && block.x === 32_500 && block.y > 0)
    expect(more).toMatchObject({ y: 2500 })
  })

  it('draws a map of cards and arrows from a flowchart, each step a card', () => {
    const { doc, made, said } = run('board.draw', { words: 'flowchart LR\n  A[Trip to **Japan**] -->|first| B{Tokyo}\n  A --> C[Kyoto]' }, CANVAS, { near: { x: 60_000, y: 60_000 } })
    expect(made.map((id) => words(doc, id))).toEqual([['p Trip to **Japan**'], ['p Tokyo'], ['p Kyoto']])
    expect(doc.block.get(made[0]!)).toMatchObject({ type: 'frame', to: [{ node: made[1], label: 'first' }, { node: made[2] }] })
    expect(said).toBe(`drew a map of 3 cards (${made.join(', ')})`)
    expect(refusal('board.draw', { words: '' })).toMatch(/No map/u)
    expect(refusal('board.draw', { words: 'flowchart TD' })).toMatch(/no steps/u)
  })

  it('refuses a shape, and laying it out again', () => {
    expect(refusal('board.add', { shape: 'diamond' })).toMatch(/A canvas has cards/u)
    expect(refusal('board.tidy', {})).toMatch(/only a flowchart is tidied/u)
  })
})

describe('board.note', () => {
  const notes = [
    { id: 'n-goa', title: 'Trip to Goa' },
    { id: 'n-waves', title: 'Waves', folder: 'Physics' },
    { id: 'n-waves-2', title: 'Waves', folder: 'Sea' },
  ]

  it('puts a card that shows a note, by its title or its id, never a copy', () => {
    const { doc, made, said } = run('board.note', { note: 'trip to goa' }, createDoc({ canvas: true }), { notes, near: { x: 0, y: 0 } })
    expect(doc.block.get(made[0]!)).toMatchObject({ type: 'embed', note: 'n-goa', name: 'Trip to Goa', x: -5000, y: -6000, w: 10_000, h: 12_000 })
    expect(said).toBe(`put the note “Trip to Goa” on the canvas (${made[0]})`)
    expect(run('board.note', { note: 'n-waves' }, CANVAS, { notes }).doc.block.list().some((block) => block.type === 'embed' && block.note === 'n-waves')).toBe(true)
  })

  it('joins it to a card', () => {
    const { doc, made } = run('board.note', { note: 'n-goa', after: 'f2' }, CANVAS, { notes })
    expect(linksOf(doc.block.get('f2'))).toContainEqual({ node: made[0], from: 'right', at: 'left' })
    const before = run('board.note', { note: 'n-goa', before: 'f2' }, CANVAS, { notes })
    expect(linksOf(before.doc.block.get(before.made[0]!))).toEqual([{ node: 'f2', from: 'right', at: 'left' }])
  })

  it('asks which of two, says what comes closest, and never shows a canvas in itself', () => {
    const said = (input: NoteInput, doc: Doc = CANVAS, more: Record<string, unknown> = { notes }): string => {
      try {
        run('board.note', input, doc, more)
      } catch (error) {
        return (error as Error).message
      }
      return 'taken'
    }
    expect(said({ note: 'Waves' })).toMatch(/2 notes fit "Waves": “Waves” \(n-waves, in Physics\); “Waves” \(n-waves-2, in Sea\)/u)
    expect(said({ note: 'My trip' })).toMatch(/No note of the library is called "My trip"\. The closest: “Trip to Goa”/u)
    expect(said({ note: 'Zebra' })).toBe('No note of the library is called "Zebra".')
    expect(said({})).toMatch(/Name the note/u)
    expect(said({ note: 'Waves' }, CANVAS, {})).toMatch(/cannot be read here/u)
    expect(said({ note: CANVAS.id }, CANVAS, { notes: [{ id: CANVAS.id, title: CANVAS.title }] })).toMatch(/cannot show itself/u)
    expect(said({ note: 'n-goa' }, BOARD)).toMatch(/A flowchart has steps, not notes/u)
  })

  it('keeps a long title to what a card holds, on one line', () => {
    const { doc, made } = run('board.note', { note: 'long' }, createDoc({ canvas: true }), { notes: [{ id: 'long', title: `A\ntitle ${'🌊'.repeat(150)}` }] })
    const card = doc.block.get(made[0]!)
    expect(card?.type === 'embed' && card.name.startsWith('A title 🌊')).toBe(true)
    expect(card?.type === 'embed' && card.name.length <= 200 && !/[\uD800-\uDBFF]$/u.test(card.name)).toBe(true)
  })
})

describe('board.link and board.unlink on a canvas', () => {
  it('joins cards and groups, with heads, a line and a colour', () => {
    const { doc, said } = run('board.link', { from: 'the note Hotel notes', to: 'the group Before we go', heads: 'both', colour: 'red', label: 'see', route: 'straight', line: 'thick' })
    expect(linksOf(doc.block.get('e1'))).toEqual([{ node: 'g1', label: 'see', path: 'straight', line: 'thick', both: true, color: 'red' }])
    expect(said).toBe('joined e1 → g1 (“see”, straight, thick, an arrow at both ends, red)')
    const plain = run('board.link', { from: 'e1', to: 'g1', heads: 'none', colour: 'ink', label: '', route: 'curved', line: 'plain' }, doc)
    expect(linksOf(plain.doc.block.get('e1'))).toEqual([{ node: 'g1', head: 'none' }])
    expect(linksOf(run('board.link', { from: 'e1', to: 'g1', arrow: true }, plain.doc).doc.block.get('e1'))).toEqual([{ node: 'g1' }])
    expect(run('board.link', { from: 'e1', to: 'g1', heads: 'none' }, plain.doc).said).toMatch(/nothing changed/u)
  })

  it('takes an arrow away, or says there is none', () => {
    expect(linksOf(run('board.unlink', { from: 'f1', to: 'i1' }).doc.block.get('f1'))).toHaveLength(1)
    expect(run('board.unlink', { from: 'i1', to: 'f1' }).said).toMatch(/no arrow leads/u)
    expect(refusal('board.link', { from: 'f1', to: 'f1' })).toMatch(/name another/u)
    expect(refusal('board.link', { from: 'k2', to: 'f1' })).toMatch(/is ink/u)
  })

  it('leaves a flowchart its own ways', () => {
    expect(refusal('board.link', { from: 'n1', to: 'n3', heads: 'both' }, BOARD)).toMatch(/canvas/u)
    expect(refusal('board.link', { from: 'n1', to: 'n3', colour: 'red' }, BOARD)).toMatch(/canvas/u)
    expect(run('board.link', { from: 'n1', to: 'n3', heads: 'none' }, BOARD).said).toMatch(/no arrow/u)
  })
})

describe('board.look and board.area on a canvas', () => {
  it('colours one card, or all that are chosen', () => {
    expect(run('board.look', { block: 'Leave at six', colour: 'blue' }).doc.block.get('f2')).toMatchObject({ color: 'blue' })
    const chosen = run('board.look', { colour: 'yellow' }, CANVAS, { chosen: ['t1', 't2', 'i1', 'g1'] })
    expect(['f1', 'i1', 'g1'].map((id) => (chosen.doc.block.get(id) as AreaBlock).color)).toEqual(['yellow', 'yellow', 'yellow'])
    expect(run('board.look', { block: 'f1', colour: 'ink' }).doc.block.get('f1')).not.toHaveProperty('color')
    expect(refusal('board.look', { colour: 'red' })).toMatch(/Name the card/u)
    expect(refusal('board.look', { block: 'f1', shape: 'diamond' })).toMatch(/one shape/u)
  })

  it('draws a group round what is chosen, behind the cards and in front of the group it lies in', () => {
    const { doc, made, said } = run('board.area', {}, CANVAS, { chosen: ['t1', 'i1'] })
    expect(doc.block.get(made[0]!)).toMatchObject({ type: 'area', name: 'Group 1', x: -1000, y: -1000, w: 16_000, h: 6000 })
    expect(doc.page['p1']!.free.slice(0, 3)).toEqual(['g1', made[0], 'f1'])
    expect(said).toMatch(/round 2 cards/u)
    expect(run('board.area', { block: 'g1', words: 'Home' }).doc.block.get('g1')).toMatchObject({ name: 'Home' })
    // With nothing chosen, an empty one in the middle of the view.
    expect(run('board.area', { words: 'Later' }, CANVAS, { near: { x: 50_000, y: 50_000 } }).doc.block.list().find((block) => block.type === 'area' && block.name === 'Later')).toMatchObject({ x: 43_500, w: 13_000 })
  })
})

describe('a card named in words', () => {
  const named = (said: string): string => {
    const found = referTo(CANVAS, said, { page: 1 })
    return found.ok ? found.id : found.why
  }
  it('is found by its id, its name or its first words, or offered with the others', () => {
    expect(named('f1')).toBe('f1')
    expect(named('Pack')).toBe('f1')
    expect(named('the card Pack')).toBe('f1')
    expect(named('the group Before we go')).toBe('g1')
    expect(named('the file tickets.pdf')).toBe('e2')
    expect(named('Hotel')).toBe('e1')
    expect(named('the picture a mountain lake')).toBe('i1')
    expect(named('Nothing like it')).toMatch(/Nothing on the canvas is "Nothing like it".*g1 \(group/u)
    const twice = run('board.add', { words: 'Pack' }).doc
    const found = referTo(twice, 'Pack', { page: 1 })
    expect(found.ok ? '' : found.why).toMatch(/2 fit "Pack"/u)
  })

  it('has its words written over', () => {
    const { doc } = run('text.rewrite', { block: 'f1', words: '## Take\n- socks' })
    expect(words(doc, 'f1')).toEqual(['h2 Take', 'li socks'])
    expect(doc.block.has('t1')).toBe(false)
    expect(linksOf(doc.block.get('f1'))).toHaveLength(2)
    // One paragraph of it, by its own id, as anywhere.
    expect(run('text.rewrite', { block: 't1', words: 'Take' }).doc.block.get('t1')).toMatchObject({ md: 'Take', role: 'h2' })
  })
})

describe('block.remove on a canvas', () => {
  it('takes a card out whole, named by its words, its arrows with it, or its last line', () => {
    const { doc, said } = run('block.remove', { block: 'the card Leave at six' })
    expect(doc.block.get('f2')).toBeUndefined()
    expect(doc.block.list().some((block) => linksOf(block).some((link) => link.node === 'f2'))).toBe(false)
    expect(said).toMatch(/^removed the card f2/u)
    // One line of a card of several goes alone; the last one takes the card along.
    const card = CANVAS.block.list().find((block): block is Frame => block.type === 'frame' && block.kids.length > 1)!
    const fewer = run('block.remove', { block: card.kids[0]! })
    expect((fewer.doc.block.get(card.id) as Frame).kids).toEqual(card.kids.slice(1))
    let left = CANVAS
    for (const kid of card.kids) left = run('block.remove', { block: kid }, left).doc
    expect(left.block.get(card.id)).toBeUndefined()
  })

  it('a box of text on a flowchart too, while a page keeps its column', () => {
    const page = BOARD.pages[0]!
    const doc = apply(BOARD, [
      { op: 'add', block: { id: 'box', r: 0, type: 'frame', page, x: 90_000, y: 0, w: 6000, h: 2000, kids: [] } },
      { op: 'add', block: { id: 'said', r: 0, type: 'text', parent: 'box', role: 'p', indent: 0, md: 'A box of words' } },
    ]).doc
    expect(run('block.remove', { block: 'box' }, doc)).toMatchObject({ said: 'removed the text box box “A box of words”' })
    const plain = createDoc()
    expect(refusal('block.remove', { block: plain.block.ids()[0]! }, plain)).toMatch(/text frame with/u)
  })
})
