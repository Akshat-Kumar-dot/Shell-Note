// The library's notes, for a canvas that shows them on its cards: named, to choose one, and read as they are now. A
// note kept anew in this window or another is told, so that its card is drawn again. Read when a card asks, never sent
// anywhere.
import type { NoteSource } from '@shellnote/core'
import type { NotesPlace } from '@shellnote/editor'
import type { LibraryStore } from '@shellnote/library'
import { folderPath } from '@shellnote/library/tree'
import type { Tabs } from './tabs.js'

export function libraryNotes(library: LibraryStore, tabs: Tabs): NotesPlace {
  return {
    async list() {
      const all = await library.list()
      return all.notes
        .filter((entry) => entry.deleted === undefined)
        .sort((a, b) => b.edited - a.edited)
        .map((entry): NoteSource => ({ id: entry.id, title: entry.title, ...(entry.folder === null ? {} : { folder: folderPath(all, entry.folder).map((one) => one.name).join(' › ') }) }))
    },
    async read(id) {
      const { notes } = await library.list()
      const entry = notes.find((one) => one.id === id)
      if (!entry || entry.deleted !== undefined) return undefined
      const { doc, assets } = await library.open(id)
      return { doc, assets }
    },
    picture: (id) => library.preview(id),
    watch(changed) {
      const others = tabs.subscribe((message) => {
        if (message.t === 'saved') changed(message.note)
        else if (message.t === 'library') changed(undefined)
      })
      const here = tabs.onKept(changed)
      return () => {
        others()
        here()
      }
    },
  }
}
