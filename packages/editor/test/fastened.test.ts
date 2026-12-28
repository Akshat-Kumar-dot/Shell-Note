// What is fastened to words on an endless sheet and on pages, in the editor: what moves down as a text grows moves as one; what a
// person deletes or cuts takes along what is fastened to it, what an AI takes out does not; and an older note's things
// fastened as it is opened are no change of the note.
import { apply, createDoc, SCHEMA_VERSION, validateDoc, type Block, type Doc, type Op, type Tie } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { alsoFastened, thingsPut, withClipboard } from '../src/fastened.js'
import { EditorStore, roomOps, type Change } from '../src/index.js'

const para = (id: string, md: string, parent = 'f'): Block => ({ id, r: 0, type: 'text', parent, role: 'p', indent: 0, md }) as Block
const frame = (id: string, x: number, y: number, w: number, h: number, kids: string[], tie?: Tie): Block => ({ id, r: 0, type: 'frame', page: 'p', x, y, w, h, kids, ...(tie ? { tie } : {}) }) as Block
const ink = (id: string, x: number, y: number, tie?: Tie, w = 1000, h = 500): Block =>
  ({ id, r: 0, type: 'ink', page: 'p', x, y, w, h, strokes: [{ pts: [0, 0, 128, w, h, 128], color: 'ink', width: 'm' }], ...(tie ? { tie } : {}) }) as Block
const note = (blocks: Block[], long: boolean): Doc =>
  validateDoc({
    v: SCHEMA_VERSION, id: 'doc', title: 'Notes', rev: 5, pages: ['p'],
    page: { p: { id: 'p', w: 21000, h: 29700, bg: 'blank', ...(long ? { long } : {}), free: blocks.filter((block) => 'page' in block).map((block) => block.id) } },
    block: Object.fromEntries(blocks.map((block) => [block.id, block])), asset: {}, rules: [],
  })
const sheet = (...blocks: Block[]): Doc => note(blocks, true)
const paged = (...blocks: Block[]): Doc => note(blocks, false)

/** The text `f`, 20 mm down and 30 mm tall, of two paragraphs. */
const text = [frame('f', 2000, 2000, 10000, 3000, ['a', 'b']), para('a', 'The quick fox runs.'), para('b', 'It is brown.')]
/** How far down each thing goes when `f` grows by 20 mm. */
const pushed = (doc: Doc, was?: ReadonlyMap<string, number>): Record<string, number> => {
  const now = apply(doc, roomOps(doc, 'f', 5000, was)).doc
  return Object.fromEntries(doc.page.p!.free.flatMap((id) => {
    const by = (now.block.get(id) as { y: number }).y - (doc.block.get(id) as { y: number }).y
    return by === 0 ? [] : [[id, by]]
  }))
}

describe('a text that grows on an endless sheet', () => {
  it('pushes a drawing down whole, by as much as its first piece must go', () => {
    // 5 mm under the text, three pieces 10 mm apart: the foot goes 20 mm down.
    const doc = sheet(...text, ink('i', 3000, 5500), ink('j', 3000, 7000), ink('k', 14000, 7000), ink('l', 12500, 6200))
    expect(pushed(doc)).toEqual({ i: 2000, j: 2000 })
    // One that reaches past the text's side goes with the piece under it.
    const wide = sheet(...text, ink('i', 3000, 5500, undefined, 8800), ink('j', 12500, 6200))
    expect(pushed(wide)).toEqual({ i: 2000, j: 2000 })
  })

  it('leaves what lies over its words, or beside it, and what is far enough below', () => {
    const doc = sheet(...text, ink('i', 2500, 4600, { text: 'b', at: 'over', char: 0, word: 'It', dx: 0, dy: 0 }), ink('j', 13000, 4000), ink('k', 3000, 12000))
    expect(pushed(doc)).toEqual({})
  })

  it('pushes a text box with what hangs on its words, which its words then carry', () => {
    const hung: Tie = { text: 'c', at: 'beside', char: 0, word: 'Aside', dx: 5000, dy: 0 }
    const doc = sheet(...text, frame('g', 2000, 5500, 4000, 600, ['c']), para('c', 'Aside', 'g'), ink('i', 7000, 5500, hung), ink('j', 7000, 6300))
    // The box goes down by a change; what hangs on it follows its words, which is none, and yet pushes what is under it.
    expect(pushed(doc)).toEqual({ g: 2000, j: 2000 })
  })

  it('what went down with its words pushes on what lies under it', () => {
    // `i` hangs below the text and has gone down 20 mm with it; `j`, 30 mm further down than it lay, is reached.
    const doc = sheet(...text, ink('i', 3000, 7500, { text: 'b', at: 'below', dx: 1000, dy: 500 }), ink('j', 3000, 7800))
    expect(pushed(doc, new Map([['i', 5500]]))).toEqual({ j: 700 })
  })
})

describe('what a change put down', () => {
  const doc = sheet(...text, ink('i', 3000, 7500))
  const put = (...ops: Op[]): ReturnType<typeof thingsPut> => {
    const done = apply(doc, ops)
    return thingsPut(doc, done.doc, done.changed)
  }

  it('is what is new, moved or of another size, and whether words changed with it', () => {
    expect(put({ op: 'add', block: ink('j', 100, 100) })).toEqual({ things: ['j'], words: false })
    expect(put({ op: 'move', id: 'i', to: { page: 'p', x: 3000, y: 9000 } })).toEqual({ things: ['i'], words: false })
    expect(put({ op: 'remove', id: 'i' })).toEqual({ things: [], words: false })
    expect(put({ op: 'update', id: 'a', set: { md: 'The slow fox runs.' } })).toEqual({ things: [], words: true })
    // Words set to another width lie elsewhere; a text box moved takes them as they lie.
    expect(put({ op: 'update', id: 'f', set: { w: 9000 } })).toEqual({ things: [], words: true })
    expect(put({ op: 'move', id: 'f', to: { page: 'p', x: 2000, y: 2500 } })).toEqual({ things: ['f'], words: false })
  })
})

describe('a paragraph taken out', () => {
  const circle: Tie = { text: 'a', at: 'over', char: 10, word: 'fox', dx: -100, dy: -80 }
  const doc = sheet(...text, ink('i', 4000, 1900, circle), ink('j', 3000, 5200, { text: 'b', at: 'below', dx: 1000, dy: 200 }))
  const opened = (): EditorStore => {
    const store = new EditorStore(doc)
    store.fasten = alsoFastened
    return store
  }
  const free = (store: EditorStore): string[] => store.doc.page.p!.free

  it('by a person takes what is fastened to it along, in one step to undo', () => {
    const store = opened()
    store.apply([{ op: 'remove', id: 'a' }], { origin: 'f' })
    expect(free(store)).toEqual(['f', 'j'])
    expect(store.undo()).toBe(true)
    expect(store.doc.block.get('i')).toMatchObject({ tie: circle })
  })

  it('by an AI, an agent or a command leaves it, on the nearest words left', () => {
    for (const origin of ['ai', 'agent', 'terminal']) {
      const store = opened()
      store.apply([{ op: 'remove', id: 'b' }], { origin })
      expect(free(store)).toEqual(['f', 'i', 'j'])
      expect(store.doc.block.get('j')).toMatchObject({ tie: { text: 'a', at: 'below' } })
    }
  })

  it('cut, comes back with its words where they are pasted, once for each time', () => {
    const store = opened()
    withClipboard('cut')
    store.apply([{ op: 'remove', id: 'a' }], { origin: 'f' })
    expect(free(store)).toEqual(['f', 'j'])
    // Pasted into the end of the other paragraph: three letters further on than they stood in their own.
    withClipboard('paste')
    store.apply([{ op: 'update', id: 'b', set: { md: 'So The quick fox runs.' } }], { origin: 'f' })
    const [, , back] = free(store)
    expect(store.doc.block.get(back!)).toMatchObject({ type: 'ink', tie: { ...circle, text: 'b', char: 13 } })
    expect(back).not.toBe('i')
    // In another note beside it, of its own page.
    const other = new EditorStore(sheet(...text))
    other.fasten = alsoFastened
    withClipboard('paste')
    other.apply([{ op: 'add', block: para('n', 'The quick fox runs.'), at: 2 }], { origin: 'f' })
    expect(free(other)).toHaveLength(2)
  })

  it('cut, and something else copied since: words typed again bring nothing back', async () => {
    const store = opened()
    withClipboard('cut')
    store.apply([{ op: 'remove', id: 'a' }], { origin: 'f' })
    withClipboard('copy')
    withClipboard('paste')
    store.apply([{ op: 'add', block: para('n', 'The quick fox runs.'), at: 0 }], { origin: 'f' })
    expect(free(store)).toEqual(['f', 'j'])
    // Nor do they without a paste.
    const typed = opened()
    withClipboard('cut')
    typed.apply([{ op: 'remove', id: 'a' }], { origin: 'f' })
    await Promise.resolve()
    typed.apply([{ op: 'add', block: para('n', 'The quick fox runs.'), at: 0 }], { origin: 'f' })
    expect(free(typed)).toEqual(['f', 'j'])
  })
})

describe('the store', () => {
  it('fastens an older note’s things as it is opened without changing the note, and keeps that with the next change', () => {
    const doc = sheet(...text, ink('i', 4000, 1900))
    const tie: Tie = { text: 'a', at: 'over', char: 10, word: 'fox', dx: -100, dy: -80 }
    const store = new EditorStore(doc)
    const seen: Change[] = []
    store.subscribe((change) => seen.push(change))
    store.hold([{ op: 'update', id: 'i', set: { tie } }])
    expect(seen).toMatchObject([{ recorded: false, placed: true, changed: new Set(['i']) }])
    expect(store.doc).toMatchObject({ rev: doc.rev })
    expect(store.undo()).toBe(false)
    store.apply([{ op: 'update', id: 'a', set: { md: 'A quick fox runs.' } }])
    expect(store.doc.block.get('i')).toMatchObject({ tie: { ...tie, char: 8 } })
    expect(store.undo()).toBe(true)
    expect(store.doc.block.get('i')).toMatchObject({ tie })
    store.hold([])
    expect(seen).toHaveLength(3)
  })

  it('keeps a change when what it would do besides fails', () => {
    const store = new EditorStore(createDoc())
    store.fasten = () => [{ op: 'remove', id: 'nothing' }]
    const warned: unknown[] = []
    const warn = console.warn
    console.warn = (...words) => void warned.push(words)
    try {
      store.apply([{ op: 'page', add: { id: 'p2', w: 21000, h: 29700, bg: 'blank', free: [] } }])
    } finally {
      console.warn = warn
    }
    expect(store.doc.pages).toContain('p2')
    expect(warned).toHaveLength(1)
  })
})

describe('on pages', () => {
  const circle: Tie = { text: 'a', at: 'over', char: 10, word: 'fox', dx: -100, dy: -80 }
  const store = (doc: Doc): EditorStore => Object.assign(new EditorStore(doc), { fasten: alsoFastened })

  it('a text that grows pushes what lies under it, and never what lies over words', () => {
    const doc = paged(...text, ink('i', 3000, 5500), ink('j', 3000, 5600, { text: 'b', at: 'over', char: 0, word: 'It', dx: 0, dy: 0 }))
    expect(pushed(doc)).toEqual({ i: 2000 })
  })

  it('a paragraph a person takes out takes its circle; one an AI takes out leaves it on the paper', () => {
    const doc = paged(...text, ink('i', 4000, 1900, circle), ink('j', 3000, 8000))
    const mine = store(doc)
    mine.apply([{ op: 'remove', id: 'a' }], { origin: 'f' })
    expect(mine.doc.page.p!.free).toEqual(['f', 'j'])
    const its = store(doc)
    its.apply([{ op: 'remove', id: 'a' }], { origin: 'ai' })
    expect(its.doc.block.get('i')).toMatchObject({ x: 4000, y: 1900 })
    expect(its.doc.block.get('i')).not.toHaveProperty('tie')
  })

  it('cut on an endless sheet and pasted on pages, a paragraph brings what lay over its words, and not what hung beside or below it', () => {
    const from = store(sheet(...text, ink('i', 4000, 1900, circle), ink('j', 13000, 2000, { text: 'a', at: 'beside', char: 0, word: 'The', dx: 11000, dy: 0 })))
    withClipboard('cut')
    from.apply([{ op: 'remove', id: 'a' }], { origin: 'f' })
    expect(from.doc.page.p!.free).toEqual(['f'])
    const to = store(paged(frame('g', 2000, 2000, 10000, 3000, ['z']), para('z', 'Here.', 'g')))
    withClipboard('paste')
    to.apply([{ op: 'add', block: para('n', 'The quick fox runs.', 'g'), at: 1 }], { origin: 'g' })
    const [, back, ...more] = to.doc.page.p!.free
    expect(to.doc.block.get(back!)).toMatchObject({ type: 'ink', page: 'p', tie: { ...circle, text: 'n' } })
    expect(more).toEqual([])
  })
})
