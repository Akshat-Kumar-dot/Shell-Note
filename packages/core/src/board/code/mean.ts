// The third phase of reading a flowchart's code: what the tree means. Each step once, with the last shape and words the
// code gives it; the links between them, one for each pair; and what a board does not keep, each said once, never
// dropped in silence. A `click` line is never kept: nothing on a board opens or runs anything.
import { MAX_LABEL, MAX_LINKS } from '../../schema/doc.js'
import type { Chart, ChartLink, ChartNode, Flow } from '../mermaid.js'
import { parseFlowchart, type LinkRef, type Problem, type StepRef, type Tree } from './parse.js'

/** The most nodes one flowchart is read into. */
export const MAX_CHART_NODES = 500

const FLOWS: Readonly<Record<string, Flow>> = { TB: 'down', TD: 'down', LR: 'right', BT: 'up', RL: 'left' }
/** Mermaid's other kinds of diagram: a board reads none of them. A step may be called so: block --> B. */
const OTHER_KINDS = /^(?:sequenceDiagram|classDiagram|stateDiagram|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|mindmap|timeline|zenuml|sankey|xychart|block|packet|kanban|architecture|radar|treemap|C4\w+)\b(?!\s*(?:[[({>&;]|@\{|:::|<?-{2,}|<?-\.|<?={2,}|->|~{3}))/u
const HOW = 'Write a step as A[words] and a link as A --> B, or A -->|yes| B with words on it.'
const START = 'Start with flowchart TD, then a line a link: A[Start] --> B[End].'

/** A problem as a whole sentence, for a reader of the code: a model's one retry, a command's answer. */
export const problemWords = (problem: Problem): string => (problem.whole ? problem.why : `Line ${problem.line} of the flowchart does not read: ${problem.why}. ${HOW}`)

/** Words as Mermaid holds them, made the words a board keeps: its entities and line breaks plain, no HTML, one line. */
export function wordsOf(raw: string): string {
  let text = raw.trim()
  // A Markdown string, "`**bold** words`": its words are Markdown, as a board's are.
  if (text.startsWith('`') && text.endsWith('`') && text.length > 1) text = text.slice(1, -1)
  return text
    .replace(/<br\s*\/?>/giu, ' ')
    .replace(/<\/?[A-Za-z][^<>]*>/gu, '')
    // An icon named before the words, fa:fa-car Car: a board draws no icon font.
    .replace(/\bfa[a-z]?:fa-[\w-]+\s*/gu, '')
    // Its entities, each read once: #35;quot; is the text #quot;.
    .replace(/#(\d{1,7});|[#&](quot|amp|lt|gt|apos|nbsp);/gu, (whole, code: string | undefined, name: string | undefined) => {
      if (name !== undefined) return { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ' }[name]!
      const point = Number(code)
      return point > 31 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : whole
    })
    .replace(/\s+/gu, ' ')
    .trim()
}

/** A flowchart's code, read: what it draws, and what does not read, in the order it stands in the text. */
export interface Reading {
  chart: Chart
  problems: Problem[]
  tree: Tree
}

/**
 * Read a flowchart's code. The chart is what reads of it; it is whole only when there are no problems, so whoever
 * changes a board by it waits until there are none. `most`: how many steps it may have; `empty`: it may have none.
 */
export function readCode(src: string, { most = MAX_CHART_NODES, empty = false }: { most?: number; empty?: boolean } = {}): Reading {
  const tree = parseFlowchart(src)
  const problems: Problem[] = [...tree.problems]
  const nodes = new Map<string, ChartNode>()
  const links: ChartLink[] = []
  const pairs = new Map<string, Set<string>>()
  const seen = { groups: 0, styles: false, clicks: false, ends: false, twice: false, self: false, hidden: false }
  let flow: Flow = 'down'
  const reading = (): Reading => ({ chart: { flow, nodes: [...nodes.values()], links, left: leftOf(seen) }, problems: problems.sort((a, b) => a.from - b.from), tree })
  const whole = (why: string, at: { from: number; to: number; line: number } = { from: 0, to: 0, line: 0 }): void => void problems.push({ from: at.from, to: at.to, line: at.line, why, whole: true })

  if (!tree.first) {
    if (!empty) whole(`The flowchart is empty. ${START}`)
    return reading()
  }
  const kind = OTHER_KINDS.exec(src.slice(tree.first.from, tree.first.to))
  if (kind) {
    problems.length = 0
    whole(`A board draws a flowchart, not a ${kind[0]}. ${START}`, tree.first)
    return reading()
  }

  /** The step a name stands for, made where it is first named; false when the chart is full. */
  const step = (ref: StepRef): boolean => {
    if (ref.styled) seen.styles = true
    const text = ref.words === undefined ? undefined : wordsOf(ref.words)
    // Quotes with nothing in them are a step with no words; brackets with nothing in them say nothing.
    const words = text === '' && !ref.quoted ? undefined : text
    const have = nodes.get(ref.key)
    if (have) {
      // Named again with brackets: its shape and words are the later ones.
      if (ref.shape !== undefined) Object.assign(have, { shape: ref.shape, md: words ?? have.md })
      return true
    }
    if (nodes.size >= most) {
      whole(`A flowchart is read into at most ${most} steps, and line ${ref.line} names one more. Draw it as several flowcharts.`, ref)
      return false
    }
    nodes.set(ref.key, { key: ref.key, shape: ref.shape ?? 'box', md: words ?? ref.key })
    return true
  }

  const join = (from: string, to: string, link: LinkRef, at: { from: number; to: number; line: number }): void => {
    if (from === to) {
      seen.self = true
      return
    }
    const out = pairs.get(from) ?? new Set<string>()
    pairs.set(from, out)
    if (out.has(to)) {
      seen.twice = true
      return
    }
    out.add(to)
    const label = wordsOf(link.label ?? '').slice(0, MAX_LABEL).trim()
    links.push({ from, to, ...(label === '' ? {} : { label }), ...(link.line ? { line: link.line } : {}), ...(link.headless ? { head: 'none' as const } : {}) })
    if (out.size === MAX_LINKS + 1) whole(`The step ${from} points to more than ${MAX_LINKS} others. Give it fewer ways out.`, at)
  }

  read: for (const statement of tree.statements) {
    if (statement.kind === 'head') flow = FLOWS[statement.flow] ?? 'down'
    else if (statement.kind === 'group') seen.groups++
    else if (statement.kind === 'style') seen.styles = true
    else if (statement.kind === 'click') seen.clicks = true
    else if (statement.kind === 'chain') {
      for (const [i, group] of statement.groups.entries()) {
        for (const ref of group) if (!step(ref)) break read
        const link = statement.links[i - 1]
        if (!link) continue
        if (link.ends) seen.ends = true
        if (link.hidden) {
          seen.hidden = true
          continue
        }
        for (const a of statement.groups[i - 1]!) {
          for (const b of group) {
            if (!link.back) join(a.key, b.key, link, statement)
            if (link.both || link.back) join(b.key, a.key, link, statement)
          }
        }
      }
    }
  }
  if (nodes.size === 0 && problems.length === 0 && !empty) whole(`The flowchart has no steps. ${HOW}`)
  return reading()
}

/** What the code held that a board does not keep, each said once. */
function leftOf(seen: { groups: number; styles: boolean; clicks: boolean; ends: boolean; twice: boolean; self: boolean; hidden: boolean }): string[] {
  return [
    ...(seen.groups > 0 ? [`the grouping of ${seen.groups === 1 ? 'a subgraph' : `${seen.groups} subgraphs`} (the steps in ${seen.groups === 1 ? 'it' : 'them'} are kept)`] : []),
    ...(seen.styles ? ['colours and styles (classDef, class, style)'] : []),
    ...(seen.clicks ? ['click lines (a step never opens or runs anything)'] : []),
    ...(seen.ends ? ['round and crossed ends of links (they are arrows)'] : []),
    ...(seen.twice ? ['a second link between the same two steps'] : []),
    ...(seen.self ? ['a link from a step to itself'] : []),
    ...(seen.hidden ? ['hidden links (~~~)'] : []),
  ]
}
