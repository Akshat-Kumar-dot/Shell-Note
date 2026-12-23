// A block in full, as text: what a reader outside the app is given when the
// outline's first few words are not enough (the MCP tool read_blocks). The
// content is in the form an edit writes it in, so what is read can be sent
// back: a text block's inline Markdown, a formula's LaTeX, a diagram's
// Mermaid, a table as a pipe table, a picture's description, and what
// handwriting says once it has been read, a canvas's card as Markdown. Never the
// strokes of handwriting, nor a picture's bytes.
import { cardMarkdown } from './board/cardText.js'
import { pipeTable } from './markdown/table.js'
import { waysOut } from './board/lines.js'
import { pagesSpan } from './pages/run.js'
import type { Block, Doc, Id } from './schema/doc.js'
import { tieSaid } from './tie/say.js'
import { ValidationError } from './validate/errors.js'

/** A block's own content, as `rewrite` takes it. Empty for a frame, which has none of its own. */
export function blockContent(block: Block): string {
  switch (block.type) {
    case 'text':
      return block.md
    case 'math':
      return block.tex
    case 'diagram':
      return block.src
    case 'table':
      return pipeTable(block.rows, block.head === true)
    case 'image':
      return block.alt ?? ''
    case 'ink':
      return block.text ?? ''
    case 'node':
      return block.md
    // A frame, an area, a card of a note or a file, and a page break hold no words of their own: a name is said on its line.
    case 'frame':
    case 'area':
    case 'embed':
    case 'break':
      return ''
  }
}

/** What a block is, on one line after its id: its kind, and what its content does not say. */
function about(block: Block, canvas?: true): string {
  const color = 'color' in block && block.color !== undefined ? ` color=${block.color}` : ''
  switch (block.type) {
    case 'text': {
      const role = block.indent > 0 ? `${block.role}+${block.indent}` : block.role
      const tick = block.role === 'todo' ? (block.done ? ' [x]' : ' [ ]') : ''
      const style = Object.entries(block.style ?? {}).map(([key, value]) => ` ${key}=${value}`)
      return `${role}${tick}${style.join('')}`
    }
    case 'math':
      return `math${block.value === undefined ? '' : ` = ${block.value}`}${color}${waysOut(block)}`
    case 'diagram':
      return `diagram${color}${waysOut(block)}`
    case 'table':
      return `table ${block.rows.length}x${block.rows[0]?.length ?? 0}${block.caption === undefined ? '' : ` caption: ${block.caption}`}`
    case 'image':
      return `image${block.alt === undefined ? ' (no description)' : ''}${block.caption === undefined ? '' : ` caption: ${block.caption}`}${color}${waysOut(block)}`
    case 'ink': {
      const n = block.strokes.length
      return `ink ${n} stroke${n === 1 ? '' : 's'}${block.text === undefined ? ' (not read)' : ''}${block.on === undefined ? '' : ` on ${block.on}`}`
    }
    case 'node':
      return `${block.shape}${color}${waysOut(block)}`
    case 'frame':
      return `${canvas ? 'card' : 'frame'}${color}${block.kids.length === 0 ? ' (empty)' : ` holding ${block.kids.join(', ')}`}${block.next === undefined ? '' : `, continues in ${block.next}`}${waysOut(block)}`
    case 'embed':
      return `${block.note === undefined ? 'file' : 'note'} "${block.name}"${color}${waysOut(block)}`
    case 'area':
      return canvas ? `group "${block.name}"${color}${waysOut(block)}` : `area "${block.name}" ${Math.round(block.w / 100)} × ${Math.round(block.h / 100)} mm, printing as one page`
    case 'break':
      return `page break, a new page from here${block.paper ? ` on ${Math.round(block.paper.w / 100)} × ${Math.round(block.paper.h / 100)} mm paper` : ''}${block.bg ? `, ${block.bg}` : ''}`
  }
}

/**
 * The blocks named, in full, in the order asked for: each with a line saying
 * what it is, then its content, and an empty line between two. For example:
 *
 *   t1 h2 color=blue
 *   Newton's laws
 *
 *   m1 math
 *   F = ma
 */
export function readBlocks(doc: Doc, ids: readonly Id[]): string {
  return ids
    .map((id) => {
      // Only a block the note holds itself: "constructor" names nothing here.
      const block = doc.block.has(id) ? doc.block.get(id) : undefined
      if (!block) throw new ValidationError('unknown_id', `There is no block ${JSON.stringify(String(id).slice(0, 80))} in this note. Use a block id that the outline of this note gives.`, { got: id })
      const content = doc.canvas && block.type === 'frame' ? cardMarkdown(doc, block) : blockContent(block)
      const tied = tieSaid(block, true)
      const span = block.type === 'frame' ? pagesSpan(doc, block) : undefined
      const first = `${block.id} ${about(block, doc.canvas)}${span ? `, on pages ${span[0]} to ${span[1]}` : ''}${tied === undefined ? '' : `, ${tied}`}`
      return content === '' ? first : `${first}\n${content}`
    })
    .join('\n\n')
}
