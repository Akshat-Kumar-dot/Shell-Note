// Code and board kept in step over a whole sitting: typed and drawn in any order, each always says what the other does.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { followBoard, MAX_IN_CODE, openCode, typeCode, type CodeLanguage, type CodeState } from '../../../src/board/code/session.js'
import { apply, createDoc, nodesOn, stepOps, validateDoc, type Block, type Doc, type Id, type NodeBlock, type Op } from '../../../src/index.js'

let count = 0
const newId = (): Id => `n${++count}`

/** A board with its code open beside it, and an undo for every change, as the app has. */
function sitting(language: CodeLanguage, start?: readonly Op[]) {
  let doc = createDoc({ title: 'Board', board: true })
  const on = doc.pages[0]!
  if (start) doc = validateDoc(apply(doc, start).doc)
  let state: CodeState = openCode(doc, on, language)
  const undo: Op[][] = []
  const make = (ops: readonly Op[], back: Op[][]): void => {
    const done = apply(doc, ops)
    validateDoc(done.doc)
    back.push(done.inverse)
    doc = done.doc
  }
  return {
    type(text: string): Op[] {
      const next = typeCode(state, doc, on, text, newId)
      if (next.ops.length > 0) make(next.ops, undo)
      state = next.state
      return next.ops
    },
    draw(ops: readonly Op[]): void {
      make(ops, undo)
      state = followBoard(state, doc, on)
    },
    undo(): void {
      const back = undo.pop()
      if (!back) return
      make(back, [])
      state = followBoard(state, doc, on)
    },
    get text() {
      return state.text
    },
    get state() {
      return state
    },
    get doc(): Doc {
      return doc
    },
    on,
    step: (words: string): NodeBlock => nodesOn(doc, on).find((node) => node.md === words || node.name === words)!,
    steps: () => nodesOn(doc, on).map((node) => `${node.shape} ${node.md}`),
  }
}

const node = (id: Id, md: string, x: number, y: number, more: object = {}): Op => ({ op: 'add', block: { id, r: 0, type: 'node', page: '', x, y, w: 4000, h: 1600, shape: 'box', md, ...more } as Block })

describe('a board with its code beside it', () => {
  it('opens as the board is, the way it runs in its first line', () => {
    const doc = createDoc({ title: 'Board', board: true })
    const on = doc.pages[0]!
    const put = (op: Op): Op => (op.op === 'add' ? { ...op, block: { ...op.block, page: on } as Block } : op)
    const made = apply(doc, [put(node('b', 'Two', 9000, 0, { shape: 'round', color: 'blue' })), put(node('a', 'One', 0, 0, { to: [{ node: 'b', label: 'x', path: 'curved' }] }))]).doc
    expect(openCode(made, on, 'mermaid').text).toBe('flowchart LR\n  s1[One] -->|x| s2(Two)')
    expect(openCode(made, on, 'own').text).toBe('flowchart right\nstep s1 "One" box at 0,0 size 40x16\nstep s2 "Two" round at 90,0 size 40x16 color blue\nlink s1 -> s2 "x" curved')
    expect(openCode(doc, on, 'mermaid').text).toBe('flowchart TD')
  })

  it('is typed: a mistake keeps the last chart that read, and says where it is', () => {
    const board = sitting('mermaid')
    board.type('flowchart TD\n  A[Hard] --> B')
    expect(board.steps()).toEqual(['box Hard', 'box B'])
    expect(board.type('flowchart TD\n  A[Hard --> B')).toEqual([])
    expect(board.state.problems).toMatchObject([{ line: 2 }])
    expect(board.steps()).toEqual(['box Hard', 'box B'])
    board.type('flowchart TD\n  A[Harder] --> B')
    expect(board.state.problems).toEqual([])
    expect(board.steps()).toEqual(['box Harder', 'box B'])
    expect(board.type('')).toHaveLength(2)
    expect(board.steps()).toEqual([])
  })

  it('is drawn on: the code follows, and undo gives back what was typed', () => {
    const board = sitting('mermaid')
    const typed = 'flowchart TD\n\n  A[Hard]   -->   B\n %% odd spaces\n'
    board.type(typed)
    const a = board.step('Hard')
    board.draw([{ op: 'update', id: a.id, set: { shape: 'round' } } as Op])
    expect(board.text).toBe(typed.replace('[Hard]', '(Hard)'))
    board.undo()
    expect(board.text).toBe(typed)
    board.draw(stepOps(board.doc, board.step('B').id, 'after', { md: 'Third' }, newId).ops)
    expect(board.text).toBe('flowchart TD\n\n  A[Hard]   -->   B\n  B --> s1[Third]\n %% odd spaces\n')
    // The new step has a name in the code now, and goes by it when it is typed on.
    const third = board.step('Third').id
    board.type(board.text.replace('Third', 'The third'))
    expect(board.step('The third').id).toBe(third)
    board.undo()
    expect(board.text).toContain('s1[Third]')
  })

  it('says in ShellNote code where a step was dragged to', () => {
    const board = sitting('own')
    board.type('flowchart down\n# first\nstep A "Hard" at 0,0 size 40x16')
    board.draw([{ op: 'move', id: board.step('Hard').id, to: { page: board.on, x: 1050, y: -2000 } }])
    expect(board.text).toBe('flowchart down\n# first\nstep A "Hard" box at 10.5,-20 size 40x16')
    board.type(board.text.replace('10.5,-20', '0,0'))
    expect(board.step('Hard')).toMatchObject({ x: 0, y: 0 })
  })

  it('refuses a name longer than a step keeps, and a chart too large for it', () => {
    const board = sitting('mermaid')
    const long = 'A'.repeat(65)
    expect(board.type(`flowchart TD\n${long}[x] --> B`)).toEqual([])
    expect(board.state.problems).toMatchObject([{ line: 2, from: 13, to: 78 }])
    expect(board.type(`flowchart TD\n${long.slice(1)}[x] --> B`)).toHaveLength(2)
    expect(board.type(Array.from({ length: MAX_IN_CODE + 1 }, (_, i) => `n${i}`).join('\n'))).toEqual([])
    expect(board.state.problems).toMatchObject([{ whole: true }])
  })

  it('tells what the code holds that a board does not keep', () => {
    const board = sitting('mermaid')
    board.type('flowchart TD\nA --> B\nstyle A fill:#fff\n%% mine')
    expect(board.state.left.length).toBeGreaterThanOrEqual(2)
    board.type('flowchart TD\nA --> B')
    expect(board.state.left).toEqual([])
  })
})

describe('any sitting', () => {
  const act = fc.oneof(
    { weight: 3, arbitrary: fc.record({ do: fc.constant('type' as const), at: fc.nat(500), cut: fc.nat(6), put: fc.constantFrom('A', ' --> ', 'B[x]', '\n', '|y|', '[', ']', '%% note\n', 'C(Two)', '&', '"', ' ', 'step D "x"\n', 'link A -> B\n', '# note\n', 'flowchart LR\n') }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('undo' as const) }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('step' as const), at: fc.nat(9), side: fc.constantFrom('after' as const, 'before' as const) }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('move' as const), at: fc.nat(9), x: fc.integer({ min: -9000, max: 9000 }) }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('remove' as const), at: fc.nat(9) }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant('words' as const), at: fc.nat(9), md: fc.constantFrom('New words', 'a "b"', '') }) },
  )

  it.each(['mermaid', 'own'] as const)('in %s ends with code that means the board, whenever it reads', (language) => {
    fc.assert(
      fc.property(fc.array(act, { minLength: 1, maxLength: 14 }), (acts) => {
        const board = sitting(language)
        board.type(language === 'own' ? 'flowchart down\nstep A "One"\nstep B\nlink A -> B' : 'flowchart TD\nA[One] --> B\n')
        for (const each of acts) {
          const nodes = nodesOn(board.doc, board.on)
          const one = 'at' in each ? nodes[each.at % Math.max(1, nodes.length)] : undefined
          if (each.do === 'type') {
            const at = each.at % (board.text.length + 1)
            board.type(board.text.slice(0, at) + each.put + board.text.slice(at + each.cut))
          } else if (each.do === 'undo') board.undo()
          else if (one && each.do === 'step') board.draw(stepOps(board.doc, one.id, each.side, { md: 'Drawn' }, newId).ops)
          else if (one && each.do === 'move') board.draw([{ op: 'move', id: one.id, to: { page: board.on, x: one.x + each.x, y: one.y } }])
          else if (one && each.do === 'remove') board.draw([{ op: 'remove', id: one.id }])
          else if (one && each.do === 'words') board.draw([{ op: 'update', id: one.id, set: { md: each.md } } as Op])
          if (board.state.problems.length > 0 || board.text.trim() === '') continue
          // What the code says is what a board of nothing would become from it.
          const fresh = sitting(language)
          fresh.type(board.text)
          expect(fresh.steps().sort(), board.text).toEqual(board.steps().sort())
          // And it is what is there already.
          expect(board.type(board.text), board.text).toEqual([])
        }
      }),
      { numRuns: 1200 },
    )
  })
})
