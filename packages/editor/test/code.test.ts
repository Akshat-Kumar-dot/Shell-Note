// The code of a board's flowchart as its pane holds it: read a moment after the last key, one undo step for each, the
// typing the note never knew of undone before the note's own steps, and what the board does carried into the code.
import { createDoc, newId, nodesOn, openCode, typeCode, type Doc, type NodeBlock } from '@shellnote/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CodeHold, PAUSE, sameSpot } from '../src/board/code/hold.js'
import { EditorStore } from '../src/store.js'

const sitting = (language: 'mermaid' | 'own' = 'mermaid', doc: Doc = createDoc({ title: 'Board', board: true })) => {
  const store = new EditorStore(doc)
  const hold = new CodeHold(store, language)
  const stop = hold.connect()
  return {
    store,
    hold,
    stop,
    type(text: string): void {
      hold.type(text)
      vi.advanceTimersByTime(PAUSE)
    },
    text: () => hold.snapshot().text,
    steps: (): NodeBlock[] => nodesOn(store.doc, store.doc.pages[0]!),
    words: () => nodesOn(store.doc, store.doc.pages[0]!).map((node) => node.md),
    step: (words: string): NodeBlock => nodesOn(store.doc, store.doc.pages[0]!).find((node) => node.md === words)!,
    /** What anything but the code does to the board, and the moment the code takes to follow. */
    draw(id: string, set: Partial<NodeBlock>): void {
      store.apply([{ op: 'update', id, set }], { origin: 'board' })
      vi.advanceTimersByTime(PAUSE)
    },
  }
}

/** Numbers that look random, the same from the same seed. */
function randomFrom(seed: number): (most: number) => number {
  let state = seed
  return (most) => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * (most + 1))
  }
}

/** What a Mermaid text means on its own: its steps' words, and its problems. */
function meaning(text: string): { words: string[]; problems: number } {
  const doc = createDoc({ title: 'Board', board: true })
  const { state } = typeCode(openCode(doc, doc.pages[0]!, 'mermaid'), doc, doc.pages[0]!, text, () => newId())
  return { words: state.chart.nodes.map((node) => node.md).sort(), problems: state.problems.length }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe("a flowchart's code beside it", () => {
  it('is read a moment after the last key, and makes one undo step', () => {
    const code = sitting()
    expect(code.text()).toBe('flowchart TD')
    for (const text of ['flowchart TD\n  A', 'flowchart TD\n  A --> B', 'flowchart TD\n  A --> B --> C']) {
      code.hold.type(text)
      vi.advanceTimersByTime(PAUSE / 3)
    }
    expect(code.words()).toEqual([])
    vi.advanceTimersByTime(PAUSE)
    expect(code.words()).toEqual(['A', 'B', 'C'])
    expect(code.store.history.done).toHaveLength(1)
    expect(code.hold.snapshot()).toMatchObject({ steps: 3, links: 2, problems: [], current: true })
  })

  it('says a mistake and where it is, and changes nothing until it is mended', () => {
    const code = sitting()
    code.type('flowchart TD\n  A[One] --> B[Two]')
    code.hold.type('flowchart TD\n  A[One --> B[Two]')
    // Not read yet: what was said is of the text before.
    expect(code.hold.snapshot()).toMatchObject({ current: false, problems: [] })
    vi.advanceTimersByTime(PAUSE)
    expect(code.hold.snapshot()).toMatchObject({ current: true, problems: [{ line: 2 }], steps: 2 })
    expect(code.words()).toEqual(['One', 'Two'])
    expect(code.store.history.done).toHaveLength(1)
  })

  it('undoes what was typed, the board changed by it or not, and puts it back', () => {
    const code = sitting()
    const texts = ['flowchart TD', 'flowchart TD\n  A --> B', 'flowchart TD\n  %% to mend\n  A --> B', 'flowchart TD\n  %% to mend\n  A --> B[', 'flowchart TD\n  %% to mend\n  A --> B[Two]', 'flowchart TD\n  %% to mend\n  A --> B[Two] --> C']
    for (const text of texts.slice(1)) code.type(text)
    for (const text of texts.slice(0, -1).reverse()) {
      code.hold.undo()
      expect(code.text()).toBe(text)
    }
    expect(code.words()).toEqual([])
    code.hold.undo()
    expect(code.text()).toBe('flowchart TD')
    for (const text of texts.slice(1)) {
      code.hold.redo()
      expect(code.text()).toBe(text)
    }
    expect(code.words()).toEqual(['A', 'Two', 'C'])
    code.hold.redo()
    expect(code.text()).toBe(texts.at(-1))
  })

  it('reads what was typed last before it undoes it', () => {
    const code = sitting()
    code.type('flowchart TD\n  A')
    code.hold.type('flowchart TD\n  A --> B')
    code.hold.undo()
    expect(code.text()).toBe('flowchart TD\n  A')
    expect(code.words()).toEqual(['A'])
    code.hold.redo()
    expect(code.words()).toEqual(['A', 'B'])
  })

  it('follows the board: words, steps taken out, an undo made there', () => {
    const code = sitting()
    code.type('flowchart TD\n  %% kept\n  A[One] --> B[Two]')
    code.draw(code.step('Two').id, { md: 'Two and a half' })
    expect(code.text()).toBe('flowchart TD\n  %% kept\n  A[One] --> B[Two and a half]')
    code.store.undo()
    vi.advanceTimersByTime(PAUSE)
    expect(code.text()).toBe('flowchart TD\n  %% kept\n  A[One] --> B[Two]')
    code.store.undo()
    vi.advanceTimersByTime(PAUSE)
    expect(code.words()).toEqual([])
    expect(meaning(code.text())).toEqual({ words: [], problems: 0 })
    code.store.redo()
    vi.advanceTimersByTime(PAUSE)
    expect(code.text()).toBe('flowchart TD\n  %% kept\n  A[One] --> B[Two]')
  })

  it('keeps what is being typed when the board changes under it', () => {
    const code = sitting()
    code.type('flowchart TD\n  A[One] --> B[Two]')
    code.hold.type('flowchart TD\n  A[One] --> B[Two]\n  B --> C')
    code.store.apply([{ op: 'update', id: code.step('One').id, set: { md: 'First' } }], { origin: 'board' })
    vi.advanceTimersByTime(PAUSE * 2)
    expect(code.text()).toBe('flowchart TD\n  A[First] --> B[Two]\n  B --> C')
    expect(code.words()).toEqual(['First', 'Two', 'C'])
  })

  it('says a change by hand after a mistake, and the typing before it is undone in its turn', () => {
    const code = sitting()
    code.type('flowchart TD\n  A[One]')
    code.type('flowchart TD\n  A[One]\n  B[')
    code.draw(code.step('One').id, { md: 'First' })
    expect(code.text()).toContain('A[First]')
    expect(code.text()).toContain('B[')
    code.hold.undo()
    expect(code.words()).toEqual(['One'])
    expect(code.text()).toBe('flowchart TD\n  A[One]\n  B[')
    code.hold.undo()
    expect(code.text()).toBe('flowchart TD\n  A[One]')
    code.hold.undo()
    expect(code.words()).toEqual([])
  })

  it('shows the other language, each as it was left', () => {
    const code = sitting()
    code.type('flowchart TD\n  %% kept\n  A[One] --> B[Two]')
    code.hold.setLanguage('own')
    expect(code.text()).toMatch(/^flowchart down\nstep A "One" box at -?\d+,-?\d+ size \d+x\d+\nstep B "Two" box at -?\d+,-?\d+ size \d+x\d+\nlink A -> B$/u)
    code.type(code.text().replace('"Two"', '"Three"').replace('link A -> B', 'link A -> B dotted'))
    expect(code.words()).toEqual(['One', 'Three'])
    code.hold.setLanguage('mermaid')
    expect(code.text()).toBe('flowchart TD\n  %% kept\n  A[One] -.-> B[Three]')
    code.hold.undo()
    expect(code.words()).toEqual(['One', 'Two'])
    expect(code.text()).toBe('flowchart TD\n  %% kept\n  A[One] --> B[Two]')
  })

  it('put away and shown again, says what the board became meanwhile', () => {
    const code = sitting()
    code.hold.type('flowchart TD\n  A[One] --> B[Two]')
    code.stop()
    expect(code.words()).toEqual(['One', 'Two'])
    code.draw(code.step('One').id, { md: 'First', color: 'red' })
    code.hold.connect()
    expect(code.text()).toBe('flowchart TD\n  A[First] --> B[Two]')
  })

  it('whatever is typed, drawn and undone, says what the board is, and undoes to where it began', { tags: ['slow'] }, () => {
    const texts = ['flowchart TD', '', 'flowchart LR\n  A --> B', 'flowchart TD\n  A[One] --> B{Two}\n  B -->|yes| C', 'flowchart TD\n  A[One --> B', 'flowchart TD\n  %% said\n  A --> B & C', 'graph TD\n  C --> A', 'flowchart TD\n  D([D])\n  A -.-> D']
    for (let seed = 0; seed < 300; seed++) {
      const random = randomFrom(seed)
      const code = sitting()
      const said: string[] = []
      for (let i = 0; i < 14; i++) {
        const act = random(9)
        if (act < 4) {
          const text = texts[random(texts.length - 1)]!
          said.push(`type ${JSON.stringify(text)}`)
          code.type(text)
        } else if (act < 6) {
          const step = code.steps()[random(5)]
          const md = ['Drawn', 'A step', ''][random(2)]!
          if (!step) continue
          said.push(`draw ${step.md} as ${md}`)
          code.draw(step.id, { md })
        } else if (act === 6) {
          said.push('the other language')
          code.hold.setLanguage(code.hold.snapshot().language === 'own' ? 'mermaid' : 'own')
        } else {
          const way = random(2) > 0 ? 'undo' : 'redo'
          const pane = random(1) === 0
          said.push(`${way} ${pane ? 'in the code' : 'on the board'}`)
          if (pane) code.hold[way]()
          else {
            code.store[way]()
            vi.advanceTimersByTime(PAUSE)
          }
        }
        const shown = code.hold.snapshot()
        if (shown.language === 'mermaid' && shown.problems.length === 0) expect(meaning(shown.text), `${seed}: ${said.join('; ')}`).toEqual({ words: code.words().sort(), problems: 0 })
      }
      for (let i = 0; i < 60; i++) code.hold.undo()
      expect(code.words(), `${seed}: ${said.join('; ')}`).toEqual([])
      code.stop()
    }
  })
})

describe('the caret, when the text round it changes', () => {
  it('stays at the words it was at', () => {
    expect(sameSpot('A[One] --> B', 'A[First] --> B', 1)).toBe(1)
    expect(sameSpot('A[One] --> B', 'A[First] --> B', 12)).toBe(14)
    expect(sameSpot('A[One] --> B', 'A[First] --> B', 4)).toBeLessThanOrEqual(7)
    expect(sameSpot('abc', '', 2)).toBe(0)
    expect(sameSpot('aaa', 'aa', 3)).toBe(2)
  })
})
