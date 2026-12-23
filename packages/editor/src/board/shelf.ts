// The library's notes that a canvas's cards show (EmbedView.tsx): each read once however many cards show it, read again
// when it is kept anew in this window or another, and let go a little after the last card that shows it is gone, so
// that a card moved out of the view and back is not read twice. The app gives the library (commands' `notes`): with
// none, as in a sample, a card says that its note is not here.
import type { Doc, Id } from '@shellnote/core'
import { useCallback, useSyncExternalStore } from 'react'
import { AssetStore } from '../assets.js'
import { commands } from '../commands/index.js'

/** A note as a card shows it: being read, not to be found, or here. */
export type Shelved = { at: 'reading' } | { at: 'gone' } | { at: 'here'; doc: Doc; assets: AssetStore; picture?: string | undefined }

/** How long a note stays read once no card shows it. */
const KEPT_MS = 10_000
/** A board of more blocks than this is shown by its picture in the library: drawing it whole would slow the canvas it is on. */
const DRAWN_MOST = 400

const READING: Shelved = { at: 'reading' }
const GONE: Shelved = { at: 'gone' }

/** One note, while a card shows it. */
class Kept {
  shown: Shelved = READING
  readonly #id: Id
  readonly #assets = new AssetStore()
  readonly #listeners = new Set<() => void>()
  #picture: string | undefined
  #reads = 0
  #closed = false

  constructor(id: Id) {
    this.#id = id
    void this.read()
  }

  get used(): boolean {
    return this.#listeners.size > 0
  }

  listen(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Read the note as it is now. Asked again before it is read, only the last one counts. */
  async read(): Promise<void> {
    const mine = ++this.#reads
    const notes = commands.places.notes
    let next: Shelved = GONE
    try {
      const note = await notes?.read(this.#id)
      if (note) {
        for (const [hash, bytes] of note.assets) await this.#assets.put(hash, bytes, note.doc.asset[hash]?.mime ?? bytes.type)
        const big = note.doc.kind === 'board' && note.doc.block.size > DRAWN_MOST
        next = { at: 'here', doc: note.doc, assets: this.#assets, ...(big ? { picture: await this.#pictureOf(notes!) } : {}) }
      }
    } catch (error) {
      console.warn('shellnote: a note on a canvas could not be read.', error)
    }
    if (mine !== this.#reads || this.#closed) return
    this.shown = next
    for (const listener of [...this.#listeners]) listener()
  }

  async #pictureOf(notes: NonNullable<typeof commands.places.notes>): Promise<string | undefined> {
    const picture = await notes.picture(this.#id)
    if (this.#picture !== undefined) URL.revokeObjectURL(this.#picture)
    return (this.#picture = picture && !this.#closed ? URL.createObjectURL(picture) : undefined)
  }

  close(): void {
    this.#closed = true
    this.#assets.close()
    if (this.#picture !== undefined) URL.revokeObjectURL(this.#picture)
  }
}

const shelf = new Map<Id, Kept>()
let watching: (() => void) | undefined

/** A change in the library: the note named is read again, or, when it is not said which, every note shown. */
function changed(id: Id | undefined): void {
  if (id !== undefined) void shelf.get(id)?.read()
  else for (const kept of shelf.values()) void kept.read()
}

function hold(id: Id, listener: () => void): () => void {
  let kept = shelf.get(id)
  if (!kept) shelf.set(id, (kept = new Kept(id)))
  // Shown again after a while with no card: it may have changed since, unseen.
  else if (!kept.used) void kept.read()
  watching ??= commands.places.notes?.watch(changed)
  const mine = kept
  const stop = mine.listen(listener)
  return () => {
    stop()
    setTimeout(() => {
      if (mine.used || shelf.get(id) !== mine) return
      shelf.delete(id)
      mine.close()
      if (shelf.size > 0) return
      watching?.()
      watching = undefined
    }, KEPT_MS)
  }
}

/** The most a print waits for the notes on its cards: past it, a card not read yet prints its note's name. */
const READ_WAIT = 8000

/** Notes read and held together, for what draws them all at once, as a print does: they are here, or cannot be, once it is given; `free` lets them go. */
export async function holdAll(ids: Iterable<Id>): Promise<{ docs: Doc[]; free: () => void }> {
  const held = [...new Set(ids)].map((id) => {
    let tell = (): void => undefined
    const stop = hold(id, () => tell())
    const read = new Promise<void>((done) => {
      tell = () => shelf.get(id)?.shown.at !== 'reading' && done()
      tell()
    })
    return { id, stop, read }
  })
  await Promise.race([Promise.all(held.map(({ read }) => read)), new Promise((done) => setTimeout(done, READ_WAIT))])
  const docs = held.flatMap(({ id }) => {
    const shown = shelf.get(id)?.shown
    return shown?.at === 'here' ? [shown.doc] : []
  })
  return { docs, free: () => held.forEach(({ stop }) => stop()) }
}

/** A note of the library as it is now, for a card that shows it. */
export function useShelved(id: Id): Shelved {
  const subscribe = useCallback((listener: () => void) => hold(id, listener), [id])
  return useSyncExternalStore(subscribe, () => shelf.get(id)?.shown ?? READING)
}
