// The first phase of reading a flowchart's code: Mermaid cut into tokens, each a piece of the text with where it
// stands. Every character of the text is in exactly one token, in order, so an editor can colour the code by them, and
// a mistake can be shown just where it is. Nothing is refused here: what no rule knows is a token of its own (`bad`),
// and the parser says what was expected in its place.
//
// Mermaid is read line by line, since a statement ends where its line does; inside a line, what a piece means depends on
// what came before it: a step's brackets hold words, whatever is in them, and `--` begins words when an arrow ends them
// further on. The text is walked once, and each search ahead ends the walk or is remembered, so that no text, however
// strange, takes longer than its length asks.
import type { NodeShape } from '../../schema/doc.js'
import { BRACKETS, BY_BRACKET } from '../shape.js'

export type TokenKind =
  | 'space'
  | 'newline'
  /** A line that begins with %%. */
  | 'comment'
  /** What wraps a flowchart: a code fence, front matter. */
  | 'wrap'
  /** flowchart, graph, subgraph, end, direction, style, click and the like. */
  | 'keyword'
  /** The way it runs: TD, LR. */
  | 'flow'
  /** What follows a keyword on its line. */
  | 'rest'
  | 'name'
  /** A step's brackets, and the words between them, in quotes or not. */
  | 'open'
  | 'words'
  | 'close'
  /** Mermaid's longer form of a shape, @{ shape: diamond, label: "Passed?" }. */
  | 'detail'
  /** A class named after a step, :::warm. */
  | 'class'
  /** A link, whole (-->) or one end of it when its words are in the middle (-- and -->). */
  | 'arrow'
  | 'bar'
  /** A link's words. */
  | 'label'
  | 'and'
  | 'semi'
  /** In ShellNote's own code (own.ts): a place or a size, a colour by its code, and what a step or a link looks like. */
  | 'number'
  | 'color'
  | 'look'
  | 'bad'

export interface Token {
  kind: TokenKind
  text: string
  /** Where it begins in the whole text. */
  at: number
  /** Its line, counted from 1, and how many characters of the line come before it. */
  line: number
  col: number
}

const FENCE = /^\s*```/u
/** What a flowchart begins with; a step may be called so as well: Graph[Draw it]. */
const HEAD = /(?:flowchart|graph)(?:-elk)?(?=\s*(?:;|$)|\s+[\p{L}\p{N}_%])/iuy
const FLOW = /(?:TB|TD|BT|RL|LR)\b/iuy
/** Not when a link or an & follows: there it is a step called so, style --> B. */
const KEYWORD = /(?:subgraph|direction|classDef|class|style|linkStyle|click|accTitle|accDescr)(?=[\s:;]|$)(?!\s*(?:<?--|<?==|<?-\.|->|~~~|&|[ox](?:--|==|-\.)))/uy
const END = /end(?=\s*(?:;|$))/uy
/** A step's name: letters, digits and _, in any script, joined by a hyphen or a dot (step-1), never two (A-->B). */
const NAME = /[\p{L}\p{M}\p{N}_]+(?:[-.][\p{L}\p{M}\p{N}_]+)*/uy
const CLASS = /:::[\w-]+/uy
const SPACE = /\s+/uy
/** A link in one piece, its first end only where one may be: after a step. */
const PLAIN = /(?:-{2,}|={2,}|-\.+-|-(?=>))(?:>|[ox](?=\s|\||$))?/uy
const PLAIN_BACK = /(?:<|[ox](?=[-=]))(?:-{2,}|={2,}|-\.+-|-(?=>))(?:>|[ox](?=\s|\||$))?/uy
const HIDDEN = /~{3,}/uy
/** The end of a link whose words are in its middle. */
const LINK_END = /(?:-{2,}|\.-+|={2,})(?:>|[ox](?=\s|$))?/uy
/** The beginning of one: two dashes, a dash and a dot, or two =, and then neither more of an arrow nor its end. */
const LINK_START = /<?(?:--|-\.|==)(?![-=.>|]|[ox](?:\s|\||$))/uy
const CLOSES: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' }

/** What may come after a step: its line's end, another step, a class, a link. */
const AFTER_STEP = /\s*(?:$|[;&|]|:::|[ox<]?(?:--|==|-\.)|->|~~~|%%)/uy
/** How far on from the first closing bracket a better one is looked for, so that a long line costs its length. */
const FARTHEST = 400

/**
 * The bracket that closes a step's words, which may hold brackets themselves, Force (F): the first that no bracket
 * within the words is the pair of and that something which can follow a step comes after; else the first without a
 * pair, the first followed so, or the first there is.
 */
function closing(line: string, from: number, closers: readonly string[]): { at: number; close: string } | undefined {
  const longest = [...closers].sort((a, b) => b.length - a.length)
  const inside: string[] = []
  let followed: { at: number; close: string } | undefined
  let alone: { at: number; close: string } | undefined
  let first: { at: number; close: string } | undefined
  for (let i = from; i < line.length && (first === undefined || i < first.at + FARTHEST); i++) {
    const close = longest.find((each) => line.startsWith(each, i))
    if (close !== undefined) {
      AFTER_STEP.lastIndex = i + close.length
      const ends = AFTER_STEP.test(line)
      if (ends && inside.length === 0) return { at: i, close }
      first ??= { at: i, close }
      if (ends) followed ??= { at: i, close }
      if (inside.length === 0) alone ??= { at: i, close }
    }
    const char = line[i]!
    if (CLOSES[char] !== undefined) inside.push(CLOSES[char])
    else if (char === inside.at(-1)) inside.pop()
  }
  return alone ?? followed ?? first
}

/** The shapes that open with a bracket, and how each closes: [/words/] and [/words\] open alike. */
export const closersOf = (open: string): { shape: NodeShape; close: string }[] => BY_BRACKET.filter((shape) => BRACKETS[shape][0] === open).map((shape) => ({ shape, close: BRACKETS[shape][1] }))

/** A flowchart's code as tokens: put together again, they are the text. */
export function lexFlowchart(src: string): Token[] {
  const tokens: Token[] = []
  let lineAt = 0
  let lineNo = 1
  /** Whether the first line that says something has been read, and whether front matter is open. */
  let begun = false
  let front: 'no' | 'open' | 'done' = 'no'

  const push = (kind: TokenKind, text: string, col: number): void => {
    if (text !== '') tokens.push({ kind, text, at: lineAt + col, line: lineNo, col })
  }

  const readLine = (line: string): void => {
    let col = 0
    const match = (pattern: RegExp): string | undefined => {
      pattern.lastIndex = col
      return pattern.exec(line)?.[0]
    }
    const take = (kind: TokenKind, text: string): void => {
      push(kind, text, col)
      col += text.length
    }
    const space = (): void => {
      const found = match(SPACE)
      if (found !== undefined) take('space', found)
    }
    const whole = (kind: TokenKind): void => {
      space()
      const end = line.trimEnd().length
      take(kind, line.slice(col, end))
      space()
    }

    if (FENCE.test(line)) return whole('wrap')
    const bare = line.trim()
    if (front === 'no') front = bare === '---' ? 'open' : 'done'
    else if (front === 'open') {
      if (bare === '---') front = 'done'
      return whole('wrap')
    }
    if (front === 'open') return whole('wrap')
    if (bare === '') return space()
    if (bare.startsWith('%%')) return whole('comment')

    space()
    if (!begun) {
      begun = true
      const head = match(HEAD)
      if (head !== undefined) {
        take('keyword', head)
        space()
        const flow = match(FLOW)
        if (flow !== undefined) take('flow', flow)
      }
    }

    /** Whether what came last is a step, so that a link may follow: `o--o` is a link there, and a step's name elsewhere. */
    let step = false
    /** Whether a statement begins here: only there is a keyword one. */
    let fresh = true
    /** The kinds of line that end no link in what is left of this statement: not looked for twice. */
    const endless = new Set<string>()
    /** Where the statement ends: at its `;`, looked for only when a link's words are. */
    let stop = -1

    /** A link's words in its middle, and its end: where the end begins, or none. */
    const middle = (from: number, end: string): number | undefined => {
      if (endless.has(end)) return undefined
      if (stop < col) {
        const semi = line.indexOf(';', col)
        stop = semi < 0 ? line.length : semi
      }
      let i = from
      let until = stop
      const quote = line[from] === '"' ? line.indexOf('"', from + 1) : -1
      if (quote > 0) {
        i = quote
        if (quote > stop) until = line.includes(';', quote) ? line.indexOf(';', quote) : line.length
      }
      const found = line.indexOf(end, i + 1)
      if (found >= 0 && found < until) return found
      endless.add(end)
      return undefined
    }

    while (col < line.length) {
      space()
      if (col >= line.length) break
      if (line[col] === ';') {
        take('semi', ';')
        step = false
        fresh = true
        endless.clear()
        continue
      }
      if (fresh) {
        fresh = false
        const word = match(END) ?? match(KEYWORD)
        if (word !== undefined) {
          take('keyword', word)
          space()
          let end = col
          for (let quoted = false; end < line.length && (quoted || line[end] !== ';'); end++) if (line[end] === '"') quoted = !quoted
          const said = line.slice(col, end)
          take('rest', said.trimEnd())
          continue
        }
      }
      if (line.startsWith('%%', col)) {
        take('bad', line.slice(col).trimEnd())
        continue
      }
      if (line[col] === '&') {
        take('and', '&')
        step = false
        continue
      }
      if (line[col] === '|') {
        take('bar', '|')
        space()
        const quote = line[col] === '"' ? line.indexOf('"', col + 1) : -1
        const end = line.indexOf('|', quote > 0 ? quote : col)
        take('label', line.slice(col, end < 0 ? line.length : end).trimEnd())
        space()
        if (end >= 0) take('bar', '|')
        // An arrow's end after its words, A --|yes|> B: a slip small models make.
        if (line[col] === '>') take('arrow', '>')
        continue
      }
      const start = match(LINK_START)
      if (start !== undefined) {
        let from = col + start.length
        while (from < line.length && /\s/u.test(line[from]!)) from++
        const end = from < line.length && !/[-=.>|]/u.test(line[from]!) ? middle(from, start.endsWith('.') ? '.-' : start.slice(-2)) : undefined
        if (end !== undefined) {
          take('arrow', start)
          space()
          take('label', line.slice(col, end).trimEnd())
          space()
          take('arrow', match(LINK_END)!)
          step = false
          continue
        }
      }
      const link = match(HIDDEN) ?? (step ? match(PLAIN_BACK) : line[col] === '<' ? match(PLAIN_BACK) : undefined) ?? match(PLAIN)
      if (link !== undefined) {
        take('arrow', link)
        step = false
        continue
      }
      const name = match(NAME)
      if (name === undefined) {
        // Up to the next space, so that what is wrong is shown as one thing.
        take('bad', /^[^\s;]+/u.exec(line.slice(col))?.[0] ?? line[col]!)
        continue
      }
      take('name', name)
      step = true
      if (line.startsWith('@{', col)) {
        let end = col + 2
        for (let quoted = false; end < line.length && (quoted || line[end] !== '}'); end++) if (line[end] === '"') quoted = !quoted
        take('detail', line.slice(col, end + 1))
      } else {
        const open = BY_BRACKET.map((shape) => BRACKETS[shape][0]).find((bracket) => line.startsWith(bracket, col))
        if (open !== undefined) {
          take('open', open)
          space()
          const closers = closersOf(open).map((each) => each.close)
          const quote = line[col] === '"' ? line.indexOf('"', col + 1) : -1
          if (line[col] === '"' && quote > 0) {
            take('words', line.slice(col, quote + 1))
            space()
            const close = [...closers].sort((a, b) => b.length - a.length).find((each) => line.startsWith(each, col))
            if (close !== undefined) take('close', close)
          } else {
            const end = line[col] === '"' ? undefined : closing(line, col, closers)
            const words = line.slice(col, end?.at ?? line.length)
            take('words', words.trimEnd())
            space()
            if (end) take('close', end.close)
          }
        }
      }
      const styled = match(CLASS)
      if (styled !== undefined) take('class', styled)
    }
  }

  const breaks = /\r\n?|\n/gu
  for (let at = 0; ; ) {
    breaks.lastIndex = at
    const found = breaks.exec(src)
    const end = found ? found.index : src.length
    lineAt = at
    readLine(src.slice(at, end))
    if (!found) break
    tokens.push({ kind: 'newline', text: found[0], at: end, line: lineNo, col: end - at })
    at = end + found[0].length
    lineNo++
  }
  return tokens
}
