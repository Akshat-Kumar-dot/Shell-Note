// The last phase, the other way: a flowchart written out as Mermaid, in the plain style a person writes it in,
//
//     flowchart TD
//       A[Hard] -->|Text| B(Round)
//       B --> C{Decision}
//
// each step's shape and words where it is first named, and its words in quotes only when they need them. What is
// written here reads back as the same chart (mean.ts), whatever the words hold.
import { parseInline, plainText } from '../../markdown/inline.js'
import type { Id, NodeBlock } from '../../schema/doc.js'
import type { Chart, ChartLink, ChartNode, Flow } from '../mermaid.js'
import { BRACKETS } from '../shape.js'

export const FLOW_CODE: Readonly<Record<Flow, string>> = { down: 'TD', right: 'LR', up: 'BT', left: 'RL' }

/** A step's words as a line of code can hold them: every run of spaces one, none at the ends. */
export const lineOf = (md: string): string => md.replace(/\s+/gu, ' ').trim()

/** Words that stand as they are between brackets or bars, here and in Mermaid itself, which stops at a word `end`. */
const PLAIN = /^[\p{L}\p{M}\p{N}](?:[\p{L}\p{M}\p{N} .,:?!'+/%_-]*[\p{L}\p{M}\p{N}.?!'+%])?$/u
const NOT_PLAIN = /--|-\.|\.-|%%|\bend\b|fa[a-z]?:fa-/u

/** What the reader would take for a mark, written so that it is read as it stands. */
function kept(words: string): string {
  return words
    .replace(/[#&](?=(?:quot|amp|lt|gt|apos|nbsp|\d{1,7});)/gu, (mark) => (mark === '#' ? '#35;' : '#amp;'))
    .replace(/<(?=\/?[A-Za-z])/gu, '#lt;')
    .replace(/\b(fa[a-z]?):(?=fa-)/gu, '$1#58;')
    .replace(/"/gu, '#quot;')
}

/** Words between brackets or bars: plain when they can be, else in quotes; with marks of Markdown, as Mermaid has them. */
export function wordsText(md: string): string {
  const words = lineOf(md)
  if (words === '') return '" "'
  const marked = plainText(parseInline(words)) !== words || (words.startsWith('`') && words.endsWith('`'))
  if (marked) return `"\`${kept(words)}\`"`
  return PLAIN.test(words) && !NOT_PLAIN.test(words) ? words : `"${kept(words)}"`
}

/** Names a line of code would take for its own words when they stand alone on it. */
const OWN_WORDS = new Set(['end', 'subgraph', 'direction', 'classDef', 'class', 'style', 'linkStyle', 'click', 'accTitle', 'accDescr'])

/** A step where it is first named: A[Hard]; its name alone for a box whose words are its name, unless `full`. */
export function stepText({ key, shape, md }: ChartNode, full = false): string {
  if (!full && shape === 'box' && lineOf(md) === key && !OWN_WORDS.has(key)) return key
  const [open, close] = BRACKETS[shape]
  return `${key}${open}${wordsText(md)}${close}`
}

/** A link's arrow, by its line and its head. */
export function arrowOf(link: { line?: 'dotted' | 'thick' | undefined; head?: 'none' | undefined }): string {
  const headless = link.head === 'none'
  return link.line === 'dotted' ? (headless ? '-.-' : '-.->') : link.line === 'thick' ? (headless ? '===' : '==>') : headless ? '---' : '-->'
}

/** A link with its words: -->|yes|. */
export const linkText = (link: Pick<ChartLink, 'label' | 'line' | 'head'>): string => `${arrowOf(link)}${link.label === undefined ? '' : `|${wordsText(link.label)}|`}`

/** A chart as code: a line for each link, in the order of its steps, and one for each step no link names. */
export function writeCode({ flow, nodes, links }: { flow: Flow; nodes: readonly ChartNode[]; links: readonly ChartLink[] }): string {
  const left = new Map(nodes.map((node) => [node.key, node]))
  const from = new Map<string, ChartLink[]>()
  const joined = new Set<string>()
  for (const link of links) {
    if (!left.has(link.from) || !left.has(link.to)) continue
    from.set(link.from, [...(from.get(link.from) ?? []), link])
    joined.add(link.from).add(link.to)
  }
  /** The step whole where it is first named, its name alone after. */
  const named = (key: string): string => {
    const node = left.get(key)
    left.delete(key)
    return node ? stepText(node) : key
  }
  const lines = [`flowchart ${FLOW_CODE[flow]}`]
  for (const { key } of nodes) {
    for (const link of from.get(key) ?? []) {
      const start = named(link.from)
      lines.push(`  ${start} ${linkText(link)} ${named(link.to)}`)
    }
    if (!joined.has(key)) lines.push(`  ${named(key)}`)
  }
  return lines.join('\n')
}

/**
 * The name of each step in its board's code: its own, when it has one no step before it has; else s1, s2…, the first
 * that no step is called.
 */
export function stepNames(nodes: readonly Pick<NodeBlock, 'id' | 'name'>[]): Map<Id, string> {
  const names = new Map<Id, string>()
  const taken = new Set<string>()
  for (const { id, name } of nodes) {
    if (name === undefined || taken.has(name)) continue
    names.set(id, name)
    taken.add(name)
  }
  let count = 0
  for (const { id } of nodes) {
    if (names.has(id)) continue
    do count++
    while (taken.has(`s${count}`))
    names.set(id, `s${count}`)
  }
  return new Map(nodes.map(({ id }) => [id, names.get(id)!]))
}

/** The chart a board's steps make, each under its name in the code; links to steps outside the list are left out. */
export function chartOf(nodes: readonly Pick<NodeBlock, 'id' | 'shape' | 'md' | 'to'>[], flow: Flow, names: ReadonlyMap<Id, string>): Pick<Chart, 'flow' | 'nodes' | 'links'> {
  return {
    flow,
    nodes: nodes.map(({ id, shape, md }) => ({ key: names.get(id)!, shape, md: lineOf(md) })),
    links: nodes.flatMap(({ id, to }) =>
      (to ?? []).flatMap((link): ChartLink[] => {
        const other = names.get(link.node)
        if (other === undefined) return []
        return [{ from: names.get(id)!, to: other, ...(link.label === undefined ? {} : { label: lineOf(link.label) }), ...(link.line === undefined ? {} : { line: link.line }), ...(link.head === undefined ? {} : { head: link.head }) }]
      }),
    ),
  }
}
