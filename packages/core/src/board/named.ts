// A step of a board named in words: by its shape ("the diamond", "the decision"), or by its words, with or without a
// kind ("the step Review", "the Review step", "Review"). The board's commands use it (note/board.ts), and so do the
// requests code reads on a board with no model (ai/board.ts), so that a step is named the same way in both. A canvas's
// cards are named by their first words or their names, with or without a kind ("the group Now", "the note Hotel").
import { parseInline, plainText } from '../markdown/inline.js'
import type { Doc, LinkedBlock, NodeBlock } from '../schema/doc.js'
import { cardCalled } from './cards.js'
import { SHAPE_WORDS } from './shape.js'

/** Words that mean any step. */
export const STEP_WORDS: ReadonlySet<string> = new Set(['step', 'box', 'node', 'card', 'shape'])
/** Words that mean a step of one shape: "the diamond", "the decision". */
export const SHAPE_NAMES: readonly string[] = Object.keys(SHAPE_WORDS).filter((word) => !STEP_WORDS.has(word))
const KIND = `(${[...STEP_WORDS, ...SHAPE_NAMES].sort((a, b) => b.length - a.length).join('|')})`
const KIND_THEN_WORDS = new RegExp(`^${KIND}\\s+(?:(called|named|that says|saying|about|with)\\s+)?(.+)$`, 'u')
const WORDS_THEN_KIND = new RegExp(`^(.+?)\\s+${KIND}$`, 'u')
const KIND_ALONE = new RegExp(`^${KIND}$`, 'u')

/** Words as a reference reads them: in one form, in small letters, without quotes, one space between words. */
export const plain = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[“”"'‘’]/gu, '').replace(/\s+/gu, ' ').trim()
/** A step's words, without their formatting. */
export const stepWords = (node: NodeBlock): string => plainText(parseInline(node.md))

/** Each step's words as a reference reads them, worked out once for each version of a step (a step never changes in place). */
const readWords = new WeakMap<NodeBlock, string>()
function wordsRead(node: NodeBlock): string {
  let words = readWords.get(node)
  if (words === undefined) readWords.set(node, (words = plain(stepWords(node))))
  return words
}

/** The steps a reference's words name: all its words, or how they start (three letters or more), or within them (about). */
function byWords(steps: readonly NodeBlock[], wanted: string, about = false): NodeBlock[] {
  const exact = steps.filter((node) => wordsRead(node) === wanted)
  if (exact.length > 0 && !about) return exact
  return steps.filter((node) => (about ? wordsRead(node).includes(wanted) : wanted.length >= 3 && wordsRead(node).startsWith(wanted)))
}

/** The steps of a shape a word names, or every step for a word that means any step. */
const ofKind = (steps: readonly NodeBlock[], kind: string): NodeBlock[] => (STEP_WORDS.has(kind) ? [...steps] : steps.filter((node) => node.shape === SHAPE_WORDS[kind]))

/**
 * The steps among `steps` that words name: by a kind alone ("the diamond": the step whose words those are, else every
 * step of that shape), by a kind and words ("the step Review", "the Review step"), or by words alone ("Review", or how
 * its words start). The first reading that finds any decides, so the answer is none, one, or several that fit alike.
 */
export function stepsNamed(steps: readonly NodeBlock[], written: string): NodeBlock[] {
  const text = plain(written).replace(/^(?:the|this|that|my)\s+/u, '')
  const alone = KIND_ALONE.exec(text)
  const kindFirst = KIND_THEN_WORDS.exec(text)
  const kindLast = WORDS_THEN_KIND.exec(text)
  const readings: (() => NodeBlock[])[] = [
    ...(alone ? [() => byWords(steps, text), () => ofKind(steps, alone[1]!)] : []),
    ...(kindFirst ? [() => byWords(ofKind(steps, kindFirst[1]!), kindFirst[3]!, kindFirst[2] === 'about' || kindFirst[2] === 'with')] : []),
    ...(kindLast ? [() => byWords(ofKind(steps, kindLast[2]!), kindLast[1]!)] : []),
    () => byWords(steps, text),
  ]
  for (const reading of readings) {
    const found = reading()
    if (found.length > 0) return found
  }
  return []
}

const CARD_KINDS: Readonly<Record<string, (block: LinkedBlock) => boolean>> = {
  card: () => true,
  group: (block) => block.type === 'area',
  note: (block) => block.type === 'embed' && block.note !== undefined,
  file: (block) => block.type === 'embed' && block.asset !== undefined,
  picture: (block) => block.type === 'image',
  formula: (block) => block.type === 'math',
  diagram: (block) => block.type === 'diagram',
}
const CARD_KIND_FIRST = /^(card|group|note|file|picture|formula|diagram)\s+(?:called\s+|named\s+)?(.+)$/u
const CARD_KIND_LAST = /^(.+)\s+(card|group|note|file)$/u

/**
 * On a canvas, the cards and groups among `cards` that words name: by a whole name, else by how it starts (three letters
 * or more); then the same among those of a kind the words give. None, one, or several that fit alike.
 */
export function cardsNamed(doc: Doc, cards: readonly LinkedBlock[], written: string): LinkedBlock[] {
  const text = plain(written).replace(/^(?:the|this|that|my)\s+/u, '')
  const find = (words: string, fits: (block: LinkedBlock) => boolean = () => true): LinkedBlock[] => {
    const among = cards.filter(fits).map((block) => ({ block, name: plain(cardCalled(doc, block)) }))
    const whole = among.filter(({ name }) => name === words)
    return (whole.length > 0 ? whole : words.length >= 3 ? among.filter(({ name }) => name.startsWith(words)) : []).map(({ block }) => block)
  }
  const found = find(text)
  if (found.length > 0) return found
  const first = CARD_KIND_FIRST.exec(text)
  if (first) return find(first[2]!, CARD_KINDS[first[1]!])
  const last = CARD_KIND_LAST.exec(text)
  return last ? find(last[1]!, CARD_KINDS[last[2]!]) : []
}
