// ShellNote's own code for a flowchart: what Mermaid cannot say said as well, one thing on each line, in millimetres.
//
//     flowchart down
//     step A "Hard" box at 20,10 size 40x16 color blue
//     link A -> B "Text" dotted curved
//     area "Page 1" at 0,0 size 210x297
//
// It is read by the same phases as Mermaid (lex, parse, mean), each line on its own: a line that does not read is a
// problem with its place, and the others are read. It says everything a flowchart holds, so what it leaves out is not
// there, but for a step's place and size, which the board then gives it. A quote within words is written twice.
import { AnyColor, Color, MAX_AREA_NAME, MAX_LABEL, MAX_LINKS, StepName } from '../../schema/doc.js'
import type { Flow } from '../mermaid.js'
import type { Point } from '../route.js'
import { SHAPE_WORDS } from '../shape.js'
import type { CodeArea, CodeChart, CodeLink, CodeNode } from './change.js'
import type { Token } from './lex.js'
import type { Problem, Span } from './parse.js'
import { lineOf } from './write.js'

const FLOWS: Readonly<Record<string, Flow>> = { down: 'down', right: 'right', up: 'up', left: 'left' }
/** The furthest a step or an area is placed, and the longest side it has, in millimetres: far past any board. */
const FAR = 100_000

const PIECES: readonly { kind: Token['kind']; pattern: RegExp }[] = [
  { kind: 'space', pattern: /[^\S\r\n]+/uy },
  { kind: 'words', pattern: /"(?:[^"]|"")*(?:"|$)/uy },
  // A size, a place, a length: 40x16, 20.5,-10, 7.
  { kind: 'number', pattern: /-?\d+(?:\.\d+)?(?:\s?[x,]\s?-?\d+(?:\.\d+)?)?(?![\p{L}\p{N}_.])/uy },
  { kind: 'arrow', pattern: /<->|-+>|-{2,}/uy },
  { kind: 'color', pattern: /#[0-9a-fA-F]{6}(?![\p{L}\p{N}_])/uy },
  { kind: 'name', pattern: /[\p{L}\p{M}\p{N}_]+(?:[-.][\p{L}\p{M}\p{N}_]+)*/uy },
]
const THINGS = new Set(['flowchart', 'step', 'link', 'area'])

/** The words of a line that mean something to it, for their colour in an editor; the parser reads them itself. */
const LOOKS = new Set(['at', 'size', 'color', 'colour', 'dotted', 'thick', 'straight', 'curved', 'plain'])

/** ShellNote's own code as tokens: put together again, they are the text. */
export function lexOwn(src: string): Token[] {
  const tokens: Token[] = []
  const breaks = /\r\n?|\n/gu
  for (let at = 0, line = 1; ; line++) {
    breaks.lastIndex = at
    const found = breaks.exec(src)
    const text = src.slice(at, found ? found.index : src.length)
    const push = (kind: Token['kind'], piece: string, col: number): void => {
      if (piece !== '') tokens.push({ kind, text: piece, at: at + col, line, col })
    }
    let col = 0
    /** The line's first word, which says what it is, and how many words came before this one. */
    let thing: string | undefined
    let count = 0
    const comment = /^\s*#/u.test(text)
    while (col < text.length) {
      const [kind, piece] = comment && /\S/u.test(text[col]!) ? (['comment', text.slice(col)] as const) : next(text, col)
      if (kind === 'space' || kind === 'comment') push(kind, piece, col)
      else {
        const word = kind === 'name' ? piece : undefined
        if (count === 0) thing = word
        // A step's name and a link's two are names whatever they say: step box "A box".
        const named = (thing === 'step' && count === 1) || (thing === 'link' && (count === 1 || count === 3))
        const said: Token['kind'] =
          count === 0 && word !== undefined && THINGS.has(word) ? 'keyword'
          : named && (kind === 'name' || (kind === 'number' && StepName.safeParse(piece).success)) ? 'name'
          : word === undefined ? kind
          : thing === 'flowchart' && Object.hasOwn(FLOWS, word) ? 'flow'
          : LOOKS.has(word) || Object.hasOwn(SHAPE_WORDS, word) || Color.safeParse(word).success ? 'look'
          : 'bad'
        push(said, piece, col)
        count++
      }
      col += piece.length
    }
    if (!found) return tokens
    tokens.push({ kind: 'newline', text: found[0], at: found.index, line, col: found.index - at })
    at = found.index + found[0].length
  }
}

/** The piece of a line that begins at `col`: up to the next space when no rule knows it. */
function next(text: string, col: number): readonly [Token['kind'], string] {
  for (const { kind, pattern } of PIECES) {
    pattern.lastIndex = col
    const found = pattern.exec(text)?.[0]
    if (found !== undefined) return [kind, found]
  }
  return ['bad', /^[^\s"]+|^"/u.exec(text.slice(col, col + 200))![0]]
}

/** A line read: what it says, and where each part of it stands. */
export type OwnLine = Span & { line: number } & (
    | { kind: 'head'; flow: Flow }
    | { kind: 'step'; node: CodeNode }
    | { kind: 'link'; link: CodeLink; both?: true; ends: [Span, Span] }
    | { kind: 'area'; area: CodeArea }
  )

class Wrong extends Error {
  constructor(
    readonly why: string,
    readonly span: Span,
  ) {
    super(why)
  }
}

const HOW: Readonly<Record<string, string>> = {
  flowchart: 'flowchart down, or right, up, left',
  step: 'step A "Words" box at 20,10 size 40x16 color blue',
  link: 'link A -> B "Words" dotted curved',
  area: 'area "Page 1" at 0,0 size 210x297',
}

function readLine(tokens: readonly Token[]): OwnLine {
  const [first] = tokens as [Token]
  const last = tokens.at(-1)!
  const span = { from: first.at, to: last.at + last.text.length }
  const of = (token: Token | undefined): Span => (token ? { from: token.at, to: token.at + token.text.length } : span)
  const thing = first.text
  if (first.kind !== 'keyword') throw new Wrong(`a line begins with flowchart, step, link or area, not "${thing.slice(0, 20)}"`, of(first))
  let i = 1
  const wrong = (why: string, at: Token | undefined = tokens[i]): never => {
    throw new Wrong(`${why}: ${HOW[thing]}`, of(at))
  }
  const name = (): string => {
    const token = tokens[i]
    if (token?.kind !== 'name' || !StepName.safeParse(token.text).success) return wrong(token ? `"${token.text.slice(0, 20)}" is no name for a step` : 'a step has a name')
    i++
    return token.text
  }
  const words = (): string | undefined => {
    const token = tokens[i]
    if (token?.kind !== 'words') return undefined
    if (token.text.length < 2 || !token.text.endsWith('"') || (/"+$/u.exec(token.text.slice(1))![0].length % 2 === 0)) return wrong('the quote is not closed', token)
    i++
    return token.text.slice(1, -1).replace(/""/gu, '"').replace(/\s+/gu, ' ').trim()
  }
  const pair = (mark: 'x' | ',', what: string): [number, number] => {
    i++
    const token = tokens[i]
    const [a, b] = (token?.kind === 'number' ? token.text : '').split(mark).map((part) => Math.round(Number(part.trim()) * 100))
    if (a === undefined || b === undefined || Number.isNaN(a) || Number.isNaN(b)) return wrong(`${what} is two numbers in millimetres`)
    if (Math.max(Math.abs(a), Math.abs(b)) > FAR * 100) return wrong(`${what} is at most ${FAR} millimetres`)
    i++
    return [a, b]
  }
  const once = new Set<string>()
  const option = (called: string): void => {
    if (once.has(called)) wrong(`${called} is said twice`)
    once.add(called)
  }
  const place = (): { at?: Point; size?: { w: number; h: number } } | undefined => {
    const word = tokens[i]?.text
    if (word === 'at') {
      option('at')
      const [x, y] = pair(',', 'a place')
      return { at: { x, y } }
    }
    if (word === 'size') {
      option('size')
      const [w, h] = pair('x', 'a size')
      if (w < 100 || h < 100) return wrong('a size is at least 1 millimetre each way', tokens[i - 1])
      return { size: { w, h } }
    }
    return undefined
  }
  const line = first.line

  if (thing === 'flowchart') {
    const flow = tokens[1]?.kind === 'flow' ? FLOWS[tokens[1].text]! : tokens[1] ? wrong('a flowchart runs down, right, up or left') : 'down'
    i = 2
    if (tokens[2]) wrong('nothing follows the way it runs')
    return { kind: 'head', flow, line, ...span }
  }
  if (thing === 'step') {
    const key = name()
    const node: CodeNode = { key, shape: 'box', md: words() ?? key }
    while (tokens[i]) {
      const { text } = tokens[i]!
      const placed = place()
      if (placed) Object.assign(node, placed)
      else if (text === 'color' || text === 'colour') {
        option('color')
        i++
        const color = AnyColor.safeParse(tokens[i]?.text.toLowerCase())
        node.color = color.success ? color.data : wrong(`a colour is ${Color.options.join(', ')}, or a code such as #e0563a`)
        i++
      } else if (tokens[i]!.kind === 'look' && Object.hasOwn(SHAPE_WORDS, text)) {
        option('a shape')
        node.shape = SHAPE_WORDS[text]!
        i++
      } else wrong(tokens[i]!.kind === 'words' ? "a step's words come after its name" : `"${text.slice(0, 20)}" means nothing on a step`)
    }
    return { kind: 'step', node, line, ...span }
  }
  if (thing === 'link') {
    const from = name()
    const arrow = tokens[i]
    if (arrow?.kind !== 'arrow') wrong('an arrow comes between two steps, -> or --')
    i++
    const to = name()
    if (from === to) wrong('a step does not lead to itself', tokens[i - 1])
    const label = words()
    const link: CodeLink = { from, to, ...(label ? { label: label.slice(0, MAX_LABEL).trim() } : {}), ...(arrow!.text.endsWith('>') ? {} : { head: 'none' as const }) }
    for (; tokens[i]; i++) {
      const { text, kind } = tokens[i]!
      if (text === 'dotted' || text === 'thick') {
        option('dotted or thick')
        link.line = text
      } else if (text === 'curved' || text === 'straight') {
        option('curved or straight')
        link.path = text
      } else wrong(kind === 'words' ? "a link's words come after its steps" : `"${text.slice(0, 20)}" means nothing on a link`)
    }
    return { kind: 'link', link, ...(arrow!.text === '<->' ? { both: true as const } : {}), ends: [of(tokens[1]), of(tokens[3])], line, ...span }
  }
  const called = words()
  if (called === undefined) wrong('an area has a name in quotes')
  let box: { at?: Point; size?: { w: number; h: number } } = {}
  while (tokens[i]) box = { ...box, ...(place() ?? wrong(`"${tokens[i]!.text.slice(0, 20)}" means nothing on an area`)) }
  if (!box.at || !box.size) return wrong('an area says where it is and its size', first)
  return { kind: 'area', area: { name: called!.slice(0, MAX_AREA_NAME).trim(), ...box.at, ...box.size }, line, ...span }
}

export interface OwnReading {
  chart: CodeChart
  problems: Problem[]
  lines: OwnLine[]
  comments: boolean
}

/** Read ShellNote's own code. The chart is whole only when there are no problems, as Mermaid's is (mean.ts). */
export function readOwn(src: string, most = 500): OwnReading {
  const lines: OwnLine[] = []
  const problems: Problem[] = []
  /** Steps whose own line does not read. */
  const broken = new Set<string>()
  let comments = false
  let tokens: Token[] = []
  const finish = (): void => {
    if (tokens.length === 0) return
    try {
      lines.push(readLine(tokens))
    } catch (error) {
      if (!(error instanceof Wrong)) throw error
      problems.push({ ...error.span, line: tokens[0]!.line, why: error.why })
      if (tokens[0]!.text === 'step' && tokens[1]?.kind === 'name') broken.add(tokens[1].text)
    }
    tokens = []
  }
  for (const token of lexOwn(src)) {
    if (token.kind === 'newline') finish()
    else if (token.kind === 'comment') comments = true
    else if (token.kind !== 'space') tokens.push(token)
  }
  finish()

  let flow: Flow = 'down'
  const nodes = new Map<string, CodeNode>()
  const links: CodeLink[] = []
  const areas: CodeArea[] = []
  const out = new Map<string, Set<string>>()
  for (const each of lines) {
    if (each.kind === 'head') flow = each.flow
    else if (each.kind === 'area') areas.push(each.area)
    else if (each.kind === 'step') {
      if (nodes.has(each.node.key)) problems.push({ from: each.from, to: each.to, line: each.line, why: `there is a step ${each.node.key} already: give this one another name` })
      else nodes.set(each.node.key, each.node)
      if (nodes.size === most + 1) problems.push({ from: each.from, to: each.to, line: each.line, why: `A flowchart is read into at most ${most} steps. Draw it as several flowcharts.`, whole: true })
    }
  }
  // Links after every step, so that a link may come before the steps it joins.
  const join = (link: CodeLink, each: OwnLine): void => {
    const to = out.get(link.from) ?? new Set<string>()
    out.set(link.from, to)
    if (to.has(link.to)) problems.push({ from: each.from, to: each.to, line: each.line, why: `${link.from} leads to ${link.to} already: one link for each two steps, each way` })
    else if (to.size === MAX_LINKS) problems.push({ from: each.from, to: each.to, line: each.line, why: `${link.from} leads to ${MAX_LINKS} steps already, the most a step does` })
    else {
      to.add(link.to)
      links.push(link)
    }
  }
  for (const each of lines) {
    if (each.kind !== 'link') continue
    const missing = [each.link.from, each.link.to].findIndex((key) => !nodes.has(key))
    if (missing >= 0) {
      const key = missing === 0 ? each.link.from : each.link.to
      // A step whose own line does not read is said there already.
      if (!broken.has(key)) problems.push({ ...each.ends[missing]!, line: each.line, why: `there is no step ${key}: write step ${key} on a line of its own` })
      continue
    }
    join(each.link, each)
    if (each.both) join({ ...each.link, from: each.link.to, to: each.link.from }, each)
  }
  problems.sort((a, b) => a.from - b.from)
  return { chart: { flow, nodes: [...nodes.values()], links, areas, whole: true }, problems, lines, comments }
}

// ----- written ----------------------------------------------------------------

const quoted = (words: string): string => `"${lineOf(words).replace(/"/gu, '""')}"`
const mm = (value: number): string => String(value / 100)

export const ownHead = (flow: Flow): string => `flowchart ${flow}`
/** A step's line: what it says of its place and size is what `node` gives. */
export const ownStep = ({ key, shape, md, at, size, color }: CodeNode): string =>
  `step ${key} ${quoted(md)} ${shape}${at ? ` at ${mm(at.x)},${mm(at.y)}` : ''}${size ? ` size ${mm(size.w)}x${mm(size.h)}` : ''}${color === undefined ? '' : ` color ${color}`}`
export const ownLink = ({ from, to, label, line, head, path }: CodeLink): string =>
  `link ${from} ${head === 'none' ? '--' : '->'} ${to}${label === undefined ? '' : ` ${quoted(label)}`}${line === undefined ? '' : ` ${line}`}${path === undefined ? '' : ` ${path}`}`
export const ownArea = ({ name, x, y, w, h }: CodeArea): string => `area ${quoted(name)} at ${mm(x)},${mm(y)} size ${mm(w)}x${mm(h)}`

/** A chart in ShellNote's own code: its steps, then its links, then its areas, a line each. */
export function writeOwn({ flow, nodes, links, areas = [] }: CodeChart): string {
  return [ownHead(flow), ...nodes.map(ownStep), ...links.map(ownLink), ...areas.map(ownArea)].join('\n')
}
