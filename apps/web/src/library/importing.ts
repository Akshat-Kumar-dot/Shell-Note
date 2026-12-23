// Opening a file into the library, from the home page or from a note
// (Ctrl+O): a .shellnote file, or a canvas another program made (a .canvas
// file with the files it shows, or a zip of them: canvasFile.ts). The file
// becomes a note in the folder in view. When the
// library already has that very note, unchanged (a file saved from it and
// opened again), that note opens instead of a second copy. A note with the
// same id but other changes comes in as a copy beside it.
import { AssetStore } from '@shellnote/editor'
import type { FileState } from '../storage/cache.js'
import { pickFiles, readNote } from '../storage/files.js'
import { canvasAmong, leftOut, readCanvas } from './canvasFile.js'
import { sameDoc } from './migrate.js'
import type { LibraryStore } from '@shellnote/library'
import { hidden } from '@shellnote/library/tree'

export interface Imported {
  /** The note to open. */
  id: string
  /** What the person is to know of it: pictures damaged, or what a canvas file held that is not kept. Empty when nothing is. */
  told: string
  /** True when the library had this note already, unchanged, and that one opens. */
  existing: boolean
}

/** Ask for a file and bring it into the library. Undefined when the person closed the file dialog. Throws with a readable message when the file is not a note. */
export async function importNote(store: LibraryStore, folder: string | null): Promise<Imported | undefined> {
  const chosen = await pickFiles()
  if (!chosen) return undefined
  const canvas = await canvasAmong(chosen.files)
  if (canvas) {
    const { doc, assets, left } = await readCanvas(canvas, store)
    const entry = await store.newNote(folder, { doc, assets })
    return { id: entry.id, told: leftOut(left), existing: false }
  }
  if (chosen.files.length > 1) throw new Error('Choose one .shellnote file, or a .canvas file with the files it shows.')
  const picked = { file: chosen.files[0]!, handle: chosen.handle }
  const opened = await readNote(picked.file)
  // Each picture's bytes are checked against its key on the way in.
  const assets = new AssetStore()
  let damaged = 0
  for (const [hash, bytes] of Object.entries(opened.assets)) {
    if (!(await assets.put(hash, new Blob([bytes.slice()]), opened.doc.asset[hash]!.mime, true))) damaged++
  }
  const blobs = new Map<string, Blob>()
  for (const hash of Object.keys(opened.doc.asset)) {
    const blob = assets.blob(hash)
    if (blob) blobs.set(hash, blob)
  }
  const file: FileState = { name: picked.file.name, rev: opened.doc.rev, savedAt: picked.file.lastModified, ...(picked.handle ? { handle: picked.handle } : {}) }

  const library = await store.list()
  const same = library.notes.find((n) => n.id === opened.doc.id)
  if (same && !hidden(library, same)) {
    const current = await store.open(same.id)
    if (sameDoc(current.doc, opened.doc)) {
      // The same note: it now belongs to this file.
      await store.save({ doc: current.doc, blob: (hash) => current.assets.get(hash), file })
      return { id: same.id, told: damagedSaid(damaged), existing: true }
    }
  }
  const entry = await store.newNote(folder, { doc: opened.doc, assets: blobs, file })
  return { id: entry.id, told: damagedSaid(damaged), existing: false }
}

/** Pictures whose bytes did not match their key, in words. */
const damagedSaid = (damaged: number): string =>
  damaged === 0 ? '' : `${damaged === 1 ? 'One picture' : `${damaged} pictures`} in this file did not match ${damaged === 1 ? 'its' : 'their'} key, so the file was damaged; ${damaged === 1 ? 'it shows' : 'they show'} as a grey box.`
