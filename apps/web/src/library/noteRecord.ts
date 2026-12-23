// How the browser's storage keeps a note: whole, as one record, up to a thousand blocks; a bigger one with its blocks
// apart, in the lists of some 64 the app itself keeps them in (core's blocks.ts). A list that is the very one written
// last time is not written again, so a change to a note of 50,000 blocks writes one list of 64 rather than all of them.
//
// Every write is part of one transaction (storage/db.ts), so a note is never half kept. What this tab wrote last is
// trusted only while the mark left with it is still there: when another tab has written the note since, or that write
// came to nothing, every list is written again.
import { newId, writtenVersion, forWriting, type Doc } from '@shellnote/core'
import type { FileState } from '../storage/cache.js'
import { result, type StoreName } from '../storage/db.js'

/** A note of more blocks than this is kept with them apart. */
export const WHOLE = 1000

/** A note as read: the document as data, and the file it belongs to. */
export interface DocRecord {
  doc: unknown
  file?: FileState
}

/** A bigger note's record: the document without its blocks, and in how many lists they are. */
interface ApartRecord {
  doc: object
  lists: number
  file?: FileState
}

/** The two stores a note is kept in, in the transaction under way. */
export interface NoteStores {
  get(id: string): Promise<unknown>
  put(record: DocRecord | ApartRecord, id: string): void
  /** One list of a note's blocks by its place, or the mark of the last write. */
  mark(id: string): Promise<unknown>
  lists(id: string): Promise<unknown[]>
  putBlocks(value: unknown, id: string, at: number | typeof MARK): void
  drop(id: string, from: number): void
}

const MARK = 'mark'

/** Everything kept of a note in `blocks`: its lists by their places, then the mark (words come after numbers). */
const allOf = (id: string): IDBKeyRange => IDBKeyRange.bound([id], [id, []])

/** The stores as the browser has them, from a transaction over `docs` and `blocks`. */
export function noteStores(pick: (store: StoreName) => IDBObjectStore): NoteStores {
  return {
    get: (id) => result(pick('docs').get(id)),
    put: (record, id) => void pick('docs').put(record, id),
    mark: (id) => result(pick('blocks').get([id, MARK])),
    lists: (id) => result(pick('blocks').getAll(IDBKeyRange.bound([id, 0], [id, MARK], false, true))),
    putBlocks: (value, id, at) => void pick('blocks').put(value, [id, at]),
    drop: (id, from) => void pick('blocks').delete(from === 0 ? allOf(id) : IDBKeyRange.bound([id, from], [id, MARK], false, true)),
  }
}

/** Only a real file handle can be kept; the browser asks again before writing to it after a reload. */
function keptFile(file: FileState): FileState {
  const real = typeof FileSystemFileHandle !== 'undefined' && file.handle instanceof FileSystemFileHandle
  return { name: file.name, rev: file.rev, savedAt: file.savedAt, ...(real ? { handle: file.handle } : {}) }
}

type Lists = ReturnType<Doc['block']['lists']>

export class NoteRecords {
  /** The lists written last for a big note, and the mark left with them: for the two notes that may be open side by side. */
  readonly #last = new Map<string, { mark: string; lists: Lists }>()

  /** Keep a note. The note is written at the lowest version that holds it (forWriting). */
  async write(stores: NoteStores, doc: Doc, file: FileState | undefined): Promise<void> {
    const { id } = doc
    const its = file ? { file: keptFile(file) } : {}
    const last = this.#last.get(id)
    this.#last.delete(id)
    if (doc.block.size <= WHOLE) {
      stores.drop(id, 0)
      stores.put({ doc: forWriting(doc), ...its }, id)
      return
    }
    const lists = doc.block.lists()
    const written = last && (await stores.mark(id)) === last.mark ? last.lists : undefined
    if (!written) stores.drop(id, 0)
    else if (written.length > lists.length) stores.drop(id, lists.length)
    lists.forEach((list, at) => {
      if (list !== written?.[at]) stores.putBlocks(list.filter((block) => block !== undefined), id, at)
    })
    const mark = newId(() => false)
    stores.putBlocks(mark, id, MARK)
    stores.put({ doc: { ...doc, block: {}, v: writtenVersion(doc) }, lists: lists.length, ...its }, id)
    this.#last.set(id, { mark, lists })
    if (this.#last.size > 2) this.#last.delete(this.#last.keys().next().value!)
  }

  /** A note as it is kept, whole again; undefined when it is not there. */
  async read(stores: NoteStores, id: string): Promise<DocRecord | undefined> {
    const record = (await stores.get(id)) as DocRecord | ApartRecord | undefined
    if (!record || !('lists' in record)) return record
    const lists = (await stores.lists(id)) as { id: string }[][]
    if (lists.length !== record.lists) throw new Error('A part of this note is missing from the storage: it was not opened, so that nothing more of it is lost.')
    const block: Record<string, unknown> = {}
    for (const list of lists) for (const one of list) block[one.id] = one
    return { doc: { ...record.doc, block }, ...(record.file ? { file: record.file } : {}) }
  }

  /** Take a note away for good. */
  remove(stores: Pick<NoteStores, 'drop'>, id: string): void {
    this.#last.delete(id)
    stores.drop(id, 0)
  }
}
