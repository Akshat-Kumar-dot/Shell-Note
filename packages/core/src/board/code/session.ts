// A board's flowchart shown as code, and the two kept in step: what is typed changes the board, and what is changed on
// the board changes the code. Which step each name stands for is kept here while the code is shown.
import { MAX_STEP_NAME, type Doc, type Id, type NodeBlock } from '../../schema/doc.js'
import type { Op } from '../../schema/ops.js'
import { flowOf, nodesOn } from '../layout.js'
import type { Flow } from '../mermaid.js'
import { boardOrder } from '../order.js'
import type { Point } from '../route.js'
import { codeOps, type CodeChart, type CodeSteps } from './change.js'
import { readCode } from './mean.js'
import { readOwn, writeOwn } from './own.js'
import type { Problem } from './parse.js'
import { patchCode, patchOwn, sameChart } from './patch.js'
import { chartOf, stepNames, writeCode } from './write.js'

/** The most steps a board's code is shown for: far more than are read as code. */
export const MAX_IN_CODE = 2000

/** Mermaid, or ShellNote's own, which keeps places, sizes, colours, curves and areas too. */
export type CodeLanguage = 'mermaid' | 'own'

export interface CodeState {
  language: CodeLanguage
  text: string
  /** What the code meant when it last read whole, as the board has it. */
  chart: CodeChart
  steps: CodeSteps
  problems: readonly Problem[]
  /** What the code holds that a board does not keep. */
  left: readonly string[]
  /** The code of charts shown before, so that undo gives back what was typed. */
  past: ReadonlyMap<string, string>
}

const COMMENTS = 'comments (they stay only while the code is open)'
/** How many codes undo can give back as they were typed. */
const MOST_PAST = 100

/** The chart a board's page holds, its steps under the names the code has for them, else their own. */
function onBoard(doc: Doc, pageId: Id, known: ReadonlyMap<string, Id>, language: CodeLanguage, flow?: Flow): { chart: CodeChart; ids: Map<string, Id> } {
  const page = doc.page[pageId]
  const nodes = page ? boardOrder(doc, page).filter((block): block is NodeBlock => block.type === 'node') : []
  const shown = new Map([...known].map(([key, id]) => [id, key]))
  // The name the code has for it, which is the step's own once it has one; else its own (a step made meanwhile, or one
  // whose name an undo gave back).
  const names = new Map<Id, string>()
  const taken = new Set<string>()
  const name = (id: Id, as: string | undefined): void => {
    if (as === undefined || names.has(id) || taken.has(as)) return
    names.set(id, as)
    taken.add(as)
  }
  for (const node of nodes) {
    const as = shown.get(node.id)
    // One with no name of its own goes by a number, s1; any other name the code had for it was undone.
    if (node.name === as || (node.name === undefined && as !== undefined && /^s\d+$/u.test(as))) name(node.id, as)
  }
  for (const node of nodes) name(node.id, node.name)
  for (const [id, as] of stepNames(nodes.map(({ id }) => ({ id, ...(names.has(id) ? { name: names.get(id)! } : {}) })))) names.set(id, as)
  const chart = chartOf(nodes, flow ?? flowOf(nodesOn(doc, pageId)), names)
  const ids = new Map([...names].map(([id, key]) => [key, id]))
  if (language === 'mermaid') return { chart, ids }
  const blocks = new Map(nodes.map((node) => [node.id, node]))
  return {
    ids,
    chart: {
      flow: chart.flow,
      whole: true,
      nodes: chart.nodes.map((node) => {
        const { x, y, w, h, color } = blocks.get(ids.get(node.key)!)!
        return { ...node, at: { x, y }, size: { w, h }, ...(color === undefined ? {} : { color }) }
      }),
      links: chart.links.map((link) => {
        const path = blocks.get(ids.get(link.from)!)!.to!.find((each) => each.node === ids.get(link.to))!.path
        return { ...link, ...(path === undefined ? {} : { path }) }
      }),
      areas: (page?.free ?? []).flatMap((id) => {
        const block = doc.block.get(id)
        return block?.type === 'area' ? [{ name: block.name, x: block.x, y: block.y, w: block.w, h: block.h }] : []
      }),
    },
  }
}

const write = (chart: CodeChart, language: CodeLanguage): string => (language === 'own' ? writeOwn(chart) : writeCode(chart))
/** The code read; with no first line that says which way it runs, it runs as it did. */
function read(text: string, language: CodeLanguage, flow: Flow): { chart: CodeChart; problems: readonly Problem[]; left: string[] } {
  if (language === 'own') {
    const { chart, problems, comments, lines } = readOwn(text, MAX_IN_CODE)
    return { chart: lines.some((line) => line.kind === 'head') ? chart : { ...chart, flow }, problems, left: comments ? [COMMENTS] : [] }
  }
  const { chart, problems, tree } = readCode(text, { most: MAX_IN_CODE, empty: true })
  for (const each of tree.statements) {
    const long = each.kind === 'chain' ? each.groups.flat().find((ref) => ref.key.length > MAX_STEP_NAME) : undefined
    if (long) problems.push({ from: long.from, to: long.from + long.key.length, line: long.line, why: `a step's name is at most ${MAX_STEP_NAME} characters: give it a short one, and its words in brackets after it` })
  }
  return { chart: tree.statements.some((each) => each.kind === 'head') ? chart : { ...chart, flow }, problems, left: [...chart.left, ...(tree.comments ? [COMMENTS] : [])] }
}

/** A chart as one text, whatever the order of its steps and links, to know it again by. */
const signature = (chart: CodeChart): string =>
  JSON.stringify([chart.flow, [...chart.nodes].sort((a, b) => (a.key < b.key ? -1 : 1)), [...chart.links].sort((a, b) => (`${a.from}>${a.to}` < `${b.from}>${b.to}` ? -1 : 1)), chart.areas ?? []])

function remember(past: ReadonlyMap<string, string>, chart: CodeChart, text: string): Map<string, string> {
  const next = new Map(past)
  const key = signature(chart)
  next.delete(key)
  next.set(key, text)
  for (const old of next.keys()) {
    if (next.size <= MOST_PAST) break
    next.delete(old)
  }
  return next
}

/** A board's code as it is first shown. */
export function openCode(doc: Doc, pageId: Id, language: CodeLanguage): CodeState {
  const { chart, ids } = onBoard(doc, pageId, new Map(), language)
  const text = write(chart, language)
  return { language, text, chart, steps: { ids, put: new Map() }, problems: read(text, language, chart.flow).problems, left: [], past: remember(new Map(), chart, text) }
}

/**
 * What typing did: the code read, and when it reads whole, the operations that make the board its chart. With a
 * mistake in it, the board stays at the last chart that read. The state is the one after the operations are applied.
 */
export function typeCode(state: CodeState, doc: Doc, pageId: Id, text: string, newId: () => Id, near?: Point): { state: CodeState; ops: Op[] } {
  const { chart, problems, left } = read(text, state.language, state.chart.flow)
  if (problems.length > 0) return { ops: [], state: { ...state, text, problems, left } }
  const { ops, steps } = codeOps(doc, pageId, chart, state.steps, newId, { turned: chart.flow !== state.chart.flow, ...(near ? { near } : {}) })
  return { ops, state: { ...state, text, chart, steps, problems: [], left, past: remember(state.past, chart, text) } }
}

/**
 * The code after the board was changed by other hands than the code's own: undo, a drag, a word typed in a step.
 * `stood`: the code as it stood when the board was last what an undo or a redo has made it: that again, if it is.
 */
export function followBoard(state: CodeState, doc: Doc, pageId: Id, stood?: CodeState): CodeState {
  const { chart: now, ids } = onBoard(doc, pageId, state.steps.ids, state.language, state.chart.flow)
  const steps = { ids, put: new Map([...state.steps.put].filter(([id]) => doc.block.has(id))) }
  if (stood?.language === state.language && sameChart(stood.chart, now, state.language === 'own')) return { ...stood, chart: now, steps, past: state.past }
  if (sameChart(state.chart, now, state.language === 'own')) return { ...state, steps }
  const before = state.chart
  // Undone to a chart whose code was typed here: that code again, unless a comment typed since would go with it.
  const old = state.problems.length === 0 ? state.past.get(signature(now)) : undefined
  const comments = (text: string): string[] => text.split(/\r\n?|\n/u).filter((line) => /^\s*(?:%%|#)/u.test(line)).map((line) => line.trim())
  const kept = old !== undefined ? new Set(comments(old)) : undefined
  const patch = state.language === 'own' ? patchOwn : patchCode
  let text = old !== undefined && comments(state.text).every((line) => kept!.has(line)) ? old : patch(state.text, before, now, MAX_IN_CODE)
  let reading = read(text, state.language, now.flow)
  // What was typed with a mistake in it and never came to the board reads now that the mistake went with the change:
  // the code says what the board does all the same.
  if (reading.problems.length === 0 && !sameChart(reading.chart, now, state.language === 'own')) {
    text = patch(text, reading.chart, now, MAX_IN_CODE)
    reading = read(text, state.language, now.flow)
  }
  const { problems, left } = reading
  return { ...state, text, chart: now, steps, problems, left, past: problems.length === 0 ? remember(state.past, now, text) : state.past }
}

/** What is being typed and was not read yet, after the board changed under it: from one state of the code to the next. */
export const mendTyped = (typed: string, from: CodeState, to: CodeState): string => (from.language === 'own' ? patchOwn : patchCode)(typed, from.chart, to.chart, MAX_IN_CODE)

/** The code after the board was laid out again to run another way, or the same way. */
export { turnCode } from './patch.js'
