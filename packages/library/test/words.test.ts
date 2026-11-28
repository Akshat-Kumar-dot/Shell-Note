// A note's words for the library's search, and its first words for the list (library/words.ts).
import { apply, createDoc, linearise, parseInline, plainText, type Block, type Doc } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { BOARD, MIXED } from '../../core/test/fixtures/index.js'
import { holdsWords, MOST_WORDS, noteSnip, noteWords, SNIP_LENGTH } from '../src/words.js'

/** A note of one page with a frame of text for each text given, top to bottom in that order. */
function noteOf(texts: readonly string[], title = 'Waves'): Doc {
  let doc = createDoc({ title })
  const page = doc.pages[0]!
  // Added bottom first, so the reading order is the frames' places, not the order they came in.
  for (let i = texts.length - 1; i >= 0; i--) {
    doc = apply(doc, [
      { op: 'add', block: { id: `wf${i}`, r: 0, type: 'frame', page, x: 2000, y: 4000 + i * 2000, w: 17000, h: 1500, kids: [] } },
      { op: 'add', block: { id: `wt${i}`, r: 0, type: 'text', parent: `wf${i}`, role: 'p', indent: 0, md: texts[i]! }, at: 0 },
    ]).doc
  }
  return doc
}

describe("a note's words", () => {
  it('hold its title and what its blocks say, in lower case, without the marks of Markdown', () => {
    const words = noteWords(noteOf(['**Energy** moves', 'as a *wave*']))
    expect(words).toContain('waves')
    expect(words).toContain('energy moves')
    expect(words).toContain('as a wave')
    expect(words).not.toMatch(/[*A-Z]/u)
  })

  it('are found by every word of a search, in any order, and never by an empty one', () => {
    const words = noteWords(noteOf(['Light bends at the boundary']))
    expect(holdsWords(words, 'boundary light')).toBe(true)
    expect(holdsWords(words, 'LIGHT')).toBe(true)
    expect(holdsWords(words, 'light sound')).toBe(false)
    expect(holdsWords(words, '   ')).toBe(false)
  })

  it("hold a board's steps and the words on their links", () => {
    const words = noteWords(BOARD)
    expect(words).toContain('write the draft')
    expect(words).toContain('passed? yes no')
    expect(holdsWords(words, 'publish deadline')).toBe(true)
  })

  it('are kept to a most', () => {
    expect(noteWords(noteOf(['word '.repeat(25_000), 'more '.repeat(25_000)])).length).toBe(MOST_WORDS)
  })
})

describe("a note's first words", () => {
  it('follow the reading order, on one line, without the title', () => {
    expect(noteSnip(noteOf(['First line', 'second  line\nand more'], 'Title'))).toBe('First line second line and more')
  })

  it('are cut to a line of the list, and empty for a note with no words', () => {
    expect(noteSnip(noteOf(['long '.repeat(100)])).length).toBe(SNIP_LENGTH)
    expect(noteSnip(createDoc({ title: 'Empty' }))).toBe('')
  })

  it("come from a real note's blocks", () => {
    expect(noteSnip(MIXED).length).toBeGreaterThan(0)
  })

  it('of a board follow its flowchart along its links, then what lies beside it', () => {
    expect(noteSnip(BOARD)).toBe('Start Write the draft Passed? Publish Remember the deadline')
  })
})

describe("a note's words and first words, made as the blocks are read once", () => {
  /** The words and first words as they were made before: every block's words read again, the whole note put in order. */
  const words = (md: string): string => plainText(parseInline(md))
  const wordsBefore = (doc: Doc): string => {
    const parts: string[] = [doc.title]
    for (const block of Object.values(doc.block)) {
      if (block.type === 'text') parts.push(words(block.md))
      else if (block.type === 'table') {
        for (const row of block.rows) parts.push(row.map(words).join(' '))
        if (block.caption) parts.push(words(block.caption))
      } else if (block.type === 'image') {
        if (block.alt) parts.push(block.alt)
        if (block.caption) parts.push(words(block.caption))
      } else if (block.type === 'ink') {
        if (block.text) parts.push(block.text)
      } else if (block.type === 'math') parts.push(block.tex)
      else if (block.type === 'diagram') parts.push(block.src)
      else if (block.type === 'node') parts.push([words(block.md), ...(block.to ?? []).flatMap((link) => (link.label === undefined ? [] : [link.label]))].join(' '))
    }
    return parts.join('\n').toLowerCase().replace(/[ \t]+/gu, ' ').slice(0, MOST_WORDS)
  }
  const snipBefore = (doc: Doc): string => {
    let snip = ''
    for (const { block } of linearise(doc)) {
      const said = block.type === 'text' || block.type === 'node' ? words(block.md) : block.type === 'ink' ? (block.text ?? '') : block.type === 'table' ? block.rows.flat().map(words).join(' ') : ''
      if (said.trim() === '') continue
      snip = `${snip} ${said}`.replace(/\s+/gu, ' ').trim()
      if (snip.length >= SNIP_LENGTH) break
    }
    return snip.slice(0, SNIP_LENGTH)
  }
  /** A seeded random number from 0 up to 1. */
  const randomFrom = (seed: number): (() => number) => {
    let s = seed >>> 0
    return () => {
      s = (s + 0x6d2b79f5) >>> 0
      let t = Math.imul(s ^ (s >>> 15), 1 | s)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  // Words where lower case looks round a letter (the Greek final sigma), changes a letter's length (İ), or meets tabs.
  const SAID = ['ΟΔΟΣ', 'ΟΔΟΣ ΣΑΣ', 'Σ', 'İstanbul', 'a\t\tb', '  two  spaces  ', 'Plain words', '**Bold** _soft_', '', 'Step one']

  for (const [name, start] of [['a note of pages', MIXED], ['a board', BOARD]] as const) {
    it(`of ${name}, on random changes, are those made by reading every block again`, () => {
      const random = randomFrom(name.length * 104729)
      const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
      let doc = start
      let made = 0
      for (let n = 0; n < 300; n++) {
        const blocks = Object.values(doc.block)
        const said = blocks.filter((block) => 'md' in block && typeof block.md === 'string') as { id: string; md: string }[]
        const frames = blocks.filter((block) => block.type === 'frame')
        const kind = random()
        const ops =
          kind < 0.5 && said.length > 0
            ? (() => {
                const block = pick(said)
                const at = Math.floor(random() * (block.md.length + 1))
                return [{ op: 'splice' as const, id: block.id, field: 'md' as const, at, del: Math.floor(random() * Math.min(3, block.md.length - at + 1)), ins: pick(SAID) }]
              })()
            : kind < 0.65 && blocks.length > 0
              ? [{ op: 'remove' as const, id: pick(blocks).id }]
              : doc.kind === 'board'
                ? [{ op: 'add' as const, block: { id: `s${n}`, r: 0, type: 'node', page: doc.pages[0]!, x: Math.floor(random() * 6) * 6000, y: Math.floor(random() * 6) * 3000, w: 4000, h: 1600, shape: 'box', md: pick(SAID) } as Block }]
                : frames.length > 0
                  ? [{ op: 'add' as const, block: { id: `s${n}`, r: 0, type: 'text', parent: pick(frames).id, role: 'p', indent: 0, md: pick(SAID) } as Block }]
                  : []
        try {
          doc = apply(doc, ops).doc
        } catch {
          continue
        }
        made++
        expect(noteWords(doc)).toBe(wordsBefore(doc))
        expect(noteSnip(doc)).toBe(snipBefore(doc))
      }
      expect(made).toBeGreaterThan(150)
    })
  }

  it('of a note past the most kept, cut where they were cut', () => {
    const doc = noteOf(['ΟΔΟΣ '.repeat(30_000), 'more\t\twords '.repeat(20_000), 'past the most'])
    expect(noteWords(doc)).toBe(wordsBefore(doc))
  })
})
