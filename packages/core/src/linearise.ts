// Reading order. It is derived, never stored: free blocks
// and frames sort top to bottom, then left to right, and a frame's children
// follow its `kids`. What is fastened to a paragraph (an endless sheet's `tie`) is read right after it. A board's
// flowcharts are read along their links (board/order.ts). One function produces it, and it feeds the Markdown,
// text and Word exports, the AI outline, and later the phone reading view.
import { boardOrder, boardReading } from './board/order.js'
import { isEndless, type Block, type Doc, type FreeBlock, type Id, type Page } from './schema/doc.js'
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

/** The blocks of one page in reading order, its frames and free blocks already in theirs. */
function* reading(doc: Doc, page: Page, placed: Iterable<FreeBlock>, by: ReadonlyMap<Id, FreeBlock[]> = new Map(), level = 0): Generator<Item> {
  for (const block of placed) {
    yield { page: page.id, block, depth: 0, level }
    if (block.type !== 'frame') continue
    for (const id of block.kids) {
      const kid = doc.block.get(id)
      if (!kid) continue
      yield { page: page.id, block: kid, depth: 1, level: level + 1 }
      const things = by.get(id)
      if (things) yield* reading(doc, page, things, by, level + 2)
    }
  }
}

function* onPage(doc: Doc, page: Page, board: (doc: Doc, page: Extract<Page, { endless: true }>) => Iterable<FreeBlock>): Generator<Item> {
  if (isEndless(page)) {
    yield* reading(doc, page, board(doc, page))
    return
  }
  const { loose, by } = placedOn(doc, page)
  yield* reading(doc, page, loose, by)
}

/** Every block in reading order, page by page; or only those of one page. */
export function linearise(doc: Doc, options: { page?: Id } = {}): Item[] {
  return (options.page === undefined ? doc.pages : [options.page]).flatMap((id) => {
    const page = doc.page[id]
    return page ? [...onPage(doc, page, boardOrder)] : []
  })
}

/**
 * Every block in reading order, exactly as `linearise` gives them, worked out only as far as they are read: a page at a
 * time, and on a board one flowchart at a time (`boardReading`). For what reads only the first few, such as a note's
 * first words in the library's list.
 */
export function* readingOrder(doc: Doc): Generator<Item> {
  for (const id of doc.pages) {
    const page = doc.page[id]
    if (page) yield* onPage(doc, page, boardReading)
  }
}
