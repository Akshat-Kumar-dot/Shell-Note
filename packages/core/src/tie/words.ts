// The words of a text as they are shown, without Markdown's marks: what a thing on the page is fastened to (carry.ts),
// so that making a word bold moves nothing.
import { parseInline, plainText } from '../markdown/inline.js'
import type { Block } from '../schema/doc.js'

// A block never changes (apply makes a new one), so its words are read once.
const read = new WeakMap<Block, string>()

/** A paragraph's words as they are shown. A picture, a formula, a diagram and a table have none here. */
export function shownWords(block: Block | undefined): string {
  if (block?.type !== 'text') return ''
  let words = read.get(block)
  if (words === undefined) read.set(block, (words = plainText(parseInline(block.md))))
  return words
}

/** Scripts written with no space between words: there each letter is a word of its own. */
const UNSPACED = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}'
const WORD = `[${UNSPACED}]|[^\\s${UNSPACED}]+`

/** The most letters of a word a fastening keeps: enough to find it again. */
const MOST = 40

/** A word of a text, and the letter it begins with. */
export interface Word {
  at: number
  word: string
}

/** Each word of a text, in order. */
export function wordsIn(words: string): Word[] {
  return [...words.matchAll(new RegExp(WORD, 'gu'))].map((found) => ({ at: found.index, word: found[0] }))
}

/** The word that begins at letter `at`, as much of it as a fastening keeps; undefined at a space or the end. */
export function wordAt(words: string, at: number): string | undefined {
  const pattern = new RegExp(WORD, 'uy')
  pattern.lastIndex = at
  const found = pattern.exec(words)?.[0]
  return found === undefined ? undefined : kept(found)
}

/** A word as a fastening keeps it: its first letters, no character cut in two. */
export function kept(word: string): string {
  if (word.length <= MOST) return word
  let out = ''
  for (const letter of word) {
    if (out.length + letter.length > MOST) break
    out += letter
  }
  return out
}
