// Reading order. It is derived, never stored: free blocks
// and frames sort top to bottom, then left to right, and a frame's children
// follow its `kids`. What is fastened to a paragraph (an endless sheet's `tie`) is read right after it. A board's
// flowcharts are read along their links (board/order.ts). A text that runs on through pages is read page by page, with
// what lies on each: its blocks that begin on a page where the text lies there. One function produces it, and it feeds
// the Markdown, text and Word exports, the AI outline, and later the phone reading view.
import { boardOrder, boardReading } from './board/order.js'
import { pagesOfKids, partsOf, runningTexts } from './pages/run.js'
import { isEndless, type Block, type Doc, type Frame, type FreeBlock, type Id, type Page } from './schema/doc.js'
import { placedOn } from './tie/say.js'

export interface Item {
  /** The page the block is on. */
  page: Id
  block: Block
  /** 0 for frames and free blocks, 1 for a frame's children. */
  depth: 0 | 1
  /** How many blocks it is listed under: 0 on the page itself, 1 in a frame, 2 fastened to a block of that frame, and so on. */
  level: number
}

/** By each text that runs on through pages, the page each of its blocks begins on. */
type Begins = ReadonlyMap<Id, ReadonlyMap<Id, Id>>

/** The blocks of one page in reading order, its frames and free blocks already in theirs. */
function* reading(doc: Doc, page: Page, placed: Iterable<FreeBlock>, by: ReadonlyMap<Id, FreeBlock[]> = new Map(), level = 0, running?: Begins): Generator<Item> {
  for (const block of placed) {
    // A text that began on a page before is read on from there: it is listed once, on its own page.
    if (block.type !== 'frame' || block.page === page.id) yield { page: page.id, block, depth: 0, level }
    if (block.type !== 'frame') continue
    const begins = running?.get(block.id)
    for (const id of block.kids) {
      if (begins && begins.get(id) !== page.id) continue
      const kid = doc.block.get(id)
      if (!kid) continue
      yield { page: page.id, block: kid, depth: 1, level: level + 1 }
      const things = by.get(id)
      if (things) yield* reading(doc, page, things, by, level + 2)
    }
  }
}

function* onPage(doc: Doc, page: Page, board: (doc: Doc, page: Extract<Page, { endless: true }>) => Iterable<FreeBlock>, running?: Begins): Generator<Item> {
  if (isEndless(page)) {
    yield* reading(doc, page, board(doc, page))
    return
  }
  const { loose, by } = placedOn(doc, page, (id) => {
    const text = doc.block.get(id)
    const frame = text && 'parent' in text ? doc.block.get(text.parent) : undefined
    return frame?.type === 'frame' && (running?.get(frame.id)?.get(id) ?? frame.page) === page.id
  })
  // A text running on to this page takes its place among what lies here by where it goes on: the top of the writing area.
  const on = [...(running?.keys() ?? [])].flatMap((id) => {
    const frame = doc.block.get(id) as Frame
    const part = frame.page === page.id ? undefined : partsOf(doc, frame).find((one) => one.page === page.id)
    return part ? [{ block: frame as FreeBlock, x: frame.x, y: part.y }] : []
  })
  if (on.length === 0) {
    yield* reading(doc, page, loose, by, 0, running)
    return
  }
  const placed = [...loose.map((block) => ({ block, x: block.x, y: block.y })), ...on].sort((a, b) => a.y - b.y || a.x - b.x)
  yield* reading(doc, page, placed.map(({ block }) => block), by, 0, running)
}

/**
 * Every block in reading order, page by page; or only those of one page. `drawn` gives the page a block of a text that
 * runs on is drawn on, where that is known; it is estimated from the words where not.
 */
export function linearise(doc: Doc, options: { page?: Id; drawn?: (id: Id) => Id | undefined } = {}): Item[] {
  const running: Begins = new Map(runningTexts(doc).map((frame) => [frame.id, pagesOfKids(doc, frame, undefined, options.drawn)]))
  return (options.page === undefined ? doc.pages : [options.page]).flatMap((id) => {
    const page = doc.page[id]
    return page ? [...onPage(doc, page, boardOrder, running)] : []
  })
}

/**
 * Every block in reading order as `linearise` gives them, worked out only as far as they are read: a page at a time, and
 * on a board one flowchart at a time (`boardReading`). For what reads only the first few, such as a note's first words
 * in the library's list, or every word whatever its page: a text that runs on is read whole on its own page.
 */
export function* readingOrder(doc: Doc): Generator<Item> {
  for (const id of doc.pages) {
    const page = doc.page[id]
    if (page) yield* onPage(doc, page, boardReading)
  }
}
