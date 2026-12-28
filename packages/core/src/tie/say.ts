// What a thing is fastened to, in words, for whoever reads the note without seeing it: an assistant, the AI, a screen
// reader. And the reading order's need of it: which things come with which paragraph.
import { tieOf, type Block, type Doc, type FreeBlock, type Id, type SizedPage } from '../schema/doc.js'

/** The word it hangs on, short, in quotes of its own: the note's words never close them. */
const quoted = (word: string): string => {
  const plain = word.replace(/["“”`]+/gu, "'")
  return `"${plain.length > 32 ? `${plain.slice(0, 31)}…` : plain}"`
}

/**
 * What a block is fastened to, said after what it is: `over "Thursday"`, `beside the line of "Meet"`, `below it`; of
 * the block it is listed under, or, with `named`, by that block's id: `over "Thursday" in t5`, `below t5`. Undefined
 * for a block fastened to nothing.
 */
export function tieSaid(block: Block, named = false): string | undefined {
  const tie = tieOf(block)
  if (!tie) return undefined
  if (tie.at === 'below') return `below ${named ? tie.text : 'it'}`
  if (tie.word === undefined) return `${tie.at} ${named ? tie.text : 'it'}`
  return `${tie.at === 'over' ? 'over' : 'beside the line of'} ${quoted(tie.word)}${named ? ` in ${tie.text}` : ''}`
}

/** What lies on a page, in order: what is fastened to nothing there, and by each block of a text, what is fastened to it. */
export interface Placed {
  loose: FreeBlock[]
  by: ReadonlyMap<Id, FreeBlock[]>
}

/** Top to bottom, then left to right. Blocks at the same spot keep their stacking order (sort is stable). */
const down = (a: FreeBlock, b: FreeBlock): number => a.y - b.y || a.x - b.x

/** `here`: whether a block of a text is read on this page. What is fastened to one read on another page is loose on its own. */
export function placedOn(doc: Doc, page: SizedPage, here: (text: Id) => boolean): Placed {
  const loose: FreeBlock[] = []
  const by = new Map<Id, FreeBlock[]>()
  for (const id of page.free) {
    const block = doc.block.get(id) as FreeBlock | undefined
    if (!block) continue
    const text = tieOf(block)?.text
    if (text === undefined || !here(text)) loose.push(block)
    else if (by.has(text)) by.get(text)!.push(block)
    else by.set(text, [block])
  }
  for (const things of by.values()) things.sort(down)
  return { loose: loose.sort(down), by }
}
