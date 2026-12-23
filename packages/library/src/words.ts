// The words of a note, for the library's search of the words inside notes: its title and what its blocks say, in
// lower case, at most 200,000 characters. Kept on the device beside the library, and made again as a note is saved.
// And its first words, as the library's list shows them under its name.
import { linksOf, parseInline, plainText, readingOrder, type Block, type Doc } from '@shellnote/core'

/** The most of a note's words kept for the search. */
export const MOST_WORDS = 200_000

/** The most of a note's first words a line of the library's list holds. */
export const SNIP_LENGTH = 140

const words = (md: string): string => plainText(parseInline(md))

/** A note's first words: what its blocks say in reading order, on one line, without its title. */
export function noteSnip(doc: Doc): string {
  let snip = ''
  // Read only as far as the first words go: a big board's every flowchart is not put in order for 140 letters.
  for (const { block } of readingOrder(doc)) {
    const said = block.type === 'text' || block.type === 'node' ? words(block.md) : block.type === 'ink' ? (block.text ?? '') : block.type === 'table' ? block.rows.flat().map(words).join(' ') : block.type === 'embed' ? block.name : ''
    if (said.trim() === '') continue
    snip = `${snip} ${said}`.replace(/\s+/gu, ' ').trim()
    if (snip.length >= SNIP_LENGTH) break
  }
  return snip.slice(0, SNIP_LENGTH)
}

/**
 * Words as the search keeps them: in lower case, each run of spaces and tabs one space. Done to each piece on its own,
 * it gives what it gives done to them all joined by line ends, since no run of spaces crosses a line end and a line end
 * stops what lower case looks at round a letter (the Greek final sigma).
 */
const kept = (text: string): string => text.toLowerCase().replace(/[ \t]+/gu, ' ')

/** The pieces a block gives the search: none, or one or more; and the words on its links (yes, no). */
function piecesOf(block: Block): string[] {
  const said = linksOf(block).flatMap((link) => (link.label === undefined ? [] : [link.label]))
  if (said.length === 0) return wordsIn(block)
  // A step's are on its own line, a card's on theirs: a card's words are its paragraphs'.
  return block.type === 'node' ? [[words(block.md), ...said].join(' ')] : [...wordsIn(block), said.join(' ')]
}

function wordsIn(block: Block): string[] {
  if (block.type === 'text') return [words(block.md)]
  if (block.type === 'table') return [...block.rows.map((row) => row.map(words).join(' ')), ...(block.caption ? [words(block.caption)] : [])]
  if (block.type === 'image') return [...(block.alt ? [block.alt] : []), ...(block.caption ? [words(block.caption)] : [])]
  if (block.type === 'ink') return block.text ? [block.text] : []
  if (block.type === 'math') return [block.tex]
  if (block.type === 'diagram') return [block.src]
  if (block.type === 'node') return [words(block.md)]
  // A board's area ("Week 1"), a canvas's group, and a card that shows a note or a file: the name.
  if (block.type === 'area' || block.type === 'embed') return [block.name]
  return []
}

/** Each block's pieces as the search keeps them, joined by line ends; null for a block that gives none. Made once for each version of a block (a block never changes in place), so saving a big note again reads only the blocks that changed. */
const given = new WeakMap<Block, string | null>()
function givenBy(block: Block): string | null {
  let out = given.get(block)
  if (out === undefined) {
    const pieces = piecesOf(block)
    out = pieces.length === 0 ? null : pieces.map(kept).join('\n')
    given.set(block, out)
  }
  return out
}

/** A note's words, in lower case. */
export function noteWords(doc: Doc): string {
  const pieces = [kept(doc.title)]
  let length = pieces[0]!.length
  // The blocks in the note's own order, and no further than the most that is kept.
  for (const id of doc.block.ids()) {
    if (length >= MOST_WORDS) break
    if (!doc.block.has(id)) continue
    const piece = givenBy(doc.block.get(id)!)
    if (piece === null) continue
    pieces.push(piece)
    length += 1 + piece.length
  }
  return pieces.join('\n').slice(0, MOST_WORDS)
}

/** Whether a note's words hold every word of a search, in any order. */
export function holdsWords(noteWordsText: string, search: string): boolean {
  const wanted = search.toLowerCase().split(/\s+/u).filter((word) => word !== '')
  return wanted.length > 0 && wanted.every((word) => noteWordsText.includes(word))
}
