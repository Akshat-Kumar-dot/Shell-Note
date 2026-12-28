// The outline: one short line per block, in reading order. It is what the MCP
// tool get_outline returns and what the AI sees of the blocks around a
// selection, so it is kept compact: id, kind, then the first few words.
import { linearise, type Item } from './linearise.js'
import { parseInline, plainText } from './markdown/inline.js'
import { waysOut } from './board/lines.js'
import { pagesSpan } from './pages/run.js'
import { isEndless, type Block, type Doc, type Frame, type Id } from './schema/doc.js'
import { tieSaid } from './tie/say.js'

export interface OutlineOptions {
  /** Only this page. */
  page?: Id
  /** Words of text shown per block. Default 12. */
  words?: number
}

/**
 * For example:
 *
 *   Physics lecture 4
 *   page 1/1 p1
 *   f1 frame
 *     t1 h2 Newton's laws
 *     t2 p An object at rest stays at rest unless a force acts on it.
 *       k1 ink (1 stroke) over "force"
 *
 * A text that runs on through pages says so where it begins, and again on each page it goes on to, above the blocks
 * that begin there: `f1 frame, runs on to page 3`, `f1 frame, from page 1`.
 */
export function outline(doc: Doc, options: OutlineOptions = {}): string {
  const words = options.words ?? 12
  const lines = [preview(doc.title, words) || '(untitled)']
  let page: Id | undefined
  /** The texts named on the page so far. */
  let named = new Set<Id>()
  for (const item of linearise(doc, options.page === undefined ? {} : { page: options.page })) {
    const { block } = item
    if (item.page !== page) {
      page = item.page
      named = new Set()
      // A board has one page, and it is endless: it is named as what it is, never as page 1 of 1.
      const sheet = doc.page[page]
      lines.push(sheet && isEndless(sheet) ? `board ${page}` : `page ${doc.pages.indexOf(page) + 1}/${doc.pages.length} ${page}`)
    }
    if (block.type === 'frame') named.add(block.id)
    else if ('parent' in block && !named.has(block.parent)) {
      const frame = doc.block.get(block.parent) as Frame
      named.add(frame.id)
      lines.push(`${'  '.repeat(item.level - 1)}${frame.id} frame, from page ${doc.pages.indexOf(frame.page) + 1}`)
    }
    const span = block.type === 'frame' ? pagesSpan(doc, block) : undefined
    lines.push(`${line(item, words, doc.canvas)}${span ? `, runs on to page ${span[1]}` : ''}`)
  }
  return lines.join('\n')
}

/** One outline line for a block. */
export function line(item: Item, words = 12, canvas?: true): string {
  // Listed by itself, as where its paragraph began on the page before, it says which block it is on.
  const tied = tieSaid(item.block, item.level === 0)
  return `${'  '.repeat(item.level)}${item.block.id} ${describe(item.block, words, canvas)}${tied === undefined ? '' : ` ${tied}`}`
}

function describe(block: Block, words: number, canvas?: true): string {
  switch (block.type) {
    // What prints as one page, and how big it is: 120 × 80 mm. On a canvas, a group of cards.
    case 'area':
      return canvas ? `group "${preview(block.name, words)}"${waysOut(block)}` : `area "${preview(block.name, words)}" ${Math.round(block.w / 100)} × ${Math.round(block.h / 100)} mm`
    // A card that shows a note, or a file kept with this one.
    case 'embed':
      return `${block.note === undefined ? 'file' : 'note'} "${preview(block.name, words)}"${waysOut(block)}`
    // A new page starts here: on other paper, its size and style.
    case 'break':
      return `page break${block.paper ? ` ${Math.round(block.paper.w / 100)} × ${Math.round(block.paper.h / 100)} mm` : ''}${block.bg ? ` ${block.bg}` : ''}`
    case 'frame': {
      const parts = [canvas ? 'card' : 'frame']
      if (block.kids.length === 0) parts.push('(empty)')
      if (block.next !== undefined) parts.push(`continues in ${block.next}`)
      return `${parts.join(' ')}${waysOut(block)}`
    }
    case 'text': {
      const role = block.indent > 0 ? `${block.role}+${block.indent}` : block.role
      const tick = block.role === 'todo' ? (block.done ? ' [x]' : ' [ ]') : ''
      return `${role}${tick} ${preview(plainText(parseInline(block.md)), words) || '(empty)'}`
    }
    case 'math':
      return `math ${preview(block.tex, words) || '(empty)'}${block.value === undefined ? '' : ` = ${block.value}`}${waysOut(block)}`
    case 'image':
      return `image ${preview(block.alt ?? '', words) || '(no description)'}${waysOut(block)}`
    case 'diagram':
      return `diagram ${preview(block.src, words) || '(empty)'}${waysOut(block)}`
    case 'ink': {
      const n = block.strokes.length
      return `ink ${block.text === undefined ? `(${n} stroke${n === 1 ? '' : 's'})` : `"${preview(block.text, words)}"`}${block.on === undefined ? '' : ` on ${block.on}`}`
    }
    case 'node':
      return `${block.shape} ${preview(plainText(parseInline(block.md)), words) || '(empty)'}${waysOut(block)}`
    case 'table': {
      // Its size, then the first row, which is usually the header.
      const first = block.rows[0]!.map((md) => plainText(parseInline(md))).join(' | ')
      return `table ${block.rows.length}x${block.rows[0]!.length} ${preview(first, words) || '(empty)'}`
    }
  }
}

/** The first `words` words on one line, with … when there were more. */
function preview(text: string, words: number): string {
  const all = text.trim().split(/\s+/u).filter(Boolean)
  return all.length > words ? `${all.slice(0, words).join(' ')}…` : all.join(' ')
}
