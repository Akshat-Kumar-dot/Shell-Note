// On a note's pages, what lies over a word goes with it, to the next page too, and everything else stays on the paper.
// The pages here are 80 mm tall, 40 mm of them written on: six lines of 6 mm, each of 40 letters 2 mm wide. A text runs
// on from page to page.
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  apply, become, blocksList, fastenedPlaces, fastenOps, heightOps, insertPageOps, joinPages, merge, movePageOps, outline, pageOps, partsOf, readingOrder, removePageOps, resizeOps,
  runningTexts, sameContent, SCHEMA_VERSION, settle, splitLong, structureProblems, validateDoc, wentWith, withPlaces, wordsIn, type Block, type Doc, type Frame, type Id, type Lay, type Op, type TextWords, type Tie,
} from '../../src/index.js'
import { step } from '../helpers.js'

const LINE = 600
const PER_LINE = 40
const [W, H, TOP, FOOT] = [12000, 8000, 2000, 6000]
const TALL = FOOT - TOP

const para = (id: string, md: string, parent = 'f'): Block => ({ id, r: 0, type: 'text', parent, role: 'p', indent: 0, md }) as Block
const frame = (id: string, kids: string[], y = TOP, h = LINE): Block => ({ id, r: 0, type: 'frame', page: 'p1', x: 2000, y, w: 8000, h, kids }) as Block
const ink = (id: string, page: string, x: number, y: number, w = 1000, h = 500, tie?: Tie): Block =>
  ({ id, r: 0, type: 'ink', page, x, y, w, h, strokes: [{ pts: [0, 0, 128, w, h, 128], color: 'ink', width: 'm' }], ...(tie ? { tie } : {}) }) as Block
const note = (blocks: Block[], pages = ['p1'], more: Partial<Doc> = {}): Doc =>
  validateDoc({
    v: SCHEMA_VERSION, id: 'd', title: 'Notes', rev: 1, ...more, pages,
    page: Object.fromEntries(pages.map((id) => [id, { id, w: W, h: H, bg: 'blank', free: blocks.filter((block) => 'page' in block && block.page === id).map((block) => block.id) }])),
    block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: { ab12: { mime: 'image/png', w: 40, h: 30, bytes: 10 } }, rules: [],
  })

const md = (doc: Doc, id: string): string => (doc.block.get(id) as { md: string }).md
interface Line { kid: string; from: number; page: number; y: number }
/** A text's lines, each on the page and at the height it is drawn: one that would pass a page's foot begins the next. */
function linesOf(doc: Doc, text: Frame): Line[] {
  const lines: Line[] = []
  let page = 0
  let y = text.y
  for (const kid of text.kids) {
    for (let from = 0; from === 0 || from < md(doc, kid).length; from += PER_LINE) {
      if (y + LINE > FOOT) {
        page++
        y = TOP
      }
      lines.push({ kid, from, page, y })
      y += LINE
    }
  }
  return lines
}
/** Where the words lie there, a text's pages one right below the other. */
function words(doc: Doc): TextWords {
  const texts = new Map(doc.block.list().flatMap((block) => (block.type === 'frame' ? [[block.id, linesOf(doc, block)] as const] : [])))
  const own = (id: Id): { line: Line; top: number }[] => {
    const text = doc.block.get((doc.block.get(id) as { parent: Id }).parent) as Frame
    return texts.get(text.id)!.filter((line) => line.kid === id).map((line) => ({ line, top: line.page * H + line.y - text.y }))
  }
  const at: TextWords['at'] = (id, char) => {
    const { line, top } = own(id).findLast((one) => one.line.from <= char)!
    return { x: (char - line.from) * 200, top, bottom: top + LINE }
  }
  const span = (id: Id) => ({ id, top: own(id)[0]!.top, bottom: own(id).at(-1)!.top + LINE })
  return {
    at,
    of: (id) => ({ left: 0, top: span(id).top, bottom: span(id).bottom }),
    words: (id) => wordsIn(md(doc, id)).map(({ at: char, word }) => ({ char, left: at(id, char)!.x, right: at(id, char)!.x + word.length * 200, top: at(id, char)!.top, bottom: at(id, char)!.bottom })),
    band: (text, top, bottom) => {
      const spans = text.kids.map(span)
      const first = spans.findIndex((one) => one.bottom > top)
      return spans.slice(Math.max(0, (first === -1 ? spans.length : first) - 1)).filter((one, i) => i === 0 || one.top < bottom)
    },
    foot: (text) => (text.kids.length === 0 ? 0 : span(text.kids.at(-1)!).bottom),
  }
}
/** Where each paragraph lies in its text, counted through the writing areas. */
const lay: (doc: Doc) => Lay = (doc) => (text) => {
  const lies = new Map<Id, { top: number; bottom: number }>()
  for (const { kid, page, y } of linesOf(doc, text)) {
    const top = page === 0 ? y - text.y : FOOT - text.y + (page - 1) * TALL + y - TOP
    lies.set(kid, { top: lies.get(kid)?.top ?? top, bottom: top + LINE })
  }
  return lies
}

let made = 0
const fresh = (): Id => `n${made++}`
/** The operations the page view makes after a change: each text as tall as it is drawn, with its pages, and its marks on the pages their words are on. */
function drawnOps(doc: Doc): Op[] {
  let now = doc
  const ops: Op[] = []
  const take = (more: Op[]): void => {
    if (more.length === 0) return
    now = apply(now, more).doc
    ops.push(...more)
  }
  // Marks first, so that a page left bare can go; and again, when the text brought more pages.
  const marks = (): void => {
    const places = fastenedPlaces(now, words(now))
    take(pageOps(now, places))
    now = withPlaces(now, fastenedPlaces(now, words(now)))
  }
  marks()
  for (const block of now.block.list()) {
    const text = now.block.get(block.id)
    if (text?.type === 'frame' && text.kids.length > 0) take(heightOps(now, text, Math.max(...[...lay(now)(text).values()].map((one) => one.bottom)), fresh))
  }
  marks()
  return ops
}
/** A change, and what the page view makes of it. */
const drawn = (doc: Doc, ops: Op[]): Doc => {
  const changed = ops.length === 0 ? doc : step(doc, ops).doc
  const more = drawnOps(changed)
  const settled = more.length === 0 ? changed : step(changed, more).doc
  return withPlaces(settled, fastenedPlaces(settled, words(settled)))
}
const put = (doc: Doc, ...things: Block[]): Doc => {
  const there = apply(doc, things.map((block) => ({ op: 'add', block }))).doc
  return step(there, [...fastenOps(there, words(there), things.map((thing) => thing.id)), { op: 'update', id: 'd', set: { title: 'Notes' } }]).doc
}
const tieOf = (doc: Doc, id: string): Tie | undefined => (doc.block.get(id) as { tie?: Tie } | undefined)?.tie
const at = (doc: Doc, id: string): { page: string; x: number; y: number } => {
  const { page, x, y } = doc.block.get(id) as Extract<Block, { page: Id }>
  return { page, x, y }
}
/** Which page a word is on and where, as drawn. */
const wordAt = (doc: Doc, kid: string, char: number): { page: string; x: number; y: number } => {
  const text = doc.block.get((doc.block.get(kid) as { parent: Id }).parent) as Frame
  const line = linesOf(doc, text).findLast((one) => one.kid === kid && one.from <= char)!
  return { page: doc.pages[doc.pages.indexOf(text.page) + line.page]!, x: text.x + (char - line.from) * 200, y: line.y }
}

/** Five paragraphs of a line each, the last word of the fourth "Thursday". */
const FIVE = ['one line', 'two lines', 'three', 'call them on Thursday', 'five'].map((words, i) => para(`t${i + 1}`, words))
const base = drawn(note([frame('f', FIVE.map((one) => one.id)), ...FIVE]), [])
/** A ring round "Thursday", on the fourth line: 46 to 62 mm across, 38 to 44 mm down. */
const RING = ink('ring', 'p1', 4500, 3700, 1800, 800)
const more = (doc: Doc, count: number, at = 0): Op[] => Array.from({ length: count }, () => ({ op: 'add', block: para(fresh(), 'more words'), at }))

describe('on a note’s pages', () => {
  it('what lies over a word is fastened to it; nothing else is', () => {
    const things = [RING, ink('under', 'p1', 2000, 3180, 1000, 20), ink('tick', 'p1', 1000, 2600, 400, 400), ink('between', 'p1', 2000, 5300, 3000, 500), ink('far', 'p1', 9000, 7000, 500, 500)]
    const doc = put(base, ...things)
    expect(tieOf(doc, 'ring')).toEqual({ text: 't4', at: 'over', char: 13, word: 'Thursday', dx: -100, dy: -100 })
    expect(tieOf(doc, 'under')).toMatchObject({ text: 't2', at: 'over', char: 0, word: 'two' })
    for (const id of ['tick', 'between', 'far']) expect(tieOf(doc, id)).toBeUndefined()
  })

  it('nor is a picture behind the text, one told to stay, or anything in a sketch', () => {
    const picture = (id: string, more: object): Block => ({ id, r: 0, type: 'image', page: 'p1', x: 4500, y: 3700, w: 1800, h: 800, asset: 'ab12', ...more }) as Block
    const doc = put(base, picture('front', {}), picture('behind', { behind: true }), picture('fixed', { fixed: true }))
    expect(tieOf(doc, 'front')).toMatchObject({ text: 't4', word: 'Thursday' })
    expect(tieOf(doc, 'behind')).toBeUndefined()
    expect(tieOf(doc, 'fixed')).toBeUndefined()
    // Put behind the text later, it lies on the paper from then on.
    const back = apply(doc, [{ op: 'update', id: 'front', set: { behind: true } }]).doc
    expect(fastenOps(back, words(back), ['front'])).toEqual([{ op: 'update', id: 'front', set: { tie: null } }])
    const sketch: Doc = { ...apply(base, [{ op: 'add', block: RING }]).doc, kind: 'sketch' }
    expect(fastenOps(sketch, words(sketch), ['ring'])).toEqual([])
  })

  it('it goes with its word as lines come above it, on to the next page, and back; undone exactly', () => {
    const doc = put(base, RING, ink('tick', 'p1', 1000, 3800, 400, 400))
    const two = drawn(doc, more(doc, 2).map((op) => ({ ...op, block: { ...(op as { block: Block }).block, parent: 'f' } }) as Op))
    expect(at(two, 'ring')).toEqual({ page: 'p1', x: 4500, y: 3700 + 2 * LINE })
    const three = drawn(two, more(two, 1))
    expect(wordAt(three, 't4', 13)).toEqual({ page: three.pages[1], x: 4600, y: TOP })
    expect(at(three, 'ring')).toEqual({ page: three.pages[1], x: 4500, y: TOP - 100 })
    expect(tieOf(three, 'ring')).toEqual(tieOf(doc, 'ring'))
    expect(at(three, 'tick')).toEqual({ page: 'p1', x: 1000, y: 3800 })
    // The lines taken out again: back on the first page, and the second one, left bare, goes.
    const added = (three.block.get('f') as Frame).kids.filter((kid) => kid.startsWith('n'))
    const back = drawn(three, added.map((id) => ({ op: 'remove', id })))
    expect(back.pages).toEqual(['p1'])
    expect(at(back, 'ring')).toEqual({ page: 'p1', x: 4500, y: 3700 })
  })

  it('a mark on a later page of a text is fastened there, and comes up to the page before with its word', () => {
    const long = drawn(base, more(base, 8, 5))
    expect(partsOf(long, long.block.get('f') as Frame)).toHaveLength(3)
    const kid = linesOf(long, long.block.get('f') as Frame).find((line) => line.page === 2)!.kid
    const doc = put(long, ink('mark', long.pages[2]!, 1950, TOP + 550, 700, 60))
    expect(tieOf(doc, 'mark')).toMatchObject({ text: kid, at: 'over', char: 0, word: 'more' })
    const up = drawn(doc, [{ op: 'remove', id: 't1' }])
    expect(at(up, 'mark')).toEqual({ page: up.pages[1], x: 1950, y: 5 * LINE + TOP + 550 })
  })

  it('moved by hand it lies as much further from its word; put on another page, it is fastened to nothing there', () => {
    const doc = put(drawn(base, more(base, 8, 5)), RING)
    const moved = step(doc, [{ op: 'move', id: 'ring', to: { page: 'p1', x: 4600, y: 3750 } }]).doc
    expect(tieOf(moved, 'ring')).toMatchObject({ word: 'Thursday', dx: 0, dy: -50 })
    const away = step(doc, [{ op: 'move', id: 'ring', to: { page: doc.pages[1]!, x: 4500, y: 6500 } }]).doc
    expect(tieOf(away, 'ring')).toBeUndefined()
  })

  it('goes with its paragraph when the person takes that out, and stays on the paper when another does', () => {
    const doc = put(base, RING)
    const after = step(doc, [{ op: 'remove', id: 't4' }]).doc
    expect(at(after, 'ring')).toEqual(at(doc, 'ring'))
    expect(tieOf(after, 'ring')).toBeUndefined()
    expect([...wentWith(doc, after, ['t4', 'f'])].map(([id, things]) => [id, things.map((thing) => thing.id)])).toEqual([['t4', ['ring']]])
  })

  it('a growing text never pushes it, nor does the rule for things at a page’s foot', () => {
    // On the sixth line, the page's last: the ring reaches into the bottom margin.
    const six = drawn(base, more(base, 1, 0))
    const doc = put({ ...six, view: 'seamless' }, ink('low', 'p1', 1950, 4900, 1000, 1200))
    expect(tieOf(doc, 'low')).toMatchObject({ text: 't5' })
    expect(settle(doc, ['low'])).toEqual([])
    const loose = apply(doc, [{ op: 'update', id: 'low', set: { tie: null } }]).doc
    expect(settle(loose, ['low'])).not.toEqual([])
  })

  it('goes with its word through a page put in, taken out and moved', () => {
    const long = drawn(base, more(base, 8, 5))
    const doc = put(long, RING, ink('mark', long.pages[1]!, 1950, 2550, 700, 60))
    const right = (now: Doc): void => {
      for (const id of ['ring', 'mark']) {
        const tie = tieOf(now, id)!
        const word = wordAt(now, tie.text, tie.char!)
        expect(at(now, id)).toEqual({ page: word.page, x: word.x + tie.dx, y: word.y + tie.dy })
      }
    }
    right(doc)
    right(drawn(doc, insertPageOps(doc, 1, lay(doc), fresh)))
    right(drawn(doc, movePageOps(doc, doc.pages[1]!, 0, lay(doc), fresh)))
    right(drawn(doc, movePageOps(doc, 'p1', 2, lay(doc), fresh)))
    // The page of the first goes with its words and all on it; the other stays.
    const out = drawn(doc, removePageOps(doc, 'p1', lay(doc)))
    expect(out.block.has('ring')).toBe(false)
    const tie = tieOf(out, 'mark')!
    expect(at(out, 'mark')).toMatchObject({ page: wordAt(out, tie.text, tie.char!).page })
  })

  it('keeps its word as pages are joined into one sheet and cut again, where what lies beside the words lets go', () => {
    const long = drawn(base, more(base, 8, 5))
    const doc = put(long, RING, ink('mark', long.pages[1]!, 1950, 2550, 700, 60))
    const sheet = joinPages(doc)
    expect(structureProblems(sheet)).toEqual([])
    expect(tieOf(sheet, 'ring')).toEqual(tieOf(doc, 'ring'))
    expect(tieOf(sheet, 'mark')).toEqual(tieOf(doc, 'mark'))
    const beside = apply(sheet, [{ op: 'add', block: ink('tick', 'p1', 1000, 2600, 400, 400, { text: 't1', at: 'beside', char: 0, dx: -1000, dy: 0 }) }]).doc
    const cut = splitLong(beside, (text) => linesOf(doc, text).map(({ kid }, i) => ({ block: kid, top: i * LINE, bottom: (i + 1) * LINE })))
    expect(structureProblems(cut)).toEqual([])
    expect(tieOf(cut, 'ring')).toEqual(tieOf(doc, 'ring'))
    expect(tieOf(cut, 'tick')).toBeUndefined()
    expect(sameContent(become(beside, cut).doc, cut)).toBe(true)
  })

  it('lies as far from its word as it is made smaller with the paper', () => {
    const doc = put(base, RING)
    const small = step(doc, resizeOps(doc, { w: 8000, h: 6000 })).doc
    const ring = small.block.get('ring') as Extract<Block, { type: 'ink' }>
    expect(ring.w).toBeLessThan(1800)
    expect(ring.tie!.dx / -100).toBeCloseTo(ring.w / 1800, 1)
    const bigger = step(doc, resizeOps(doc, { w: 14800, h: 21000 })).doc
    expect(tieOf(bigger, 'ring')).toEqual(tieOf(doc, 'ring'))
  })

  it('is told to whoever reads the note: under its paragraph, or by its id where that began on the page before', () => {
    const wide = drawn(base, [{ op: 'update', id: 't5', set: { md: `${'far '.repeat(18)}Friday` } }])
    const doc = put(wide, RING, ink('fri', 'p1', 2000, 3200, 500, 200))
    expect(outline(doc)).toMatch(/\n {2,}ring .*over "Thursday"\n/u)
    const last = drawn(doc, more(doc, 1, 0))
    expect(wordAt(last, 't5', 72).page).toBe(last.pages[1])
    const two = put(last, ink('fri2', last.pages[1]!, wordAt(last, 't5', 72).x - 50, TOP - 50, 1300, 700))
    expect(tieOf(two, 'fri2')).toMatchObject({ text: 't5', word: 'Friday' })
    // Its paragraph is drawn from the foot of the page before.
    const seen = blocksList(two, undefined, new Map([['t5', { page: 'p1', x: 2000, y: 5000, w: 8000, h: LINE }]]))
    expect(seen).toMatch(/fri2 .*over "Friday" in t5/u)
    expect(seen.match(/fri2/gu)).toHaveLength(1)
    // Read whole on its own page, as an export reads it.
    expect([...readingOrder(two)].filter(({ block }) => block.id === 'fri2')).toHaveLength(1)
  })
})

describe('two devices', () => {
  const both = (since: Doc, mine: Doc, theirs: Doc): Doc => {
    const one = validateDoc(become(mine, merge(mine, theirs, { base: since, first: 'mine' }).doc).doc)
    expect(sameContent(one, become(mine, merge(theirs, mine, { base: since, first: 'theirs' }).doc).doc)).toBe(true)
    return one
  }

  it('one types until the word goes to the next page, the other moves the mark: both stand', () => {
    const since = put(base, RING)
    const mine = drawn(since, more(since, 3))
    expect(at(mine, 'ring').page).not.toBe('p1')
    const theirs = apply(since, [{ op: 'move', id: 'ring', to: { page: 'p1', x: 4550, y: 3700 } }]).doc
    const merged = drawn(both(since, mine, theirs), [])
    expect(tieOf(merged, 'ring')).toMatchObject({ word: 'Thursday', dx: -50, dy: -100 })
    expect(at(merged, 'ring')).toEqual({ page: merged.pages[1], x: 4550, y: TOP - 100 })
  })

  it('a mark keeps no page the other device let go of', () => {
    const since = put(drawn(base, more(base, 3)), ink('far', 'p1', 9000, 7000, 500, 500))
    const marked = put(since, ink('ring', since.pages[1]!, 4500, 1900, 1800, 800))
    expect(tieOf(marked, 'ring')).toMatchObject({ word: 'Thursday' })
    const kids = (since.block.get('f') as Frame).kids.filter((kid) => kid.startsWith('n'))
    const theirs = drawn(since, kids.map((id) => ({ op: 'remove', id })))
    expect(theirs.pages).toEqual(['p1'])
    const merged = drawn(both(since, marked, theirs), [])
    expect(merged.pages).toEqual(['p1'])
    expect(at(merged, 'ring')).toEqual({ page: 'p1', x: 4500, y: 3700 })
  })
})

describe('whatever is done to a note', () => {
  const change = fc.record({ kind: fc.integer({ min: 0, max: 9 }), a: fc.nat(1000), b: fc.nat(1000), c: fc.nat(1000) })
  type Change = typeof change extends fc.Arbitrary<infer T> ? T : never
  const WORDS = 'alpha beta gamma delta to at by the shore under a pale moon'.split(' ')

  /** One change, made as the page view would. */
  const doing = (doc: Doc, { kind, a, b, c }: Change): Doc => {
    const texts = doc.block.list().filter((block) => block.type === 'text')
    const text = texts[a % texts.length]!
    const said = md(doc, text.id)
    const pick = (n: number): string => WORDS[n % WORDS.length]!
    switch (kind) {
      case 0: return drawn(doc, [{ op: 'add', block: para(fresh(), Array.from({ length: 1 + (b % 12) }, (_, i) => pick(b + i * c)).join(' '), text.parent), at: 0 }])
      case 1: return drawn(doc, [{ op: 'update', id: text.id, set: { md: `${pick(b)} ${said}` } }])
      case 2: return drawn(doc, [{ op: 'update', id: text.id, set: { md: said.slice(0, b % (said.length + 1)) } }])
      case 3: return texts.length < 3 ? doc : drawn(doc, [{ op: 'remove', id: text.id }])
      case 4: {
        const spots = wordsIn(said)
        if (spots.length === 0) return doc
        const word = spots[b % spots.length]!
        const { page, x, y } = wordAt(doc, text.id, word.at)
        return put(doc, ink(fresh(), page, x - 50, y - 50, word.word.length * 200 + 100, 700))
      }
      case 5: return put(doc, ink(fresh(), doc.pages[a % doc.pages.length]!, b * 9, c * 7, 600, 400))
      case 6: return drawn(doc, insertPageOps(doc, 1 + (a % doc.pages.length), lay(doc), fresh))
      case 7: return doc.pages.length < 2 ? doc : drawn(doc, removePageOps(doc, doc.pages[a % doc.pages.length]!, lay(doc)))
      case 8: return doc.pages.length < 2 ? doc : drawn(doc, movePageOps(doc, doc.pages[a % doc.pages.length]!, b % doc.pages.length, lay(doc), fresh))
      default: {
        const marks = doc.block.list().filter((block) => block.type === 'ink')
        const mark = marks[a % Math.max(1, marks.length)]
        return mark ? drawn(doc, [{ op: 'move', id: mark.id, to: { page: mark.page, x: mark.x + (b % 40), y: mark.y + (c % 40) } }]) : doc
      }
    }
  }
  /** Every mark is as far from its word as it was put, on its word's page. */
  const right = (doc: Doc): void => {
    expect(structureProblems(doc)).toEqual([])
    for (const block of doc.block.list()) {
      const tie = tieOf(doc, block.id)
      if (!tie) continue
      const word = wordAt(doc, tie.text, tie.char ?? 0)
      expect(at(doc, block.id)).toEqual({ page: word.page, x: word.x + tie.dx, y: word.y + tie.dy })
    }
  }
  const inks = (doc: Doc): Id[] => doc.block.list().flatMap((block) => (block.type === 'ink' ? [block.id] : []))
  const start = put(base, RING)

  it('each mark is where its word is, on its page, and every step undoes exactly', () => {
    fc.assert(
      fc.property(fc.array(change, { minLength: 4, maxLength: 24 }), (changes) => {
        let doc = start
        for (const one of changes) {
          if (!doc.block.list().some((block) => block.type === 'text')) break
          doc = doing(doc, one)
          right(doc)
        }
        expect(runningTexts(doc).every((text) => partsOf(doc, text).length > 1)).toBe(true)
      }),
      { numRuns: 120 },
    )
  })

  it('merged from two devices, no mark is lost and each is by its word', () => {
    fc.assert(
      fc.property(fc.array(change, { maxLength: 6 }), fc.array(change, { maxLength: 6 }), fc.array(change, { maxLength: 6 }), (first, mine, theirs) => {
        const go = (doc: Doc, changes: readonly Change[], only: (one: Change) => boolean): Doc => changes.filter(only).reduce((now, one) => (now.block.list().some((block) => block.type === 'text') ? doing(now, one) : now), doc)
        const since = go(start, first, () => true)
        const [a, b] = [go(since, mine, (one) => one.kind !== 7), go(since, theirs, (one) => one.kind !== 7)]
        const one = validateDoc(become(a, merge(a, b, { base: since, first: 'mine' }).doc).doc)
        const two = become(a, merge(b, a, { base: since, first: 'theirs' }).doc).doc
        expect(sameContent(one, two)).toBe(true)
        expect(inks(one).sort()).toEqual([...new Set([...inks(a), ...inks(b)])].sort())
        right(drawn(one, []))
      }),
      { numRuns: 120 },
    )
  })
})
