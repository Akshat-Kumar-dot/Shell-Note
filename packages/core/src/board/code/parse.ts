// The second phase of reading a flowchart's code: the tokens made into a tree of statements, each step and each link
// with where it stands in the text. A statement that does not read becomes a problem, with its place and what was
// expected there, and the parser goes on at the next one, so that one wrong line never spoils the rest.
import type { NodeShape } from '../../schema/doc.js'
import { SHAPE_WORDS } from '../shape.js'
import { closersOf, lexFlowchart, type Token } from './lex.js'

/** A piece of the text: from its first character to after its last. */
export interface Span {
  from: number
  to: number
}

/** What does not read: where, on which line, and why, in words. */
export interface Problem extends Span {
  line: number
  why: string
  /** `why` is a whole sentence of its own, not what is wrong with one line. */
  whole?: true
}

/** A step where the code names it, with its shape and words when they are given there. */
export interface StepRef extends Span {
  key: string
  line: number
  shape?: NodeShape
  /** Its words as they are written, without their quotes; `quoted` when they stood in quotes. */
  words?: string
  quoted?: true
  /** A class is named after it, :::warm. */
  styled?: true
}

/** A link between two groups of steps. */
export interface LinkRef extends Span {
  label?: string
  line?: 'dotted' | 'thick'
  /** It has no arrow at either end. */
  headless?: true
  /** It points both ways, A <--> B, or backwards, A <-- B. */
  both?: true
  back?: true
  /** It is drawn hidden, ~~~, and joins nothing. */
  hidden?: true
  /** An end is round or crossed, which a board draws as an arrow. */
  ends?: true
}

export type Statement = Span & { line: number } & (
    | { kind: 'head'; flow: string }
    /** Steps joined by links: A --> B & C --> D is three groups and two links. */
    | { kind: 'chain'; groups: StepRef[][]; links: LinkRef[] }
    | { kind: 'group' | 'style' | 'click' | 'other' }
  )

export interface Tree {
  statements: Statement[]
  problems: Problem[]
  /** Whether it has lines that are comments. */
  comments: boolean
  /** Its first line that says something: what kind of diagram it is. */
  first?: Span & { line: number }
}

const KINDS: Readonly<Record<string, 'group' | 'style' | 'click'>> = { subgraph: 'group', classDef: 'style', class: 'style', style: 'style', linkStyle: 'style', click: 'click' }

/** A mistake found while a statement is read, caught by the statement. */
class Wrong extends Error {
  constructor(
    readonly why: string,
    readonly span: Span,
  ) {
    super(why)
  }
}

/** A step's words and shape in Mermaid's longer form, @{ shape: diamond, label: "Passed?" }. */
function detailOf(text: string): Pick<StepRef, 'shape' | 'words' | 'quoted'> {
  const inside = text.slice(2, -1)
  const named = /\bshape\s*:\s*"?([\w-]+)"?/u.exec(inside)?.[1]?.toLowerCase()
  const label = /\blabel\s*:\s*(?:"([^"]*)"|([^,]+))/u.exec(inside)
  const words = label?.[1] ?? label?.[2]
  return { shape: (named !== undefined && Object.hasOwn(SHAPE_WORDS, named) ? SHAPE_WORDS[named] : undefined) ?? 'box', ...(words === undefined ? {} : { words }), ...(label?.[1] === undefined ? {} : { quoted: true }) }
}

/** What a link's arrow says: its first piece, and its last when its words are in the middle. */
function linkOf(first: string, last: string | undefined): Omit<LinkRef, 'from' | 'to' | 'label'> {
  if (first.startsWith('~')) return { hidden: true }
  const back = /^[<ox]/u.exec(first)?.[0]
  const tip = /[>ox]$/u.exec(last ?? first.slice(back?.length ?? 0))?.[0]
  const body = first.slice(back?.length ?? 0)
  return {
    ...(body.startsWith('=') ? { line: 'thick' as const } : body.startsWith('-.') ? { line: 'dotted' as const } : {}),
    ...(tip === undefined && back !== '<' ? { headless: true as const } : {}),
    ...(back !== undefined && tip !== undefined ? { both: true as const } : {}),
    ...(back === '<' && tip === undefined ? { back: true as const } : {}),
    ...(tip === 'o' || tip === 'x' || back === 'o' || back === 'x' ? { ends: true as const } : {}),
  }
}

/** A link, then a step's name, and a bracket opened right after it. */
const LINKED_ON = /(?:--|==|-\.|->|~~~|&).*[\p{L}\p{M}\p{N}_]$/su
const PAIRS: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' }

/**
 * Whether words not in quotes run on into the next step, A[One --> B[Two]: a link in them, and a step after it whose
 * bracket nothing in them closes, since the one that would has been taken as theirs.
 */
function runsOn(words: string): boolean {
  if (words.startsWith('"')) return false
  const open: { at: number; close: string }[] = []
  for (let i = 0; i < words.length; i++) {
    const close = PAIRS[words[i]!]
    if (close !== undefined) open.push({ at: i, close })
    else if (words[i] === open.at(-1)?.close) open.pop()
  }
  return open.some(({ at }) => LINKED_ON.test(words.slice(0, at)))
}

const unquoted = (words: string): { words: string; quoted?: true } => (words.length > 1 && words.startsWith('"') && words.endsWith('"') ? { words: words.slice(1, -1), quoted: true } : { words })

/** One statement of steps and links, from its tokens without their spaces. `end`: where the statement ends in the text. */
function chain(src: string, tokens: readonly Token[], end: number): { groups: StepRef[][]; links: LinkRef[] } {
  let i = 0
  const here = (): Span => {
    const token = tokens[i]
    return token ? { from: token.at, to: token.at + token.text.length } : { from: end, to: end }
  }
  /** The text from here on, as a mistake quotes it. */
  const rest = (): string => src.slice(here().from, end).trimEnd().slice(0, 12)
  const wrong = (why: string, span: Span = here()): never => {
    throw new Wrong(why, span)
  }

  const step = (): StepRef => {
    const name = tokens[i]
    if (name?.kind !== 'name') return wrong(name === undefined ? 'a link leads nowhere' : name.kind === 'bad' && name.text.startsWith('%%') ? 'a comment goes on a line of its own' : `a step's name was expected at "${rest()}"`, name === undefined && i > 0 ? { from: tokens[i - 1]!.at, to: end } : undefined)
    i++
    const ref: StepRef = { key: name.text, line: name.line, from: name.at, to: name.at + name.text.length }
    const grow = (token: Token): void => void (ref.to = token.at + token.text.length)
    const next = tokens[i]
    if (next?.kind === 'detail') {
      if (!next.text.endsWith('}')) return wrong(`the { after ${ref.key} is not closed`)
      Object.assign(ref, detailOf(next.text))
      grow(next)
      i++
    } else if (next?.kind === 'open') {
      const closers = closersOf(next.text)
      i++
      const words = tokens[i]?.kind === 'words' ? tokens[i++]! : undefined
      const close = tokens[i]
      const whole = { from: ref.from, to: words ? words.at + words.text.length : next.at + next.text.length }
      const quote = words?.text.startsWith('"') ?? false
      if (quote && (words!.text.length < 2 || !words!.text.endsWith('"'))) return wrong(`the quote in ${ref.key}'s words is not closed`, whole)
      if (close?.kind !== 'close' || (words && runsOn(words.text))) return wrong(`${ref.key}${next.text}${quote ? '"…"' : '…'} is not closed with ${closers.map((each) => each.close).join(' or ')}`, whole)
      ref.shape = closers.find((each) => each.close === close.text)!.shape
      if (words) Object.assign(ref, unquoted(words.text))
      grow(close)
      i++
    }
    if (tokens[i]?.kind === 'class') {
      ref.styled = true
      grow(tokens[i]!)
      i++
    }
    return ref
  }

  const group = (): StepRef[] => {
    const steps = [step()]
    while (tokens[i]?.kind === 'and') {
      i++
      steps.push(step())
    }
    return steps
  }

  /** The words between two bars, |yes|. */
  const barred = (): string => {
    const open = here()
    i++
    const label = tokens[i]?.kind === 'label' ? tokens[i++]!.text : ''
    if (tokens[i]?.kind !== 'bar') return wrong("the | before a link's words is not closed with another", { from: open.from, to: end })
    i++
    return unquoted(label).words
  }

  const groups = [group()]
  const links: LinkRef[] = []
  while (i < tokens.length) {
    const first = tokens[i]!
    const before = links.at(-1)
    if (first.kind === 'bar' && before && before.label === undefined && !before.hidden) {
      // A link's words after the step it leads to, A --> B |yes|: a slip small models make.
      const label = barred()
      if (label.trim() !== '') before.label = label
      if (i >= tokens.length) break
      continue
    }
    if (first.kind !== 'arrow') return wrong(first.kind === 'bad' && first.text.startsWith('%%') ? 'a comment goes on a line of its own' : `a link was expected at "${rest()}"`)
    i++
    let label: string | undefined
    let last: string | undefined
    if (tokens[i]?.kind === 'label') {
      label = unquoted(tokens[i]!.text).words
      last = tokens[i + 1]!.text
      i += 2
    }
    if (tokens[i]?.kind === 'bar') {
      const said = barred()
      if (label === undefined) label = said
      // A --|yes|> B: its arrow after its words.
      if (tokens[i]?.kind === 'arrow' && tokens[i]!.text === '>') last = tokens[i++]!.text
    }
    const link: LinkRef = { from: first.at, to: tokens[i - 1]!.at + tokens[i - 1]!.text.length, ...linkOf(first.text, last) }
    if (label !== undefined && label.trim() !== '') link.label = label
    links.push(link)
    groups.push(group())
  }
  return { groups, links }
}

/** A flowchart's code as a tree, with what does not read. */
export function parseFlowchart(src: string): Tree {
  const tree: Tree = { statements: [], problems: [], comments: false }
  let tokens: Token[] = []
  /** The statement read so far, whole. */
  const finish = (): void => {
    const [first] = tokens
    if (!first) return
    const last = tokens.at(-1)!
    const span = { from: first.at, to: last.at + last.text.length, line: first.line }
    if (first.kind === 'keyword') {
      if (/^(?:flowchart|graph)/iu.test(first.text)) {
        const flow = tokens[1]?.kind === 'flow' ? tokens[1] : undefined
        const end = flow ?? first
        tree.statements.push({ kind: 'head', flow: (flow?.text ?? 'TD').toUpperCase(), from: first.at, to: end.at + end.text.length, line: first.line })
        tokens = tokens.slice(flow ? 2 : 1)
        // A first line that goes on without a ; is read on: graph TD A --> B.
        return finish()
      }
      tree.statements.push({ kind: KINDS[first.text] ?? 'other', ...span })
    } else {
      try {
        tree.statements.push({ kind: 'chain', ...chain(src, tokens, span.to), ...span })
      } catch (error) {
        if (!(error instanceof Wrong)) throw error
        tree.problems.push({ ...error.span, line: first.line, why: error.why })
      }
    }
    tokens = []
  }
  for (const token of lexFlowchart(src)) {
    if (token.kind === 'newline' || token.kind === 'semi') finish()
    else if (token.kind === 'comment') tree.comments = true
    else if (token.kind !== 'space' && token.kind !== 'wrap') {
      tokens.push(token)
      if (!tree.first) tree.first = { from: token.at, to: token.at, line: token.line }
      if (tree.first.line === token.line) tree.first.to = token.at + token.text.length
    }
  }
  finish()
  return tree
}
