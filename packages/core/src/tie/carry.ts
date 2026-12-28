// What a change of a text's words does to the things fastened to them (a block's `tie`). A fastening stays on its
// letter: letters typed before it move it along, a paragraph split or joined takes it with its words, and when its own
// word goes it stays where the word was, between the letters left there. When its whole paragraph goes, and its words
// live on nowhere, it is fastened to the nearest words left in that text, lying where it lay. Nothing here knows how
// anything is drawn: only that last rule needs to know how far apart two paragraphs lie, and estimates it, so the
// same change gives the same fastening on every device.
import { fastenedTo } from '../draft.js'
import { longPageOf, type Block, type Doc, type FastenedBlock, type Frame, type Id, type Tie } from '../schema/doc.js'
import { anchorOf, estimatedWords } from './place.js'
import { shownWords, wordAt, wordsIn } from './words.js'

/** True when two things are fastened alike: to the same letter of the same words, as far from it. */
export function sameTie(a: Tie | undefined, b: Tie | undefined): boolean {
  return a === b || (a !== undefined && b !== undefined && a.text === b.text && a.at === b.at && a.char === b.char && a.word === b.word && a.dx === b.dx && a.dy === b.dy)
}

/** The blocks of a note as a change leaves them. */
export interface After {
  get(id: Id): Block | undefined
}

/** What stands for a block with no words of its own (a picture, a table) among a text's words: one letter no text has. */
const OBJECT = '\uFFFC'

/** Which stretch of `a` became which stretch of `b`: they begin alike up to `start`, and end alike from `endA` and `endB` on. */
function changeOf(a: string, b: string): { start: number; endA: number; endB: number } {
  const most = Math.min(a.length, b.length)
  let start = 0
  while (start < most && a[start] === b[start]) start++
  let same = 0
  while (same < most - start && a[a.length - 1 - same] === b[b.length - 1 - same]) same++
  return { start, endA: a.length - same, endB: b.length - same }
}

/** Where letter `at` of `a` is in `b`; undefined when it is among the letters replaced. */
function followed(a: string, b: string, at: number): number | undefined {
  const { start, endA, endB } = changeOf(a, b)
  return at < start ? at : at >= endA ? at - endA + endB : undefined
}

/** The blocks of a text that differ before and after a change: those between what is the same at its start and at its end. */
function changedRun(before: Doc, after: After, frame: Frame): { was: Block[]; now: Block[] } {
  const next = after.get(frame.id)
  const kids = next?.type === 'frame' ? next.kids : []
  const same = (a: Id | undefined, b: Id | undefined): boolean => {
    if (a === undefined || a !== b) return false
    const one = before.block.get(a)
    const two = after.get(a)
    return one === two || (one?.type === two?.type && shownWords(one) === shownWords(two))
  }
  let start = 0
  while (start < frame.kids.length && same(frame.kids[start], kids[start])) start++
  let endA = frame.kids.length
  let endB = kids.length
  while (endA > start && endB > start && same(frame.kids[endA - 1], kids[endB - 1])) {
    endA--
    endB--
  }
  const there = (block: Block | undefined): block is Block => block !== undefined
  return {
    was: frame.kids.slice(start, endA).map((id) => before.block.get(id)).filter(there),
    now: kids.slice(start, endB).map((id) => after.get(id)).filter(there),
  }
}

/** The words of some blocks as one text, a line break between two, and where each block's begin in it. */
function joined(blocks: readonly Block[]): { words: string; starts: number[] } {
  const starts: number[] = []
  let words = ''
  blocks.forEach((block, i) => {
    if (i > 0) words += '\n'
    starts.push(words.length)
    words += block.type === 'text' ? shownWords(block) : OBJECT
  })
  return { words, starts }
}

/** Which paragraph holds letter `letter` of paragraph `text` after a change that split or joined paragraphs, and which letter it is there. */
function elsewhere(run: { was: Block[]; now: Block[] }, text: Id, letter: number): { block: Block; at: number } | undefined {
  const index = run.was.findIndex((block) => block.id === text)
  if (index === -1) return undefined
  const a = joined(run.was)
  const b = joined(run.now)
  const at = followed(a.words, b.words, a.starts[index]! + letter)
  if (at === undefined) return undefined
  const to = b.starts.findLastIndex((start) => start <= at)
  const block = run.now[to]
  return block?.type === 'text' ? { block, at: at - b.starts[to]! } : undefined
}

/** Where `word` stands in `words` between two letters, the nearest one to letter `near`. */
function foundAgain(words: string, word: string | undefined, near: number, from = 0, to = words.length): number | undefined {
  if (word === undefined) return undefined
  let best: number | undefined
  for (const { at } of wordsIn(words)) {
    if (at < from || at >= to || wordAt(words, at) !== word) continue
    if (best === undefined || Math.abs(at - near) < Math.abs(best - near)) best = at
  }
  return best
}

/** The fastening put on letter `at` of paragraph `block`: the same object when nothing of it changes. */
function putOn(tie: Tie, block: Block, at: number): Tie {
  const word = wordAt(shownWords(block), at)
  if (tie.text === block.id && tie.char === at && tie.word === word) return tie
  return { text: block.id, at: tie.at, char: at, ...(word === undefined ? {} : { word }), dx: tie.dx, dy: tie.dy }
}

/**
 * Where a fastening goes when the note changes from `before` to `after`: itself, the same object, when nothing it hangs
 * on changed; undefined when its text has no words left to fasten it to.
 */
export function carried(tie: Tie, before: Doc, after: After): Tie | undefined {
  const text = before.block.get(tie.text)
  const now = after.get(tie.text)
  const stays = now !== undefined && 'parent' in now
  if (stays && (now === text || text === undefined)) return tie
  if (!text || !('parent' in text)) return undefined
  const frame = before.block.get(text.parent)
  if (frame?.type !== 'frame') return stays ? tie : undefined
  // A picture, a formula or a table has no words to follow: what is fastened to it stays while it does.
  if (stays && (text.type !== 'text' || now.type !== 'text')) return tie

  const was = shownWords(text)
  const words = shownWords(now)
  if (stays && words === was) return tie
  // The letter it hangs on: the paragraph's last when it lies below, or past the end; none in an empty paragraph.
  const char = tie.at === 'below' ? was.length : tie.char
  const letter = char === undefined || was.length === 0 ? undefined : Math.min(char, was.length - 1)
  if (stays) {
    // In an empty paragraph it hangs on no word: the first one typed there takes it.
    if (letter === undefined) return tie.at === 'below' ? tie : putOn(tie, now, 0)
    const here = followed(was, words, letter)
    if (here !== undefined) return tie.at === 'below' ? tie : putOn(tie, now, here + (char! - letter))
  }
  const run = changedRun(before, after, frame)
  if (letter !== undefined) {
    const there = elsewhere(run, tie.text, letter)
    if (there) return tie.at === 'below' ? { ...tie, text: there.block.id } : putOn(tie, there.block, there.at + (char! - letter))
  }
  if (stays) {
    if (tie.at === 'below') return tie
    // Its word is among the letters replaced: the same word where it stands now, or else where it was.
    const { start, endB } = changeOf(was, words)
    return putOn(tie, now, foundAgain(words, tie.word, char!, start, endB) ?? start)
  }

  // Its paragraph is gone. Written again as another one (its words changed throughout): that one, by the word.
  const fresh = run.now.filter((block) => block.type === 'text' && !before.block.has(block.id))
  const likeIt = fresh[Math.min(run.was.filter((block) => !after.get(block.id)).findIndex((block) => block.id === tie.text), fresh.length - 1)]
  if (likeIt && tie.at === 'below') return { ...tie, text: likeIt.id }
  for (const block of fresh) {
    const at = foundAgain(shownWords(block), tie.word, char ?? 0)
    if (at !== undefined) return putOn(tie, block, at)
  }
  // On pages, what lies over no words stays where it lies on the paper.
  return longPageOf(before) ? nearest(tie, before, after, frame) : undefined
}

/**
 * Whether a paragraph's words went with a change that took it out or left it empty: none of them stand in the text any
 * more, in a paragraph it was joined to or one made of them. A letter alone does not count, nor the one word left in a
 * paragraph that stays: those go as a person writes a line again, letter by letter or word by word; `cut` out, they do.
 * A picture or a table in a text went when it is nowhere in the note.
 */
function went(before: Doc, after: After, id: Id, cut: boolean): boolean {
  const text = before.block.get(id)
  const frame = text && 'parent' in text ? before.block.get(text.parent) : undefined
  if (!text || frame?.type !== 'frame') return false
  const now = after.get(id)
  if (text.type !== 'text') return now === undefined
  const was = shownWords(text)
  if (was.trim() === '' || (now && (now.type !== 'text' || shownWords(now) !== ''))) return false
  const run = changedRun(before, after, frame)
  if (!cut && (was.trim().length < 2 || (now && wordsIn(was).length < 2 && run.was.every((block) => after.get(block.id))))) return false
  // Moved, or made a formula, a table or a picture where it stood.
  if (run.now.some((block) => (block.type === 'text' ? block.id !== id && shownWords(block).includes(was) : !before.block.has(block.id)))) return false
  return elsewhere(run, id, 0) === undefined && elsewhere(run, id, was.length - 1) === undefined
}

/**
 * What is fastened to paragraphs a person took out, words and all: it goes with them, as in Word, but for a text box,
 * which holds words of its own. By the paragraph's id. `changed` are the ids of what the change touched; `cut` is true
 * for words cut out to be pasted.
 */
export function wentWith(before: Doc, after: Doc, changed: Iterable<Id>, cut = false): Map<Id, FastenedBlock[]> {
  const gone = new Map<Id, FastenedBlock[]>()
  for (const id of changed) {
    const block = before.block.get(id)
    if (!block || !('parent' in block)) continue
    const things = fastenedTo(before.block, id).map((thing) => before.block.get(thing) as FastenedBlock).filter((thing) => thing.type !== 'frame')
    if (things.length > 0 && went(before, after.block, id, cut)) gone.set(id, things)
  }
  return gone
}

/**
 * A fastening whose paragraph is gone, put on the nearest paragraph left in its text: below the one before it, or, with
 * none before, beside the first line of the one after, which comes up to where its own was. Either way what is fastened
 * lies where it lay, as near as the words tell.
 */
function nearest(tie: Tie, before: Doc, after: After, frame: Frame): Tie | undefined {
  const left = (id: Id): boolean => {
    const block = after.get(id)
    return block !== undefined && 'parent' in block && block.parent === frame.id
  }
  const index = frame.kids.indexOf(tie.text)
  const above = frame.kids.slice(0, index).findLast(left)
  const below = above === undefined ? frame.kids.slice(index + 1).find(left) : undefined
  const words = estimatedWords(before)
  const anchor = anchorOf(tie, words)
  const near = words.of(above ?? tie.text)
  if ((above ?? below) === undefined || !anchor || !near) return undefined
  const dx = anchor.x + tie.dx - near.left
  if (above !== undefined) return { text: above, at: 'below', dx, dy: anchor.y + tie.dy - near.bottom }
  const word = wordAt(shownWords(after.get(below!)), 0)
  return { text: below!, at: 'beside', char: 0, ...(word === undefined ? {} : { word }), dx, dy: anchor.y + tie.dy - near.top }
}
