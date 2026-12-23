// Markdown read into a card's paragraphs, line by line: headings, lists and to-dos with their indents, quotes, tables,
// formulas and Mermaid diagrams, and plain lines, which stay lines of one paragraph. Any text is read: what is none of
// these is a paragraph, and nothing is dropped. The words a command writes into a card, an answer, and the text cards
// of a JSON Canvas file are read here.
import { parseInline, serializeInline } from '../markdown/inline.js'
import { parsePipeTable } from '../markdown/table.js'
import type { Block, Id, Role } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/u
const TODO = /^([ \t]*)[-*+][ \t]+\[([ xX])\](?:[ \t]+(.*))?$/u
const BULLET = /^([ \t]*)[-*+•][ \t]+(.*)$/u
const NUMBER = /^([ \t]*)\d{1,9}[.)][ \t]+(.*)$/u
const QUOTE = /^ {0,3}>[ \t]?(.*)$/u
const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([\w+#.-]*)[ \t]*$/u
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/u

type Words = Block extends infer B ? (B extends { parent: Id } ? Omit<B, 'id' | 'r' | 'parent'> : never) : never

/** The deepest a list goes (schema/doc.ts). */
const MAX_INDENT = 8

/** How deep a list's item is: two spaces or a tab a level. */
const depth = (space: string): number => Math.min(MAX_INDENT, Math.floor(space.replace(/\t/gu, '  ').length / 2))

/** The blocks a card's Markdown is, in order; none for text with no words. */
function read(markdown: string): Words[] {
  const lines = markdown.replace(/\r\n?/gu, '\n').split('\n')
  const out: Words[] = []
  const text = (role: Role, md: string, indent = 0, more: Record<string, unknown> = {}): void => {
    out.push({ type: 'text', role, indent, md: serializeInline(parseInline(md)), ...more } as Words)
  }
  let plain: string[] = []
  const flush = (): void => {
    const md = plain.map((line) => line.trim()).join('\n')
    plain = []
    if (md === '') return
    const table = parsePipeTable(md)
    if (table) out.push({ type: 'table', rows: table.rows, ...(table.head ? { head: true } : {}) } as Words)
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
      if (fence[2]!.toLowerCase() === 'mermaid') out.push({ type: 'diagram', lang: 'mermaid', src } as Words)
      // Code has no block of its own: each line keeps its signs as code, the lines together.
      else text('p', inside.map((one) => (one.trim() === '' ? '' : codeLine(one))).join('\n'))
      continue
    }
    if (line.trim().startsWith('$$')) {
      flush()
      const inside = [line.trim().slice(2)]
      while (!inside.at(-1)!.trimEnd().endsWith('$$') && i + 1 < lines.length) inside.push(lines[++i]!)
      const tex = inside.join('\n').trimEnd().replace(/\$\$$/u, '').trim()
      if (tex !== '') out.push({ type: 'math', tex } as Words)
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
    if (heading || todo || bullet || number || quote) flush()
    if (heading) text((['h1', 'h2', 'h3'] as const)[Math.min(3, heading[1]!.length) - 1]!, heading[2]!)
    else if (todo) text('todo', todo[3] ?? '', depth(todo[1]!), todo[2] === ' ' ? {} : { done: true })
    else if (bullet) text('li', bullet[2]!.trim(), depth(bullet[1]!))
    else if (number) text('oli', number[2]!.trim(), depth(number[1]!))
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
  const blocks = read(markdown)
  if (blocks.length === 0) blocks.push({ type: 'text', role: 'p', indent: 0, md: '' } as Words)
  return blocks.map((block): Op => ({ op: 'add', block: { ...block, id: fresh(), r: 0, parent: card } as Block }))
}
