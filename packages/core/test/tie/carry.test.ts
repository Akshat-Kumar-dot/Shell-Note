// A thing fastened to a word follows it through every change of the text: letters typed before it, its paragraph split,
// joined, moved, written again or taken out; and Undo puts it back on the very same letter.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, become, merge, sameContent, SCHEMA_VERSION, structureProblems, validateDoc, wentWith, type Block, type Doc, type Op, type Tie } from '../../src/index.js'
import { step } from '../helpers.js'

const para = (id: string, md: string, parent = 'f'): Block => ({ id, r: 0, type: 'text', parent, role: 'p', indent: 0, md }) as Block
const ink = (id: string, tie?: Tie): Block =>
  ({ id, r: 0, type: 'ink', page: 'p', x: 4000, y: 4000, w: 1000, h: 600, strokes: [{ pts: [0, 0, 128, 1000, 600, 128], color: 'ink', width: 'm' }], ...(tie ? { tie } : {}) }) as Block

/** A sheet with one text of these paragraphs (a, b, c…), and what is fastened to it. */
function note(texts: readonly string[], things: readonly Block[] = []): Doc {
  const kids = texts.map((_, i) => String.fromCharCode(97 + i))
  const frame = { id: 'f', r: 0, type: 'frame', page: 'p', x: 2000, y: 2000, w: 17000, h: 3000, kids } as Block
  const blocks = [frame, ...texts.map((md, i) => para(kids[i]!, md)), ...things]
  return validateDoc({
    v: SCHEMA_VERSION, id: 'doc', title: 'Notes', rev: 1, pages: ['p'],
    page: { p: { id: 'p', w: 21000, h: 29700, bg: 'blank', long: true, free: ['f', ...things.map((thing) => thing.id)] } },
    block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: {}, rules: [],
  })
}
const over = (text: string, char: number, word: string): Tie => ({ text, at: 'over', char, word, dx: -100, dy: -80 })
const tieIn = (doc: Doc, id = 'i'): Tie | undefined => (doc.block.get(id) as Block & { tie?: Tie }).tie
/** The fastening of `i` after `ops`, which undo exactly. */
const after = (doc: Doc, ...ops: Op[]): Tie | undefined => tieIn(step(doc, ops).doc)
const write = (id: string, md: string): Op => ({ op: 'update', id, set: { md } })
const add = (id: string, md: string, at: number): Op => ({ op: 'add', block: para(id, md), at })

describe('a thing fastened to a word', () => {
  const doc = note(['The quick fox runs.', 'It is brown.', 'The end.'], [ink('i', over('a', 10, 'fox'))])

  it('goes along when letters are typed or taken out before it, and stays when they come after', () => {
    expect(after(doc, write('a', 'Look: the quick fox runs.'))).toMatchObject({ text: 'a', char: 16, word: 'fox', dx: -100 })
    expect(after(doc, write('a', 'A fox runs.'))).toMatchObject({ text: 'a', char: 2, word: 'fox' })
    expect(tieIn(step(doc, [write('a', 'The quick fox runs far away.')]).doc)).toBe(tieIn(doc))
  })

  it('counts the letters as they are shown: a word made bold moves nothing', () => {
    expect(after(doc, write('a', 'The **quick** fox runs.'))).toBe(tieIn(doc))
  })

  it('keeps to its word when letters of the word change', () => {
    expect(after(doc, write('a', 'The quick foxes runs.'))).toMatchObject({ char: 10, word: 'foxes' })
  })

  it('stays between the letters left when its word is taken out, and takes the word typed there next', () => {
    const gone = step(doc, [write('a', 'The quick runs.')]).doc
    expect(tieIn(gone)).toMatchObject({ text: 'a', char: 10, word: 'runs.' })
    expect(after(doc, write('a', 'The quick hare runs.'))).toMatchObject({ text: 'a', char: 10, word: 'hare' })
  })

  it('goes with its word to the paragraph Enter makes, and back when the two are joined', () => {
    const split = step(doc, [write('a', 'The quick '), add('n', 'fox runs.', 1)]).doc
    expect(tieIn(split)).toMatchObject({ text: 'n', char: 0, word: 'fox' })
    const joined = step(split, [write('a', 'The quick fox runs.'), { op: 'remove', id: 'n' }]).doc
    expect(tieIn(joined)).toMatchObject({ text: 'a', char: 10, word: 'fox' })
    // Split after its word, it stays.
    expect(after(doc, write('a', 'The quick fox '), add('n', 'runs.', 1))).toMatchObject({ text: 'a', char: 10 })
  })

  it('stays with its paragraph wherever that is moved, and with one that is given another look', () => {
    expect(after(doc, { op: 'move', id: 'a', to: { parent: 'f', at: 2 } })).toBe(tieIn(doc))
    expect(after(doc, { op: 'update', id: 'a', set: { role: 'h1' } })).toBe(tieIn(doc))
  })

  it('goes to the word again where its paragraph is written anew as another', () => {
    expect(after(doc, { op: 'remove', id: 'a' }, add('n', 'A quick brown fox ran.', 0))).toMatchObject({ text: 'n', char: 14, word: 'fox' })
  })

  it('its paragraph taken out, is fastened to the one above, or to the one below when there is none', () => {
    const second = note(['The quick fox runs.', 'It is brown.', 'The end.'], [ink('i', over('b', 6, 'brown.'))])
    const tie = after(second, { op: 'remove', id: 'b' })!
    expect(tie).toMatchObject({ text: 'a', at: 'below' })
    expect(tie).not.toHaveProperty('char')
    expect(after(doc, { op: 'remove', id: 'a' })).toMatchObject({ text: 'b', at: 'beside', char: 0, word: 'It' })
  })

  it('every paragraph taken out, is fastened to nothing and lies where it lay', () => {
    const { doc: left } = step(doc, [{ op: 'remove', id: 'a' }, { op: 'remove', id: 'b' }, { op: 'remove', id: 'c' }])
    expect(left.block.get('i')).toMatchObject({ x: 4000, y: 4000 })
    expect(tieIn(left)).toBeUndefined()
  })
})

describe('a thing below a paragraph', () => {
  const doc = note(['The quick fox runs.', 'It is brown.'], [ink('i', { text: 'a', at: 'below', dx: 500, dy: 200 })])

  it('stays below it as it is typed in, below its last words when it is split, and below both when joined', () => {
    expect(after(doc, write('a', 'The quick fox runs far away over the hills.'))).toBe(tieIn(doc))
    const split = step(doc, [write('a', 'The quick '), add('n', 'fox runs.', 1)]).doc
    expect(tieIn(split)).toEqual({ text: 'n', at: 'below', dx: 500, dy: 200 })
    expect(after(split, write('a', 'The quick fox runs.'), { op: 'remove', id: 'n' })).toEqual({ text: 'a', at: 'below', dx: 500, dy: 200 })
  })
})

describe('two devices', () => {
  const doc = note(['The quick fox runs.', 'It is brown.', 'The end.'], [ink('i', over('a', 10, 'fox'))])
  /** Merged on both devices, which get the same note; each reaches it through apply(). */
  const both = (laptop: Doc, phone: Doc, base = doc): Doc => {
    const one = merge(laptop, phone, { base, first: 'mine' }).doc
    const two = merge(phone, laptop, { base, first: 'theirs' }).doc
    expect(sameContent(one, { ...two, rev: one.rev })).toBe(true)
    const reached = become(laptop, one).doc
    validateDoc(reached)
    expect(sameContent(reached, one)).toBe(true)
    validateDoc(become(phone, two).doc)
    return one
  }
  const edit = (from: Doc, ...ops: Op[]): Doc => apply(from, ops).doc

  it('words typed before it on one, and it moved on the other: it lies as far from its word as it was put', () => {
    const typed = edit(doc, write('a', 'Look: the quick fox runs.'))
    const moved = edit(doc, { op: 'move', id: 'i', to: { page: 'p', x: 4300, y: 4100 } })
    for (const merged of [both(typed, moved), both(moved, typed)]) expect(tieIn(merged)).toMatchObject({ text: 'a', char: 16, word: 'fox', dx: 200, dy: 20 })
  })

  it('words typed before it on one, and it drawn on the other: it is on its word', () => {
    const typed = edit(doc, write('a', 'Look: the quick fox runs.'))
    const drawn = edit(doc, { op: 'add', block: ink('j', over('a', 14, 'runs.')) })
    for (const merged of [both(typed, drawn), both(drawn, typed)]) expect(tieIn(merged, 'j')).toMatchObject({ char: 20, word: 'runs.' })
  })

  it('a paragraph taken out on one while something is drawn at it on the other: the drawing stays, by the nearest words', () => {
    const without = edit(doc, { op: 'remove', id: 'b' })
    const drawn = edit(doc, { op: 'add', block: ink('j', over('b', 6, 'brown.')) })
    for (const merged of [both(without, drawn), both(drawn, without)]) expect(tieIn(merged, 'j')).toMatchObject({ text: 'a', at: 'below' })
  })

  it('two text boxes, each fastened to the other, one on each side: one lets go', () => {
    const box = (id: string, kid: string, x: number): Block[] => [{ id, r: 0, type: 'frame', page: 'p', x, y: 9000, w: 4000, h: 800, kids: [kid] } as Block, para(kid, `Words of ${id}.`, id)]
    const base = apply(note(['One.']), [...box('g', 'gk', 2000), ...box('h', 'hk', 9000)].filter((block) => block.type === 'frame').map((block) => ({ op: 'add', block: { ...block, kids: [] } }) as Op)).doc
    const full = apply(base, [{ op: 'add', block: para('gk', 'Words of g.', 'g') }, { op: 'add', block: para('hk', 'Words of h.', 'h') }]).doc
    const tie = (text: string): Tie => ({ text, at: 'below', dx: 0, dy: 100 })
    const one = edit(full, { op: 'update', id: 'g', set: { tie: tie('hk') } })
    const two = edit(full, { op: 'update', id: 'h', set: { tie: tie('gk') } })
    const merged = both(one, two, full)
    expect([tieIn(merged, 'g'), tieIn(merged, 'h')].filter(Boolean)).toHaveLength(1)
  })
})

// ----- at random -----

const PLAN = fc.array(fc.record({ kind: fc.nat(8), a: fc.nat(50), b: fc.nat(50), text: fc.constantFrom('fox', 'the ', ' a b', 'One two.', '', '中文字', 'x\ny') }), { minLength: 1, maxLength: 14 })
type Plan = { kind: number; a: number; b: number; text: string }

/** One random change of a sheet with things fastened, the ids it makes begun with `mark`. */
function change(doc: Doc, plan: Plan, mark: string): Op[] {
  const texts = doc.block.list().filter((block) => block.type === 'text')
  const things = doc.block.list().filter((block) => block.type === 'ink')
  const frame = doc.block.list().find((block) => block.type === 'frame')!
  const text = texts[plan.a % Math.max(1, texts.length)]
  const thing = things[plan.b % Math.max(1, things.length)]
  const id = `${mark}${doc.rev}`
  const kids = frame.type === 'frame' ? frame.kids : []
  const cut = text ? plan.b % (text.md.length + 1) : 0
  switch (plan.kind) {
    case 0: case 1: return text ? [write(text.id, text.md.slice(0, cut) + plan.text + text.md.slice(cut))] : []
    case 2: return text ? [write(text.id, text.md.slice(0, cut) + text.md.slice(cut + plan.text.length))] : []
    case 3: return text ? [write(text.id, text.md.slice(0, cut)), { op: 'add', block: para(id, text.md.slice(cut), frame.id), at: kids.indexOf(text.id) + 1 }] : []
    case 4: return text ? [{ op: 'remove', id: text.id }] : []
    case 5: return text ? [{ op: 'move', id: text.id, to: { parent: frame.id, at: plan.b % kids.length } }] : []
    case 6: return text ? [{ op: 'add', block: ink(id, plan.b % 3 === 0 ? { text: text.id, at: 'below', dx: plan.a, dy: plan.b } : { ...over(text.id, cut, 'fox'), at: plan.b % 3 === 1 ? 'over' : 'beside' }) }] : []
    case 7: return thing ? [{ op: 'move', id: thing.id, to: { page: 'p', x: 3000 + plan.a * 10, y: 3000 + plan.b * 10 } }] : []
    default: return thing ? [{ op: 'remove', id: thing.id }] : [{ op: 'add', block: para(id, 'The fox again.', frame.id), at: 0 }]
  }
}

describe('fastenings, at random', () => {
  const start = note(['The quick fox runs.', 'It is **brown** fox.', ''], [ink('i', over('a', 10, 'fox')), ink('k', { text: 'b', at: 'below', dx: 0, dy: 100 })])
  const run = (plans: readonly Plan[], mark: string, each?: (doc: Doc, ops: Op[]) => Doc): Doc =>
    plans.reduce((doc, plan) => {
      const ops = change(doc, plan, mark)
      return ops.length === 0 ? doc : each ? each(doc, ops) : apply(doc, ops).doc
    }, start)

  it('hold after any change, and each change undoes exactly', () => {
    fc.assert(fc.property(PLAN, (plans) => void run(plans, 'm', (doc, ops) => step(doc, ops).doc)), { numRuns: 300 })
  })

  it('hold after any merge, the same on both devices, and nothing drawn is lost that neither side took out', () => {
    fc.assert(
      fc.property(PLAN, PLAN, (first, second) => {
        const laptop = run(first, 'm')
        const phone = run(second, 'y')
        const one = merge(laptop, phone, { base: start, first: 'mine' }).doc
        const two = merge(phone, laptop, { base: start, first: 'theirs' }).doc
        expect(sameContent(one, { ...two, rev: one.rev })).toBe(true)
        const reached = become(laptop, one).doc
        expect(structureProblems(reached)).toEqual([])
        expect(sameContent(reached, one)).toBe(true)
        for (const side of [laptop, phone]) for (const block of side.block.list()) if (block.type === 'ink' && !start.block.has(block.id)) expect(one.block.has(block.id)).toBe(true)
      }),
      { numRuns: 300 },
    )
  })
})

describe('what goes with a paragraph a person takes out', () => {
  const text = ['The quick fox runs.', 'It is brown.', 'Title', 'The end.']
  const things = [ink('i', over('a', 10, 'fox')), ink('j', { text: 'b', at: 'below', dx: 0, dy: 100 }), ink('k', over('c', 0, 'Title')), ink('l')]
  const box = { id: 'g', r: 0, type: 'frame', page: 'p', x: 12000, y: 9000, w: 4000, h: 600, kids: [], tie: { text: 'b', at: 'beside', char: 0, word: 'It', dx: 10000, dy: 0 } } as Block
  const doc = note(text, [...things, box])
  /** What went with the change, by paragraph; `cut` for words cut out. */
  const gone = (ops: Op[], cut = false, from = doc): Record<string, string[]> => {
    const done = apply(from, ops)
    return Object.fromEntries([...wentWith(from, done.doc, done.changed, cut)].map(([id, all]) => [id, all.map((one) => one.id)]))
  }
  const remove = (id: string): Op => ({ op: 'remove', id })

  it('is what is fastened to it, but for a text box', () => {
    expect(gone([remove('b')])).toEqual({ b: ['j'] })
    expect(gone([remove('a'), remove('b'), remove('c')])).toEqual({ a: ['i'], b: ['j'], c: ['k'] })
  })

  it('goes too when the paragraph is left empty, its words chosen and deleted at once', () => {
    expect(gone([write('a', '')])).toEqual({ a: ['i'] })
    // From the first word of one paragraph to the last of the next: the first stays, empty.
    expect(gone([write('b', ''), remove('c')])).toEqual({ b: ['j'], c: ['k'] })
  })

  it('stays while a line is taken out letter by letter or word by word, unless it is cut', () => {
    expect(gone([write('c', '')])).toEqual({})
    expect(gone([write('c', '')], true)).toEqual({ c: ['k'] })
    const letter = apply(doc, [write('c', 'T')]).doc
    expect(gone([write('c', '')], false, letter)).toEqual({})
    const empty = apply(letter, [write('c', '')]).doc
    expect(gone([remove('c')], false, empty)).toEqual({})
  })

  it('stays with words that live on: joined, split, moved to another paragraph, or in part', () => {
    expect(gone([write('b', 'It is brown.Title'), remove('c')])).toEqual({})
    // Chosen from the middle of one paragraph to the middle of the next, or from the start of one.
    expect(gone([write('b', 'It isle'), remove('c')])).toEqual({})
    expect(gone([write('b', 'le'), remove('c')])).toEqual({})
    expect(gone([remove('a'), add('n', 'The quick fox runs.', 2)])).toEqual({})
    expect(gone([write('b', 'It is'), write('c', 'le')])).toEqual({})
  })

  it('is nothing where nothing is fastened, or a paragraph becomes a formula', () => {
    expect(gone([remove('d')])).toEqual({})
    const formula = { id: 'm', r: 0, type: 'math', parent: 'f', tex: 'x' } as Block
    expect(gone([remove('b'), { op: 'add', block: formula, at: 1 }])).toEqual({})
  })
})

describe('an older note, its things fastened as two devices open it', () => {
  const doc = note(['The quick fox runs.', 'It is brown.'], [ink('i')])
  /** As a device holds it once opened: fastened where it lies, saved with its next change. */
  const opened = apply(doc, [{ op: 'update', id: 'i', set: { tie: over('a', 10, 'fox') } }]).doc
  const title = (from: Doc, words: string): Doc => apply(from, [{ op: 'update', id: 'b', set: { md: words } }]).doc
  const moved = apply(doc, [{ op: 'move', id: 'i', to: { page: 'p', x: 9000, y: 9000 } }]).doc

  it('never beats a move made on the other: the thing lies where it was put', () => {
    for (const [one, two] of [[title(opened, 'It is red.'), moved], [moved, title(opened, 'It is red.')]] as const) {
      const both = merge(one, two, { base: doc, first: 'mine' }).doc
      expect(both.block.get('i')).toMatchObject({ x: 9000, y: 9000 })
      expect(tieIn(both)).toBeUndefined()
      expect(both.block.get('b')).toMatchObject({ md: 'It is red.' })
    }
  })

  it('is taken from either when neither moved it', () => {
    for (const [one, two] of [[title(opened, 'It is red.'), title(doc, 'It is brown. So.')], [title(doc, 'It is brown. So.'), title(opened, 'It is red.')]] as const) {
      expect(tieIn(merge(one, two, { base: doc, first: 'mine' }).doc)).toMatchObject({ text: 'a', char: 10, word: 'fox' })
    }
  })
})
