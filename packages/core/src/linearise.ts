// Reading order. It is derived, never stored: free blocks
// and frames sort top to bottom, then left to right, and a frame's children
// follow its `kids`. A board's flowcharts are read along their links (board/order.ts). One function produces it, and it feeds the Markdown,
// text and Word exports, the AI outline, and later the phone reading view.
import { boardOrder, boardReading } from './board/order.js'
import { isEndless, type Block, type Doc, type FreeBlock, type Id } from './schema/doc.js'

export interface Item {
  /** The page the block is on. */
  page: Id
  block: Block
  /** 0 for frames and free blocks, 1 for a frame's children. */
  depth: 0 | 1
}

/** Every block in reading order, page by page; or only those of one page. */
export function linearise(doc: Doc, options: { page?: Id } = {}): Item[] {
  const items: Item[] = []
  for (const pageId of options.page === undefined ? doc.pages : [options.page]) {
    const page = doc.page[pageId]
    if (!page) continue
    const placed = isEndless(page)
      ? boardOrder(doc, page)
      : page.free
          .map((id, stack) => ({ block: doc.block.get(id) as FreeBlock | undefined, stack }))
          .filter((entry): entry is { block: FreeBlock; stack: number } => entry.block !== undefined)
          // Top to bottom, then left to right. Blocks at the same spot keep their stacking order.
          .sort((a, b) => a.block.y - b.block.y || a.block.x - b.block.x || a.stack - b.stack)
          .map(({ block }) => block)
    for (const block of placed) {
      items.push({ page: pageId, block, depth: 0 })
      if (block.type !== 'frame') continue
      for (const id of block.kids) {
        const kid = doc.block.get(id)
        if (kid) items.push({ page: pageId, block: kid, depth: 1 })
      }
    }
  }
  return items
}

/**
 * Every block in reading order, exactly as `linearise` gives them, worked out only as far as they are read: a page at a
 * time, and on a board one flowchart at a time (`boardReading`). For what reads only the first few, such as a note's
 * first words in the library's list.
 */
export function* readingOrder(doc: Doc): Generator<Item> {
  for (const pageId of doc.pages) {
    const page = doc.page[pageId]
    if (!page) continue
    const placed = isEndless(page)
      ? boardReading(doc, page)
      : page.free
          .map((id, stack) => ({ block: doc.block.get(id) as FreeBlock | undefined, stack }))
          .filter((entry): entry is { block: FreeBlock; stack: number } => entry.block !== undefined)
          .sort((a, b) => a.block.y - b.block.y || a.block.x - b.block.x || a.stack - b.stack)
          .map(({ block }) => block)
    for (const block of placed) {
      yield { page: pageId, block, depth: 0 }
      if (block.type !== 'frame') continue
      for (const id of block.kids) {
        const kid = doc.block.get(id)
        if (kid) yield { page: pageId, block: kid, depth: 1 }
      }
    }
  }
}
