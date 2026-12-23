// The library as a canvas's cards read it: its notes named, the last edited first, none deleted; read as they are now;
// and told of a change made in this window, in another, or not said which.
import type { LibraryStore } from '@shellnote/library'
import { describe, expect, it } from 'vitest'
import { libraryNotes } from '../src/library/notes.js'
import type { TabMessage, Tabs } from '../src/library/tabs.js'

const entry = (id: string, title: string, edited: number, more: object = {}) => ({ id, title, edited, folder: null, ...more })
const listed = {
  notes: [entry('a', 'Old', 1), entry('b', 'New', 9, { folder: 'f2' }), entry('c', 'Gone', 5, { deleted: 7 })],
  folders: [
    { id: 'f1', name: 'Trips', parent: null },
    { id: 'f2', name: 'India', parent: 'f1' },
  ],
}
function door() {
  const heard: { tabs?: (message: TabMessage) => void; kept?: (note: string | undefined) => void } = {}
  const opened: string[] = []
  const library = {
    list: () => Promise.resolve(listed),
    open: (id: string) => {
      opened.push(id)
      return Promise.resolve({ doc: { id }, assets: new Map(), more: 1 })
    },
    preview: (id: string) => Promise.resolve(id),
  } as unknown as LibraryStore
  const tabs = {
    subscribe: (listener: (message: TabMessage) => void) => {
      heard.tabs = listener
      return () => delete heard.tabs
    },
    onKept: (listener: (note: string | undefined) => void) => {
      heard.kept = listener
      return () => delete heard.kept
    },
  } as unknown as Tabs
  return { notes: libraryNotes(library, tabs), heard, opened }
}

describe("the library's notes for a canvas", () => {
  it('are listed the last edited first, with their folders, and never a deleted one', async () => {
    expect(await door().notes.list()).toEqual([
      { id: 'b', title: 'New', folder: 'Trips › India' },
      { id: 'a', title: 'Old' },
    ])
  })

  it('are read by their id; one deleted or not there is none, and is not opened', async () => {
    const { notes, opened } = door()
    expect(await notes.read('a')).toEqual({ doc: { id: 'a' }, assets: new Map() })
    expect(await notes.read('c')).toBeUndefined()
    expect(await notes.read('x')).toBeUndefined()
    expect(opened).toEqual(['a'])
  })

  it('tell of a note kept here, saved in another window, and a change of the library itself, until let go', () => {
    const { notes, heard } = door()
    const said: (string | undefined)[] = []
    const stop = notes.watch((id) => said.push(id))
    heard.kept!('a')
    heard.tabs!({ t: 'saved', from: 'w', note: 'b' })
    heard.tabs!({ t: 'library', from: 'w' })
    heard.tabs!({ t: 'closed', from: 'w', note: 'b' })
    expect(said).toEqual(['a', 'b', undefined])
    stop()
    expect(heard).toEqual({})
  })
})
