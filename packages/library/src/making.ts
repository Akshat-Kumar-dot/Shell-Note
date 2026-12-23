// What a note is kept as in a folder, made from it: the fingerprint of its content, this device's own copy of it, and
// its file. Each takes the whole note, a second or so for one of 50,000 blocks, so the app has them made off the
// screen's thread, in a worker that holds the note as it was last given and is told only what changed since. The same
// functions make them here and there, so what they give is the same to the byte. Nothing here knows of workers but by
// the two ends of a port, so the tests join them as they are.
import { Blocks, contentId, forWriting, pack, type Block, type Doc, type Lineage } from '@shellnote/core'

export interface Making {
  /** The fingerprint of a note's content. */
  fingerprint(doc: Doc): Promise<string>
  /** This device's own copy of a note, as it is written. */
  copy(doc: Doc): Promise<Uint8Array>
  /** A note's file, its pictures' bytes with it. */
  file(doc: Doc, assets: Readonly<Record<string, Uint8Array>>, lineage: Lineage): Promise<Uint8Array>
}

/** Made here, by whoever asks. */
export const madeHere: Making = {
  fingerprint: (doc) => contentId(doc),
  copy: async (doc) => new TextEncoder().encode(JSON.stringify(forWriting(doc))),
  file: async (doc, assets, lineage) => pack(doc, assets, lineage),
}

type List = readonly (Block | undefined)[]

/** What the other end is told: a note as it is now, by the lists that changed; pictures' bytes; and what to make. */
export type ToMaker =
  | { say: 'note'; id: string; rest: object; lists: [at: number, list: List][]; count: number }
  | { say: 'note gone'; id: string }
  | { say: 'picture'; hash: string; bytes: Uint8Array }
  | { say: 'pictures gone' }
  | { say: 'make'; ask: number; what: keyof Making; id: string; pictures: string[]; lineage?: Lineage | undefined }

/** What it answers: what was made, or nothing when it could not be. */
export interface FromMaker {
  ask: number
  made?: string | Uint8Array
}

/** The other end: holds the notes as they were last told, and makes what is asked. One for each worker. */
export class Maker {
  readonly #notes = new Map<string, { rest: object; lists: List[]; doc?: Doc }>()
  readonly #pictures = new Map<string, Uint8Array>()

  /** Take a message in; for one that asks for something, what to answer. */
  async take(message: ToMaker): Promise<FromMaker | undefined> {
    switch (message.say) {
      case 'note': {
        const lists = (this.#notes.get(message.id)?.lists ?? []).slice(0, message.count)
        for (const [at, list] of message.lists) lists[at] = list
        this.#notes.set(message.id, { rest: message.rest, lists })
        return undefined
      }
      case 'note gone':
        this.#notes.delete(message.id)
        return undefined
      case 'picture':
        this.#pictures.set(message.hash, message.bytes)
        return undefined
      case 'pictures gone':
        this.#pictures.clear()
        return undefined
      case 'make':
        try {
          return { ask: message.ask, made: await this.#make(message) }
        } catch {
          // Asked again where the note is, which says what is wrong with it.
          return { ask: message.ask }
        }
    }
  }

  #make({ what, id, pictures, lineage }: Extract<ToMaker, { say: 'make' }>): Promise<string | Uint8Array> {
    // The note and its pictures as they are now: what is told while this is made is of a later one.
    const doc = this.#doc(id)
    if (what !== 'file') return madeHere[what](doc)
    return madeHere.file(doc, Object.fromEntries(pictures.map((hash) => [hash, this.#pictures.get(hash)!])), lineage!)
  }

  #doc(id: string): Doc {
    const note = this.#notes.get(id)
    if (!note) throw new Error('This note was not given.')
    return (note.doc ??= { ...note.rest, block: Blocks.from(note.lists.flat().filter((block) => block !== undefined)) } as Doc)
  }
}

export interface MakerPort {
  post(message: ToMaker): void
}

/** How many notes the other end holds: the two that may be open side by side. */
const NOTES = 2
/** How many bytes of pictures it holds before it lets them all go: 128 MiB. */
const PICTURES = 128 * 2 ** 20
/** How long an answer may take before it is not waited for any more. */
const PATIENCE = 60_000

/**
 * Made at the other end of a port. Whatever goes wrong there (it did not start, it stopped, it never answers), the note
 * is made here instead: keeping it never depends on the other end.
 */
export class MadeElsewhere implements Making {
  readonly #given = new Map<string, { doc: Doc; lists: readonly List[] }>()
  readonly #pictures = new Set<string>()
  #pictureBytes = 0
  readonly #waiting = new Map<number, (answer: FromMaker) => void>()
  #ask = 0
  #broken = false

  constructor(
    private readonly port: MakerPort,
    private readonly patience = PATIENCE,
  ) {}

  /** An answer that came through the port. */
  answered(answer: FromMaker): void {
    this.#waiting.get(answer.ask)?.(answer)
  }

  /** The other end is no more: what was asked of it, and all from now on, is made here. */
  broke(): void {
    this.#broken = true
    for (const [ask, answer] of [...this.#waiting]) answer({ ask })
    this.#given.clear()
  }

  async fingerprint(doc: Doc): Promise<string> {
    const made = await this.#made('fingerprint', doc)
    return typeof made === 'string' ? made : madeHere.fingerprint(doc)
  }

  async copy(doc: Doc): Promise<Uint8Array> {
    const made = await this.#made('copy', doc)
    return made instanceof Uint8Array ? made : madeHere.copy(doc)
  }

  async file(doc: Doc, assets: Readonly<Record<string, Uint8Array>>, lineage: Lineage): Promise<Uint8Array> {
    const made = await this.#made('file', doc, assets, lineage)
    return made instanceof Uint8Array ? made : madeHere.file(doc, assets, lineage)
  }

  async #made(what: keyof Making, doc: Doc, assets: Readonly<Record<string, Uint8Array>> = {}, lineage?: Lineage): Promise<string | Uint8Array | undefined> {
    if (this.#broken) return undefined
    const ask = ++this.#ask
    let late: ReturnType<typeof setTimeout> | undefined
    try {
      const answer = await new Promise<FromMaker>((resolve) => {
        this.#waiting.set(ask, resolve)
        this.#giveNote(doc)
        this.#givePictures(assets)
        this.port.post({ say: 'make', ask, what, id: doc.id, pictures: Object.keys(assets), lineage })
        late = setTimeout(() => this.broke(), this.patience)
      })
      return answer.made
    } catch {
      // It would not take what it was given: what it holds is not known any more.
      this.broke()
      return undefined
    } finally {
      clearTimeout(late)
      this.#waiting.delete(ask)
    }
  }

  /** The note as it is now, by the lists that are not the ones given last. */
  #giveNote(doc: Doc): void {
    const before = this.#given.get(doc.id)
    if (before?.doc === doc) return
    const lists = doc.block.lists()
    const changed = lists.flatMap((list, at): [number, List][] => (list === before?.lists[at] ? [] : [[at, list]]))
    // `block` keeps its place among the note's fields, so that what is written has them in the same order.
    this.port.post({ say: 'note', id: doc.id, rest: { ...doc, block: null }, lists: changed, count: lists.length })
    this.#given.delete(doc.id)
    this.#given.set(doc.id, { doc, lists })
    if (this.#given.size > NOTES) {
      const [oldest] = this.#given.keys()
      this.#given.delete(oldest!)
      this.port.post({ say: 'note gone', id: oldest! })
    }
  }

  /** The bytes of pictures it does not hold yet: a picture never changes under its name. */
  #givePictures(assets: Readonly<Record<string, Uint8Array>>): void {
    const missing = (): [string, Uint8Array][] => Object.entries(assets).filter(([hash]) => !this.#pictures.has(hash))
    let give = missing()
    if (this.#pictures.size > 0 && this.#pictureBytes + give.reduce((sum, [, bytes]) => sum + bytes.length, 0) > PICTURES) {
      this.port.post({ say: 'pictures gone' })
      this.#pictures.clear()
      this.#pictureBytes = 0
      give = missing()
    }
    for (const [hash, bytes] of give) {
      this.port.post({ say: 'picture', hash, bytes })
      this.#pictures.add(hash)
      this.#pictureBytes += bytes.length
    }
  }
}
