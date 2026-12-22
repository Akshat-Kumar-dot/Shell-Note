// A flowchart in Mermaid, read into the nodes and links a board keeps, and a board's nodes written out as Mermaid.
//
// Mermaid is what a model writes for a whole flowchart: it knows the notation, it is the shortest there is, and the
// app's models write it already for diagrams. Code reads it once into real nodes; from then on a change names one
// node by its id. The reader is the app's own, for the flowchart alone (Mermaid's own needs a browser, and core has
// none), in phases, each a file of code/ (lex.ts, parse.ts, mean.ts): the fourteen shapes, links of every kind with their words, chains, several nodes at once. What a board does
// not keep is said, never dropped in silence; a line that does not read is refused with its number, for a model's
// one retry. A `click` line is never kept: nothing on a board opens or runs anything.
import { parseInline, plainText } from '../markdown/inline.js'
import type { NodeBlock, NodeShape } from '../schema/doc.js'
import { ValidationError } from '../validate/errors.js'
import { problemWords, readCode } from './code/mean.js'
import { BRACKETS } from './shape.js'

export { MAX_CHART_NODES } from './code/mean.js'

/** Which way a flowchart runs: Mermaid's TD (or TB), LR, BT and RL. */
export type Flow = 'down' | 'right' | 'up' | 'left'

export interface ChartNode {
  /** Its name in the Mermaid source (A, B, start): the note gives it an id of its own. */
  key: string
  shape: NodeShape
  /** Its words, as inline Markdown. */
  md: string
}

export interface ChartLink {
  from: string
  to: string
  label?: string
  line?: 'dotted' | 'thick'
  head?: 'none'
}

export interface Chart {
  flow: Flow
  /** In the order the source first names them. */
  nodes: ChartNode[]
  links: ChartLink[]
  /** What the source held that a board does not keep, each said once, for the reply. */
  left: string[]
}

const FLOW_CODE: Readonly<Record<Flow, string>> = { down: 'TD', right: 'LR', up: 'BT', left: 'RL' }

/**
 * Read a Mermaid flowchart, whole or not at all: for what a model or a command writes. Throws a ValidationError
 * (`content`) that says which line does not read and how one is written; never keeps a click, a style or a group, and
 * says so in `left`. The slips small models make (A -> B, A --|7| B, brackets in a box's words) are read as they are meant.
 */
export function readFlowchart(src: string): Chart {
  const { chart, problems } = readCode(src)
  const first = problems[0]
  if (first) throw new ValidationError('content', problemWords(first), first.line === 0 ? undefined : { line: first.line })
  return chart
}

/** A link's arrow in Mermaid, by its line and its head. */
function arrowOf(link: { line?: 'dotted' | 'thick' | undefined; head?: 'none' | undefined }): string {
  const headless = link.head === 'none'
  return link.line === 'dotted' ? (headless ? '-.-' : '-.->') : link.line === 'thick' ? (headless ? '===' : '==>') : headless ? '---' : '-->'
}

/**
 * A board's nodes as a Mermaid flowchart: each node a line with its shape's brackets and its words (plain, in
 * quotes), then each link. The nodes are named s1, s2… in the order given, since a note's ids are not all names
 * Mermaid takes. Links to nodes outside the list are left out.
 */
export function writeFlowchart(nodes: readonly Pick<NodeBlock, 'id' | 'shape' | 'md' | 'to'>[], flow: Flow = 'down'): string {
  const names = new Map(nodes.map((node, i) => [node.id, `s${i + 1}`]))
  const quoted = (words: string): string => `"${words.replace(/\s+/gu, ' ').trim().replace(/"/gu, '#quot;') || ' '}"`
  const lines = [`flowchart ${FLOW_CODE[flow]}`]
  for (const node of nodes) {
    const [open, close] = BRACKETS[node.shape]
    lines.push(`  ${names.get(node.id)!}${open}${quoted(plainText(parseInline(node.md)))}${close}`)
  }
  for (const node of nodes) {
    for (const link of node.to ?? []) {
      const to = names.get(link.node)
      if (to === undefined) continue
      const label = link.label === undefined ? '' : `|${quoted(link.label.replace(/\|/gu, '/'))}|`
      lines.push(`  ${names.get(node.id)!} ${arrowOf(link)}${label} ${to}`)
    }
  }
  return lines.join('\n')
}
