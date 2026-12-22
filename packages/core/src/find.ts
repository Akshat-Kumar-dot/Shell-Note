// Find and replace in a note: where some words stand in what the note shows (its paragraphs, its tables' cells, its
// captions, a board's steps and the words on their links), and the change that puts others in their place, each keeping
// the look of the words it takes the place of. Worked out from the note itself, so that a page not drawn is searched as
// well as one that is. The code of a formula or a diagram is not looked in.
import { readingOrder } from './linearise.js'
import { parseInline, serializeInline, type Inline } from './markdown/inline.js'
import { replaceRange } from './markdown/range.js'
import { MAX_LABEL, type Block, type Doc, type Id } from './schema/doc.js'
import type { Op } from './schema/ops.js'
import { spliceFor } from './splice.js'

export interface FindOptions {
  /** Capital and small letters as written; else "Wave" and "wave" are one. */
  matchCase?: boolean
  /** Whole words only: "form" is not found in "formula". */
  whole?: boolean
}

/** Which of a block's words: its own, a caption, a cell of a table by its row and column, or a step's link by its place. */
export type FindPart = { in: 'md' } | { in: 'caption' } | { in: 'cell'; row: number; col: number } | { in: 'link'; at: number }

/** A place the words stand: characters [start, end) of that part's text, counted as `plainText` gives it. */
export interface FoundWords {
  block: Id
  part: FindPart
  start: number
  end: number
}

/** A letter as it is looked for: curly quotes as the straight ones a keyboard has, any space as a space. */
function plainLetter(letter: string): string {
  if (/[\u2018\u2019\u201a\u201b]/u.test(letter)) return "'"
  if (/[\u201c\u201d\u201e\u201f]/u.test(letter)) return '"'
  if (/[\u00a0\u202f\u2007]/u.test(letter)) return ' '
  return letter
}

/** Words as they are compared, letter for letter, so that a place in them is the same place in the words. */
function compared(text: string, matchCase: boolean): string {
  let out = ''
  for (const letter of text) {
    const plain = letter.length === 1 ? plainLetter(letter) : letter
    const small = matchCase ? plain : plain.toLowerCase()
    out += small.length === letter.length ? small : plain
  }
  return out
}

const LETTER = /[\p{L}\p{N}\p{M}_]/u
const letterBefore = (text: string, at: number): boolean => at > 0 && LETTER.test(String.fromCodePoint(text.codePointAt(at - 1 - (at > 1 && /[\udc00-\udfff]/u.test(text[at - 1]!) ? 1 : 0))!))
const letterAt = (text: string, at: number): boolean => at < text.length && LETTER.test(String.fromCodePoint(text.codePointAt(at)!))

/** Where some words stand in a text, one after another, never one over the next: [start, end) of each. */
export function findWords(text: string, words: string, options: FindOptions = {}): [number, number][] {
  if (words === '') return []
  const matchCase = options.matchCase === true
  const [within, wanted] = [compared(text, matchCase), compared(words, matchCase)]
  const out: [number, number][] = []
  for (let at = within.indexOf(wanted); at !== -1; ) {
    const end = at + wanted.length
    const cut = options.whole === true && ((letterAt(within, at) && letterBefore(within, at)) || (letterBefore(within, end) && letterAt(within, end)))
    if (!cut) out.push([at, end])
    at = within.indexOf(wanted, cut ? at + 1 : end)
  }
  return out
}

/** What stands in a text for a formula, so that its code is never found, nor a match runs across it. */
const FORMULA = '\ufffc'

/** Inline Markdown as it is looked in: its words, in `plainText`'s places, a formula's letters blanked. */
function searched(md: string): string {
  const read = (nodes: readonly Inline[]): string => nodes.map((node) => (node.t === 'math' ? FORMULA.repeat(node.v.length + 2) : 'c' in node ? read(node.c) : node.v)).join('')
  return read(parseInline(md))
}

/** Every part of a block that shows words, with its inline Markdown. */
function partsOf(block: Block): { part: FindPart; md: string }[] {
  switch (block.type) {
    case 'text':
      return [{ part: { in: 'md' }, md: block.md }]
    case 'node':
      return [{ part: { in: 'md' }, md: block.md }, ...(block.to ?? []).flatMap(({ label }, at) => (label === undefined ? [] : [{ part: { in: 'link' as const, at }, md: label }]))]
    case 'table':
      return [
        ...block.rows.flatMap((cells, row) => cells.map((md, col) => ({ part: { in: 'cell' as const, row, col }, md }))),
        ...(block.caption === undefined ? [] : [{ part: { in: 'caption' as const }, md: block.caption }]),
      ]
    case 'image':
      return block.caption === undefined ? [] : [{ part: { in: 'caption' }, md: block.caption }]
    default:
      return []
  }
}

/** A block's words as they are looked in, kept while the block is as it is: every letter typed in the bar asks again. */
const kept = new WeakMap<Block, { part: FindPart; text: string }[]>()
function textsOf(block: Block): { part: FindPart; text: string }[] {
  let texts = kept.get(block)
  if (!texts) {
    // A link's words are plain, everything else inline Markdown.
    texts = partsOf(block).map(({ part, md }) => ({ part, text: part.in === 'link' ? md : searched(md) }))
    kept.set(block, texts)
  }
  return texts
}

/** Every place some words stand in a note, in reading order. */
export function findIn(doc: Doc, words: string, options: FindOptions = {}): FoundWords[] {
  if (words === '') return []
  const out: FoundWords[] = []
  for (const { block } of readingOrder(doc)) {
    for (const { part, text } of textsOf(block)) for (const [start, end] of findWords(text, words, options)) out.push({ block: block.id, part, start, end })
  }
  return out
}

/**
 * The operations that put `words` in place of each match, as plain words with the look of what they take the place of.
 * The matches are of the note as it is: from the last one back in each part, so that the places of the others hold.
 */
export function replaceOps(doc: Doc, matches: readonly FoundWords[], words: string): Op[] {
  const ops: Op[] = []
  const written = serializeInline([{ t: 'text', v: words }])
  const byBlock = new Map<Id, FoundWords[]>()
  for (const match of matches) byBlock.set(match.block, [...(byBlock.get(match.block) ?? []), match])
  for (const [id, found] of byBlock) {
    const block = doc.block.get(id)
    if (!block) continue
    const last = [...found].sort((a, b) => b.start - a.start)
    const put = (md: string, inPart: (part: FindPart) => boolean): string => last.filter(({ part }) => inPart(part)).reduce((now, { start, end }) => replaceRange(now, start, end, written), md)
    if (block.type === 'text' || block.type === 'node') {
      const md = put(block.md, (part) => part.in === 'md')
      if (md !== block.md) ops.push(spliceFor(id, 'md', block.md, md))
    }
    if (block.type === 'node' && found.some(({ part }) => part.in === 'link')) {
      const to = block.to!.map((link, at) => {
        const { label, ...plain } = link
        if (label === undefined) return link
        const now = last.filter(({ part }) => part.in === 'link' && part.at === at).reduce((text, { start, end }) => text.slice(0, start) + words + text.slice(end), label)
        // A link with no words left is a plain one; one never holds more than its most.
        return now.trim() === '' ? plain : { ...link, label: now === label ? label : now.trim().slice(0, MAX_LABEL) }
      })
      ops.push({ op: 'update', id, set: { to } })
    }
    if (block.type === 'table') {
      const rows = block.rows.map((cells, row) => cells.map((md, col) => put(md, (part) => part.in === 'cell' && part.row === row && part.col === col)))
      if (found.some(({ part }) => part.in === 'cell')) ops.push({ op: 'update', id, set: { rows } })
    }
    if ((block.type === 'table' || block.type === 'image') && block.caption !== undefined) {
      const caption = put(block.caption, (part) => part.in === 'caption')
      if (caption !== block.caption) ops.push(caption === '' ? { op: 'update', id, set: { caption: null } } : spliceFor(id, 'caption', block.caption, caption))
    }
  }
  return ops
}
