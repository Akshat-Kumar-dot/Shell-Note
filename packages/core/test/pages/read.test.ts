// A note whose text runs on through its pages, read and changed by what never draws it: the reading order page by page,
// the outline and the page's picture, room found clear of the text, and the page commands.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  apply, besideFree, blocksList, compileNote, freeSpace, linearise, outline, pageFacts, pageOfBlock, pagePicture, pagesOfKids, pagesSpan, partsOf, readBlocks, readingOrder, SCHEMA_VERSION, selectByKind, toMarkdown, validateDoc,
  type Block, type Doc, type Frame, type Id,
} from '../../src/index.js'

/** A whole A4 page's writing area. */
const TALL = 25700
const COUNT = 60
/** Sixty paragraphs of a line: about 37 to a page. The heading is the forty-first. */
const KIDS = Array.from({ length: COUNT }, (_, i) => `t${i}`)

const picture = (id: Id, page: Id, y: number, x = 3000, w = 4000): Block => ({ id, r: 0, type: 'image', page, x, y, w, h: 3000, asset: 'a91f', alt: `Picture ${id}` }) as Block

function note(more: Block[] = [], h = TALL + 16000, pages: Id[] = ['p1', 'p2', 'p3']): Doc {
  const blocks: Block[] = [
    { id: 'f', r: 0, type: 'frame', page: 'p1', x: 2000, y: 2000, w: 17000, h, kids: KIDS } as Block,
    ...KIDS.map((id, i) => ({ id, r: 0, type: 'text', parent: 'f', role: i === 40 ? 'h2' : 'p', indent: 0, md: `Line ${i}` }) as Block),
    ...more,
  ]
  return validateDoc({
    v: SCHEMA_VERSION, id: 'doc', title: 'Pages', rev: 1, pages,
    page: Object.fromEntries(pages.map((id) => [id, { id, w: 21000, h: 29700, bg: 'blank', free: blocks.filter((block) => 'page' in block && block.page === id).map((block) => block.id) }])),
    block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: { a91f: { mime: 'image/png', w: 400, h: 300, bytes: 10 } }, rules: [],
  })
}
const frame = (doc: Doc, id = 'f'): Frame => doc.block.get(id) as Frame
const ids = (doc: Doc, page?: Id): Id[] => linearise(doc, page === undefined ? {} : { page }).map((item) => item.block.id)

describe('the page each block of a text is on', () => {
  it('is the one it begins on, estimated from the words, or as drawn', () => {
    const doc = note()
    const on = pagesOfKids(doc, frame(doc))
    const first = KIDS.filter((kid) => on.get(kid) === 'p1')
    expect(first.length).toBeGreaterThan(30)
    expect(first.length).toBeLessThan(42)
    expect(KIDS.filter((kid) => on.get(kid) === 'p2')).toEqual(KIDS.slice(first.length))
    expect(pagesSpan(doc, frame(doc))).toEqual([1, 2])
    expect(pageOfBlock(doc, 't0')).toBe('p1')
    expect(pageOfBlock(doc, 't59')).toBe('p2')
    expect(pageOfBlock(doc, 'f')).toBe('p1')
    // Drawn, t20 begins page 2: what comes after it is not before it, whatever the estimate.
    const drawn = pagesOfKids(doc, frame(doc), undefined, (id) => (id === 't20' ? 'p2' : id === 't10' ? 'p1' : undefined))
    expect(drawn.get('t19')).toBe('p1')
    expect(drawn.get('t21')).toBe('p2')
  })
})

describe('the reading order', () => {
  it('goes page by page, each block once, a text read on from where it goes on to a page', () => {
    const doc = note([picture('x', 'p1', 10000), picture('y', 'p2', 25000)])
    const all = ids(doc)
    expect(all.slice().sort()).toEqual(doc.block.ids().slice().sort())
    const on = pagesOfKids(doc, frame(doc))
    const split = KIDS.findIndex((kid) => on.get(kid) === 'p2')
    expect(all).toEqual(['f', ...KIDS.slice(0, split), 'x', ...KIDS.slice(split), 'y'])
    expect(ids(doc, 'p2')).toEqual([...KIDS.slice(split), 'y'])
    expect(ids(doc, 'p3')).toEqual([])
    expect([...readingOrder(doc)].map((item) => item.block.id).sort()).toEqual(all.slice().sort())
    // Written out, page 1's picture stands between the two pages' words.
    const markdown = toMarkdown(doc).markdown
    expect(markdown.indexOf('Picture x')).toBeLessThan(markdown.indexOf('Line 59'))
    expect(markdown.indexOf('Picture x')).toBeGreaterThan(markdown.indexOf('Line 20'))
  })

  it('gives each block once, and its pages together the whole, whatever the text’s height and what is drawn', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5 * TALL }), fc.array(fc.option(fc.constantFrom('p1', 'p2', 'p3'), { nil: undefined }), { minLength: COUNT, maxLength: COUNT }), (h, drawnOn) => {
        const doc = note([picture('y', 'p2', 8000)], h)
        const drawn = (id: Id): Id | undefined => drawnOn[KIDS.indexOf(id)]
        const whole = linearise(doc, { drawn }).map((item) => item.block.id)
        expect(whole.slice().sort()).toEqual(doc.block.ids().slice().sort())
        expect(whole.filter((id) => id.startsWith('t'))).toEqual(KIDS)
        expect(doc.pages.flatMap((page) => linearise(doc, { page, drawn }).map((item) => item.block.id))).toEqual(whole)
      }),
      { numRuns: 60 },
    )
  })

  it('chooses the headings of the page the chosen block is on', () => {
    const doc = note()
    expect(selectByKind(doc, { blocks: ['t59'] }, 'make all headings blue')?.selection.blocks).toEqual(['t40'])
    expect(selectByKind(doc, { blocks: ['t2'] }, 'make all headings blue')?.selection.blocks).toEqual([])
  })
})

describe('the note in words', () => {
  it('says which pages the text is on, and names it again on each', () => {
    const doc = note([picture('y', 'p2', 25000)])
    const lines = outline(doc).split('\n')
    expect(lines).toContain('f frame, runs on to page 2')
    const second = lines.indexOf('page 2/3 p2')
    expect(lines[second + 1]).toBe('f frame, from page 1')
    expect(lines[second + 2]).toMatch(/^ {2}t\d+ p Line/u)
    expect(outline(doc, { page: 'p2' }).split('\n')[2]).toBe('f frame, from page 1')
    expect(readBlocks(doc, ['f'])).toContain('on pages 1 to 2')
    const list = blocksList(doc, 2)
    expect(list).toContain('f · text frame, goes on here from page 1')
    expect(list).toContain('about "Line 40"')
    expect(list).not.toContain('"Line 3"')
  })

  it('shows a page the text runs on to with the words that begin there, and what is empty under them', () => {
    const doc = note()
    const facts = pageFacts(doc, 2)
    expect(facts.blocks[0]!.frame).toBe('f')
    expect(facts.blocks.at(-1)!.id).toBe('t59')
    expect(facts.overlaps).toEqual([])
    expect(pagePicture(doc, 2)).toContain('continued from page 1')
    expect(pagePicture(doc, 1)).toContain('continues on page 2')
    expect(pageFacts(doc, 3).empty).toBe('all')
    // A picture under the text's part of page 2 overlaps nothing; one on it does.
    expect(pageFacts(note([picture('y', 'p2', 25000)]), 2).overlaps).toEqual([])
    expect(pageFacts(note([picture('y', 'p2', 8000)]), 2).overlaps).toEqual([['f', 'y']])
  })
})

describe('room beside and below a text that runs on', () => {
  it('is never on the text, on any page it goes through', () => {
    const doc = note()
    expect(freeSpace(doc, 'p1', 3000, 2000, 5000, 3000)).toBeUndefined()
    const spot = freeSpace(doc, 'p2', 3000, 2000, 5000, 3000)!
    expect(spot.y).toBeGreaterThanOrEqual(2000 + 16000)
    expect(besideFree(doc, frame(doc), 'after', 3000)).toMatchObject({ page: 'p2', y: 2000 + 16000 + 500 })
    // Asked for through the commands: at the bottom of page 2, none at its top, and below the text.
    const context = { page: 2, taken: (id: string) => doc.block.has(id) }
    const at = (input: object): Block => {
      const compiled = compileNote(doc, 'box.new', { words: 'A box', ...input }, context)
      return apply(doc, compiled.ops).doc.block.get((compiled.ops[0] as { block: Block }).block.id)!
    }
    expect(at({ to: 'bottom', page: 2 })).toMatchObject({ page: 'p2' })
    expect((at({ to: 'bottom', page: 2 }) as Frame).y).toBeGreaterThan(18000)
    expect(at({ below: 'f' })).toMatchObject({ page: 'p2' })
    expect(() => at({ to: 'top left', page: 2 })).toThrow('No room at the top left on page 2')
  })
})

describe('the page commands where a text runs', () => {
  const context = (doc: Doc) => ({ page: 1, taken: (id: string) => doc.block.has(id) || id in doc.page })
  const words = (doc: Doc): Id[] => linearise(doc).map((item) => item.block.id).filter((id) => /^t\d+$/u.test(id))

  it('puts a page in between: the text is parted there and goes on after it', () => {
    const doc = note()
    const now = apply(doc, compileNote(doc, 'page.add', { after: '1' }, context(doc)).ops).doc
    expect(now.pages).toHaveLength(4)
    expect(partsOf(now, frame(now))).toHaveLength(1)
    const rest = now.block.get((now.block.get('t59') as { parent: Id }).parent) as Frame
    expect(rest).toMatchObject({ page: 'p2', y: 2000 })
    expect(words(now)).toEqual(KIDS)
    // The new page takes words of its own, in its text box.
    const added = compileNote(now, 'text.add', { page: 2, words: 'Between' }, context(now)).ops[0] as { block: { parent: Id } }
    expect(frame(now, added.block.parent).page).toBe(now.pages[1])
  })

  it('moves a page with its words, and takes one out with the words that begin on it, saying how much went', () => {
    const doc = note()
    const moved = apply(doc, compileNote(doc, 'page.move', { page: 2, to: '1' }, context(doc)).ops).doc
    expect(moved.pages[0]).toBe('p2')
    expect(words(moved)[0]).not.toBe('t0')
    expect(words(moved).slice().sort()).toEqual(KIDS.slice().sort())
    const on = pagesOfKids(doc, frame(doc))
    const second = KIDS.filter((kid) => on.get(kid) === 'p2')
    const removal = compileNote(doc, 'page.remove', { page: 2 }, context(doc))
    expect(removal.said).toContain(`and the ${second.length} blocks on it`)
    const left = apply(doc, removal.ops).doc
    expect(left.pages).toEqual(['p1', 'p3'])
    expect(words(left)).toEqual(KIDS.filter((kid) => !second.includes(kid)))
  })
})
