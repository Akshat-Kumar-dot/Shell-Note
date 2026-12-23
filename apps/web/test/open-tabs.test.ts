// The notes open in tabs, kept in the browser: each comes back with its title and its kind when the app starts again,
// a board's too, and what the storage holds that is no note's kind is left out.
import { afterEach, describe, expect, it, vi } from 'vitest'

const OPEN = 'shellnote:open-notes'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

/** The shell's state as the app starts with `saved` as the open tabs in the browser's storage. */
async function startWith(saved: unknown): Promise<typeof import('../src/shell/state.js')> {
  const stored = new Map<string, string>([[OPEN, JSON.stringify(saved)]])
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => void stored.set(name, value),
    removeItem: (name: string) => void stored.delete(name),
  })
  vi.resetModules()
  return import('../src/shell/state.js')
}

/** Each start loads the whole app's state afresh, which a busy computer takes long over. */
const START = 60_000

describe('the notes open in tabs', () => {
  it('come back with their kinds when the app starts again, a board’s too', async () => {
    const { openNotes } = await startWith([
      { id: 'n1', title: 'How a post is published', kind: 'board' },
      { id: 'n2', title: 'Waves', kind: 'sketch' },
      { id: 'n3', title: 'Old', kind: 'canvas' },
      { id: 'n4', title: 'Plain' },
    ])
    expect(openNotes.value).toEqual([
      { id: 'n1', title: 'How a post is published', kind: 'board' },
      { id: 'n2', title: 'Waves', kind: 'sketch' },
      { id: 'n3', title: 'Old' },
      { id: 'n4', title: 'Plain' },
    ])
  }, START)

  it('keep a board’s kind from one start to the next', async () => {
    const first = await startWith([])
    first.openTab('n1', 'Plan', 'board')
    const written: unknown = JSON.parse(localStorage.getItem(OPEN)!)
    const next = await startWith(written)
    expect(next.openNotes.value).toEqual([{ id: 'n1', title: 'Plan', kind: 'board' }])
  }, START)
})
