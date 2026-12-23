// The second phase of reading a flowchart's code: the tree of its statements, and each mistake with its place and what
// was expected there, the lines round it read all the same.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { parseFlowchart, type LinkRef, type Problem, type Statement } from '../../../src/board/code/parse.js'

const statements = (src: string): Statement[] => parseFlowchart(src).statements
type Chain = Extract<Statement, { kind: 'chain' }>
const chain = (src: string): Chain => {
  const found = parseFlowchart(src)
  expect(found.problems, src).toEqual([])
  return found.statements.find((each): each is Chain => each.kind === 'chain')!
}
/** A chain's groups as names: A>B,C>D. */
const shape = (src: string): string => chain(src).groups.map((group) => group.map((ref) => ref.key).join(',')).join('>')
/** What a link says, without where it stands. */
const link = (arrow: string): Partial<LinkRef> => {
  const said: Partial<LinkRef> = { ...chain(`A ${arrow} B`).links[0]! }
  delete said.from
  delete said.to
  return said
}
/** The first mistake: the text it marks, and why. */
const wrong = (src: string): { marks: string; why: string; line: number } => {
  const [first] = parseFlowchart(src).problems as [Problem]
  expect(first, src).toBeDefined()
  return { marks: src.slice(first.from, first.to), why: first.why, line: first.line }
}

describe('the tree of a flowchart', () => {
  it('has its heading, its chains, and the lines a board does not keep', () => {
    expect(statements('flowchart LR\nA --> B\nsubgraph One\nend\nstyle A fill:#fff\nclick A "x"\naccTitle: y').map((each) => each.kind)).toEqual(['head', 'chain', 'group', 'other', 'style', 'click', 'other'])
    expect(statements('graph lr')[0]).toMatchObject({ kind: 'head', flow: 'LR' })
    expect(statements('graph')[0]).toMatchObject({ kind: 'head', flow: 'TD' })
  })

  it('reads on after a heading on the same line', () => {
    expect(statements('graph TD; A-->B; B-->C').map((each) => each.kind)).toEqual(['head', 'chain', 'chain'])
    expect(shape('graph TD A --> B')).toBe('A>B')
  })

  it('joins groups of steps', () => {
    expect(shape('A')).toBe('A')
    expect(shape('A --> B --> C')).toBe('A>B>C')
    expect(shape('A & B --> C & D')).toBe('A,B>C,D')
    expect(shape('A-->B-->C')).toBe('A>B>C')
  })

  it('says where each statement, step and link stands', () => {
    const src = 'flowchart TD\n  A[one] -->|yes| B(two):::warm\n'
    const found = chain(src)
    expect(src.slice(found.from, found.to)).toBe('A[one] -->|yes| B(two):::warm')
    expect(found.groups.flat().map((ref) => src.slice(ref.from, ref.to))).toEqual(['A[one]', 'B(two):::warm'])
    expect(found.links.map((each) => src.slice(each.from, each.to))).toEqual(['-->|yes|'])
    expect(found.line).toBe(2)
  })

  it('gives each step its shape and words when it has them there', () => {
    const [plain, box, quoted, empty, long] = chain('A & B[a box] & C{"Really?"} & D[""] & E@{ shape: cyl, label: "Store" }').groups[0]!
    expect(plain).toEqual({ key: 'A', line: 1, from: 0, to: 1 })
    expect(box).toMatchObject({ shape: 'box', words: 'a box' })
    expect(quoted).toMatchObject({ shape: 'diamond', words: 'Really?', quoted: true })
    expect(empty).toMatchObject({ shape: 'box', words: '', quoted: true })
    expect(long).toMatchObject({ shape: 'cylinder', words: 'Store', quoted: true })
  })
})

describe('what a link says', () => {
  it('by its arrow', () => {
    expect(link('-->')).toEqual({})
    expect(link('---')).toEqual({ headless: true })
    expect(link('-.->')).toEqual({ line: 'dotted' })
    expect(link('-.-')).toEqual({ line: 'dotted', headless: true })
    expect(link('==>')).toEqual({ line: 'thick' })
    expect(link('===')).toEqual({ line: 'thick', headless: true })
    expect(link('<-->')).toEqual({ both: true })
    expect(link('<==>')).toEqual({ both: true, line: 'thick' })
    expect(link('<-.->')).toEqual({ both: true, line: 'dotted' })
    expect(link('<--')).toEqual({ back: true })
    expect(link('--o')).toEqual({ ends: true })
    expect(link('x--x')).toEqual({ both: true, ends: true })
    expect(link('~~~')).toEqual({ hidden: true })
  })

  it('by its words, between bars or in its middle', () => {
    expect(link('-->|yes|')).toEqual({ label: 'yes' })
    expect(link('-->|"yes | no"|')).toEqual({ label: 'yes | no' })
    expect(link('-- yes -->')).toEqual({ label: 'yes' })
    expect(link('-- yes ---')).toEqual({ label: 'yes', headless: true })
    expect(link('-. yes .->')).toEqual({ label: 'yes', line: 'dotted' })
    expect(link('== yes ==>')).toEqual({ label: 'yes', line: 'thick' })
    expect(link('<-- yes -->')).toEqual({ label: 'yes', both: true })
    expect(link('-->||')).toEqual({})
  })

  it('as a small model meant it', () => {
    expect(link('->')).toEqual({})
    expect(link('--')).toEqual({ headless: true })
    expect(link('--|7|')).toEqual({ label: '7', headless: true })
    expect(link('--|7|>')).toEqual({ label: '7' })
    expect(chain('A --> B |7|').links[0]).toMatchObject({ label: '7' })
    expect(chain('A --> B |7| --> C').links.map((each) => each.label)).toEqual(['7', undefined])
  })
})

describe('a mistake', () => {
  it('is marked where it is, with what was expected there', () => {
    expect(wrong('flowchart TD\nA -->')).toEqual({ marks: '-->', why: 'a link leads nowhere', line: 2 })
    expect(wrong('flowchart TD\n--> B')).toEqual({ marks: '-->', why: 'a step\'s name was expected at "--> B"', line: 2 })
    expect(wrong('A B')).toEqual({ marks: 'B', why: 'a link was expected at "B"', line: 1 })
    expect(wrong('A --> ?')).toEqual({ marks: '?', why: 'a step\'s name was expected at "?"', line: 1 })
    expect(wrong('A & --> B')).toMatchObject({ marks: '-->' })
    expect(wrong('A --> B %% why')).toEqual({ marks: '%% why', why: 'a comment goes on a line of its own', line: 1 })
  })

  it('of a bracket or a quote says which', () => {
    expect(wrong('A[open --> B')).toMatchObject({ marks: 'A[open --> B', why: 'A[… is not closed with ]' })
    // While its bracket is missing, a step must not take the next one's for its own.
    expect(wrong('A[One --> B[Two]')).toMatchObject({ marks: 'A[One --> B[Two', why: 'A[… is not closed with ]' })
    expect(wrong('A(One -->|yes| B(Two) --> C(Three)')).toMatchObject({ why: expect.stringContaining('A(… is not closed') })
    expect(wrong('A[One & B[Two]')).toMatchObject({ why: 'A[… is not closed with ]' })
    expect(wrong('A["open] --> B')).toMatchObject({ why: "the quote in A's words is not closed" })
    expect(wrong('A["words" --> B')).toMatchObject({ marks: 'A["words"', why: 'A["…" is not closed with ]' })
    expect(wrong('A[/open')).toMatchObject({ why: 'A[/… is not closed with /] or \\]' })
    expect(wrong('A@{ shape: box')).toMatchObject({ why: 'the { after A is not closed' })
    expect(wrong('A -->|yes B')).toMatchObject({ marks: '|yes B', why: "the | before a link's words is not closed with another" })
  })

  it('never spoils the lines round it, and each is said', () => {
    const { statements: read, problems } = parseFlowchart('flowchart TD\nA --> B\nC -->\nD[x\nE --> F; G H; I --> J')
    expect(read.filter((each) => each.kind === 'chain').map((each) => each.line)).toEqual([2, 5, 5])
    expect(problems.map((each) => each.line)).toEqual([3, 4, 5])
  })
})

describe('any text', () => {
  const piece = fc.constantFrom('A', 'B1', '[', ']', '(', ')', '{', '}', '|', '"', ' ', ' ', '\n', ';', '&', '-->', '--', '-.', '.->', '==>', '->', '<--', 'o--', ':::warm', '@{', '%%', 'end', 'subgraph', 'graph LR', '~~~', '?', '>')

  it('reads to a tree without a throw, every place inside the text and in order', () => {
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 40 }).map((all) => all.join('')), (src) => {
        const { statements: read, problems } = parseFlowchart(src)
        const inside = ({ from, to }: { from: number; to: number }): boolean => from >= 0 && from <= to && to <= src.length
        const lines = src.split('\n').length
        for (const each of read) {
          if (!inside(each) || each.line > lines) return false
          if (each.kind === 'chain' && (each.links.length !== each.groups.length - 1 || ![...each.links, ...each.groups.flat()].every((part) => inside(part) && part.from >= each.from && part.to <= each.to))) return false
        }
        return problems.every((each) => inside(each) && each.why !== '') && read.every((each, i) => i === 0 || read[i - 1]!.to <= each.from)
      }),
      { numRuns: 6000 },
    )
  })
})
