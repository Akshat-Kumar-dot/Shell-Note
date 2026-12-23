// Markdown read into a card's paragraphs, line by line: headings, lists and to-dos with their indents, quotes, tables,
// formulas and Mermaid diagrams, and plain lines, which stay lines of one paragraph (or of the list item they are set in
// under). Any text is read: what is none of
// these is a paragraph, and nothing is dropped. The words a command writes into a card, an answer, and the text cards
// of a JSON Canvas file are read here; and a card's paragraphs are written as Markdown, which reads back the same.
import { exportMarkdown, parseInline, serializeInline } from '../markdown/inline.js'
import { parsePipeTable, pipeTable } from '../markdown/table.js'
import { listNumbering } from '../export/common.js'
import type { Block, Doc, Frame, Id, Role } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/u
const TODO = /^([ \t]*)[-*+][ \t]+\[([ xX])\](?:[ \t]+(.*))?$/u
const BULLET = /^([ \t]*)[-*+•][ \t]+(.*)$/u
const NUMBER = /^([ \t]*)\d{1,9}[.)][ \t]+(.*)$/u
const QUOTE = /^ {0,3}>[ \t]?(.*)$/u
const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([\w+#.-]*)[ \t]*$/u
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/u

/** What a card holds, before it has an id: a paragraph, a table, a formula or a diagram. */
export type CardWords = Block extends infer B ? (B extends { parent: Id } ? Omit<B, 'id' | 'r' | 'parent'> : never) : never

/** The deepest a list goes (schema/doc.ts). */
const MAX_INDENT = 8

/** How deep a list's item is: two spaces or a tab a level. */
const depth = (space: string): number => Math.min(MAX_INDENT, Math.floor(space.replace(/\t/gu, '  ').length / 2))

/** The blocks a card's Markdown is, in order; none for text with no words. */
export function cardWords(markdown: string): CardWords[] {
  const lines = markdown.replace(/\r\n?/gu, '\n').split('\n')
  const out: CardWords[] = []
  const text = (role: Role, md: string, indent = 0, more: Record<string, unknown> = {}): void => {
    out.push({ type: 'text', role, indent, md: serializeInline(parseInline(md)), ...more } as CardWords)
  }
  let plain: string[] = []
  /** The list item being read, its lines as written, while the next line may go on with it. */
  let item: { role: Role; lines: string[]; indent: number; more: Record<string, unknown> } | undefined
  const flush = (): void => {
    if (item) text(item.role, item.lines.join('\n'), item.indent, item.more)
    item = undefined
    const md = plain.map((line) => line.trim()).join('\n')
    plain = []
    if (md === '') return
    const table = parsePipeTable(md)
    if (table) out.push({ type: 'table', rows: table.rows, ...(table.head ? { head: true } : {}) } as CardWords)
    else text('p', md)
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (line.trim() === '') {
      flush()
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      flush()
      const inside: string[] = []
      const closes = new RegExp(`^ {0,3}${fence[1]![0]}{${fence[1]!.length},}[ \\t]*$`, 'u')
      while (++i < lines.length && !closes.test(lines[i]!)) inside.push(lines[i]!)
      const src = inside.join('\n').trim()
      if (src === '') continue
      if (fence[2]!.toLowerCase() === 'mermaid') out.push({ type: 'diagram', lang: 'mermaid', src } as CardWords)
      // Code has no block of its own: each line keeps its signs as code, the lines together.
      else text('p', inside.map((one) => (one.trim() === '' ? '' : codeLine(one))).join('\n'))
      continue
    }
    if (line.trim().startsWith('$$')) {
      flush()
      const inside = [line.trim().slice(2)]
      while (!inside.at(-1)!.trimEnd().endsWith('$$') && i + 1 < lines.length) inside.push(lines[++i]!)
      const tex = inside.join('\n').trimEnd().replace(/\$\$$/u, '').trim()
      if (tex !== '') out.push({ type: 'math', tex } as CardWords)
      continue
    }
    if (RULE.test(line)) {
      flush()
      continue
    }
    const heading = HEADING.exec(line)
    const todo = TODO.exec(line)
    const bullet = BULLET.exec(line)
    const number = NUMBER.exec(line)
    const quote = QUOTE.exec(line)
    // A line set in under a list's item is another line of it.
    const more = item !== undefined && !heading && !todo && !bullet && !number && !quote && /^(?: {2,}|\t)/u.test(line)
    if (item && !more) flush()
    else if (heading || todo || bullet || number || quote) flush()
    const listed = (role: Role, md: string, indent: number, done = false): void => {
      item = { role, lines: [md.trim()], indent, more: done ? { done: true } : {} }
    }
    if (item && more) item.lines.push(line.trim())
    else if (heading) text((['h1', 'h2', 'h3'] as const)[Math.min(3, heading[1]!.length) - 1]!, heading[2]!)
    else if (todo) listed('todo', todo[3] ?? '', depth(todo[1]!), todo[2] !== ' ')
    else if (bullet) listed('li', bullet[2]!, depth(bullet[1]!))
    else if (number) listed('oli', number[2]!, depth(number[1]!))
    else if (quote) {
      const inside = [quote[1]!]
      for (let next = QUOTE.exec(lines[i + 1] ?? ''); next; next = QUOTE.exec(lines[i + 1] ?? '')) {
        inside.push(next[1]!)
        i++
      }
      const md = inside.map((one) => one.trim()).join('\n').trim()
      if (md !== '') text('quote', md)
    } else plain.push(line)
  }
  flush()
  return out
}

/** A line of code as inline code, whatever backticks it holds. */
function codeLine(line: string): string {
  const longest = Math.max(0, ...Array.from(line.matchAll(/`+/gu), (one) => one[0].length))
  const ticks = '`'.repeat(longest + 1)
  const room = line.startsWith('`') || line.endsWith('`') ? ' ' : ''
  return `${ticks}${room}${line}${room}${ticks}`
}

/** The operations that fill a card with Markdown's blocks: one empty paragraph when it has no words. */
export function cardTextOps(card: Id, markdown: string, fresh: () => Id): Op[] {
  return cardWordsOps(card, cardWords(markdown), fresh)
}

/** The operations that fill a card with what it is to hold: one empty paragraph for nothing. */
export function cardWordsOps(card: Id, words: readonly CardWords[], fresh: () => Id): Op[] {
  const blocks = words.length === 0 ? [{ type: 'text', role: 'p', indent: 0, md: '' } as CardWords] : words
  return blocks.map((block): Op => ({ op: 'add', block: { ...block, id: fresh(), r: 0, parent: card } as Block }))
}

// ----- a card's words written as Markdown ---------------------------------------------------

/** Whether a line of a paragraph would be read as something else: a heading, a list, a quote, a fence, a rule, a formula, a table. */
const MARKER = [HEADING, /^[-*+][ \t]/u, QUOTE, FENCE, RULE, /^\$\$/u, /^\|/u, /^:?-+:?\s*\|/u]

/** A paragraph's line with a backslash before what would make it something else. */
function asWords(line: string): string {
  const text = line.trim()
  const number = /^(\d{1,9})([.)](?:\s.*)?)$/u.exec(text)
  if (number && NUMBER.test(text)) return `${number[1]}\\${number[2]}`
  return MARKER.some((pattern) => pattern.test(text)) ? `\\${text}` : text
}

/** A block's lines, each written as words: a line of code or of a formula, where a backslash is a sign of its own, goes on from the one before. */
function wordLines(md: string, first = asWords): string[] {
  const lines = md.split('\n')
  const out = lines.map((line, i) => (i === 0 ? first(line) : asWords(line)))
  const same = (written: string): boolean => serializeInline(parseInline(written)) === serializeInline(parseInline(md))
  if (out.every((line, i) => line === lines[i]!.trim()) || same(out.join('\n'))) return out.filter((line) => line !== '')
  return [first(lines.map((line) => line.trim()).join(' '))]
}

const LEVEL = { h1: '#', h2: '##', h3: '###' } as const

/**
 * A card's words as Markdown, which `cardWords` reads back as they are; its pictures are left out. `plain`: for
 * another program, which knows no coloured words and gives every table a header.
 */
export function cardMarkdown(doc: Doc, card: Frame, plain = false): string {
  const inline = (md: string): string => (plain ? exportMarkdown(md) : md)
  const chunks: { text: string; list: boolean }[] = []
  const numbers = listNumbering()
  for (const id of card.kids) {
    const block = doc.block.get(id)
    if (!block) continue
    const { number } = numbers.next(block)
    const add = (text: string, list = false): void => {
      chunks.push({ text, list })
    }
    if (block.type === 'text') {
      const md = inline(block.md)
      const lines = md.split('\n')
      const space = '  '.repeat(block.indent)
      if (block.role === 'p') {
        const words = wordLines(md)
        if (words.length > 0) add(words.join('\n'))
      } else if (block.role === 'quote') add(lines.map((line) => `> ${line}`).join('\n'))
      else if (block.role === 'h1' || block.role === 'h2' || block.role === 'h3') add(`${LEVEL[block.role]} ${lines.join(' ').replace(/(^|\s)(#+)$/u, '$1\\$2')}`)
      else {
        const mark = block.role === 'todo' ? (block.done ? '- [x] ' : '- [ ] ') : block.role === 'oli' ? `${number}. ` : '- '
        // A bullet that starts as a to-do would, or is all dashes, reads as its words; its other lines are set in under it.
        const [first = '', ...rest] = wordLines(md, (line) => (block.role === 'li' && (RULE.test(`- ${line}`) || /^\[[ xX]\](?:\s|$)/u.test(line.trim())) ? `\\${line.trim()}` : line.trim()))
        add([`${space}${mark}${first}`, ...rest.map((line) => `${space}${' '.repeat(mark.length)}${line}`)].join('\n'), true)
      }
    } else if (block.type === 'table') {
      const rows = block.rows.map((row) => row.map(inline))
      // Every line between pipes reads back as a table with no header.
      if (block.head || plain || rows.length < 2) add(pipeTable(rows, block.head === true))
      else add(pipeTable(rows, true).split('\n').filter((_line, i) => i !== 1).join('\n'))
    }
    if (block.type === 'math') {
      if (block.tex.trim() !== '') add(`$$\n${block.tex}\n$$`)
    } else if (block.type === 'diagram') {
      const fence = '`'.repeat(Math.max(2, ...Array.from(block.src.matchAll(/`+/gu), (one) => one[0].length)) + 1)
      if (block.src.trim() !== '') add(`${fence}mermaid\n${block.src}\n${fence}`)
    }
  }
  return chunks.map((chunk, i) => (i === 0 ? '' : chunk.list && chunks[i - 1]!.list ? '\n' : '\n\n') + chunk.text).join('')
}
