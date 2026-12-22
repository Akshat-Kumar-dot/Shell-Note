// The working copy apply() edits while it runs. The input document is never
// modified: the first write to a map copies that map (not the blocks in it),
// so every unchanged block is shared between the old and the new document.
// The blocks are kept in parts (blocks.ts): the first write takes a copy that
// shares every part, and each part it changes is copied once, then changed in
// place, so a change costs what it touches, not the whole note.
import type { Blocks } from './blocks.js'
import { Squares } from './board/squares.js'
import { overlaps, type Box } from './ink/geometry.js'
import { tieOf, type Asset, type Block, type Clip, type Doc, type Hash, type Id, type Media, type NoteKind, type NoteView, type Page, type PenOverrides, type ProgramSource } from './schema/doc.js'
import { has } from './util.js'
import type { ContentField } from './validate/content.js'
import { ValidationError } from './validate/errors.js'

/**
 * Which blocks point to which, kept with the version of a note's blocks it is true of, and handed on to the next
 * version when a change is made to that one: so taking a step away finds its ink and its links at once, change after
 * change. A change made to an older version (as a merge makes) makes it again, from that version's blocks.
 */
const keptRefs = new WeakMap<Blocks, Refs>()

/** What points to what for these blocks: kept with them when it was made for them, else made now and kept, for the next change to take on. */
function pointersOf(blocks: Blocks): Refs {
  let refs = keptRefs.get(blocks)
  if (!refs) keptRefs.set(blocks, (refs = Refs.of(blocks)))
  return refs
}

/** The ink written on node `node`, through what points to what. In no particular order. */
export function inkOn(blocks: Blocks, node: Id): Id[] {
  if (blocks.changing) return blocks.filter((block) => block.type === 'ink' && block.on === node).map((block) => block.id)
  return [...(pointersOf(blocks).ink.get(node) ?? [])]
}

/** The nodes that link to node `node`, through what points to what. In no particular order. */
export function linkingTo(blocks: Blocks, node: Id): Id[] {
  if (blocks.changing) return blocks.filter((block) => block.type === 'node' && (block.to ?? []).some((link) => link.node === node)).map((block) => block.id)
  return [...(pointersOf(blocks).links.get(node) ?? [])]
}

/** The things fastened to the words of block `text`, through what points to what. In no particular order. */
export function fastenedTo(blocks: Blocks, text: Id): Id[] {
  if (blocks.changing) return blocks.filter((block) => tieOf(block)?.text === text).map((block) => block.id)
  return [...(pointersOf(blocks).fastened.get(text) ?? [])]
}

/** The blocks placed on page `page` whose boxes overlap `box`, through the squares kept with what points to what. In no particular order. */
export function placedNear(blocks: Blocks, page: Id, box: Box): Id[] {
  if (blocks.changing) return blocks.filter((block) => 'page' in block && block.page === page && overlaps(box, block)).map((block) => block.id)
  const found: Id[] = []
  pointersOf(blocks).near.some(box, (on, id) => {
    if (on === page) found.push(id)
    return false
  })
  return found
}

/**
 * Make what points to what for these blocks now, if it is not kept with them already: a screen calls it when it has a
 * moment, so that the first step moved or taken away on a big board does not wait for it.
 */
export function preparePointers(blocks: Blocks): void {
  if (!blocks.changing && !keptRefs.has(blocks)) keptRefs.set(blocks, Refs.of(blocks))
}

export class Draft {
  readonly doc: Doc
  readonly rev: number
  /** Ids of blocks and pages that changed, and the document id for document-level changes. */
  readonly changed = new Set<Id>()
  /** Content fields set in this transaction, for the layer 3 checks. */
  readonly edited = new Map<Id, Set<ContentField>>()
  /** Ink put in this transaction, by the node it was put on: a node added after it holds it (see add in apply.ts). */
  readonly inkOn = new Map<Id, Set<Id>>()
  /** Things this transaction itself says what they are fastened to: that stands, whatever else it changes. */
  readonly fastened = new Set<Id>()
  /** Which blocks point to which (see Refs), for taking one away: the base's own if it had them, else made on first need, then kept as blocks change. */
  private refs: Refs | undefined
  /** The lists of pages (`free`) and frames (`kids`) this transaction changed, by page or frame: its own copies. */
  private readonly lists = new Map<Id, Id[]>()
  private ownBlocks = false
  private ownPages = false
  private ownAssets = false

  constructor(
    readonly base: Doc,
    private readonly baseRev: number | undefined,
  ) {
    this.rev = base.rev + 1
    this.doc = { ...base, rev: this.rev }
    // Taken, not shared: if this change is refused, the base makes them again when next needed.
    this.refs = keptRefs.get(base.block)
    keptRefs.delete(base.block)
  }

  /** The change is done: its blocks never change again, and what points to what goes on with them. */
  finish(): Doc {
    this.doc.block = this.doc.block.freeze()
    if (this.refs) keptRefs.set(this.doc.block, this.refs)
    return this.doc
  }

  block(id: Id): Block | undefined {
    return this.doc.block.get(id)
  }

  page(id: Id): Page | undefined {
    return has(this.doc.page, id) ? this.doc.page[id] : undefined
  }

  asset(hash: string): Asset | undefined {
    return has(this.doc.asset, hash) ? this.doc.asset[hash] : undefined
  }

  /** How many blocks the note holds now. */
  blockCount(): number {
    return this.doc.block.size
  }

  /** The ink on node `id` and the nodes that link to it, each in the note's order, as the draft now stands. */
  belonging(id: Id): { ink: Id[]; links: Id[] } {
    const refs = this.pointers()
    return { ink: refs.ordered(refs.ink, id), links: refs.ordered(refs.links, id) }
  }

  /** The frames that continue in frame `id`, as the draft now stands: in a whole note, one at most. */
  continuing(id: Id): Id[] {
    const refs = this.pointers()
    return refs.ordered(refs.continued, id)
  }

  /** The things fastened to the words of block `id`, as the draft now stands. */
  fastenedTo(id: Id): Id[] {
    const refs = this.pointers()
    return refs.ordered(refs.fastened, id)
  }

  private pointers(): Refs {
    this.refs ??= Refs.of(this.doc.block)
    return this.refs
  }

  /** Put `id` at index `at` in the list of `owner`: a page's `free`, or a frame's `kids`. */
  insert(owner: Id, at: number, id: Id): void {
    this.list(owner).splice(at, 0, id)
  }

  /** Take what is at index `at` out of the list of `owner`, a page or a frame. */
  takeOut(owner: Id, at: number): void {
    if (at >= 0) this.list(owner).splice(at, 1)
  }

  /**
   * The list of a page or a frame as this transaction's own: copied at its first change, then changed in place, so a
   * change that adds or takes away many blocks copies each list once, not once a block. The note it came from keeps its
   * own lists untouched.
   */
  private list(owner: Id): Id[] {
    const own = this.lists.get(owner)
    const page = this.page(owner)
    if (page) {
      if (own !== undefined && own === page.free) return own
      const free = [...page.free]
      this.lists.set(owner, free)
      this.putPage({ ...page, free })
      return free
    }
    const frame = this.block(owner)
    if (frame?.type !== 'frame') throw new ValidationError('bad_ref', `Block ${owner} is not a frame: only pages and frames hold blocks.`)
    if (own !== undefined && own === frame.kids) return own
    const kids = [...frame.kids]
    this.lists.set(owner, kids)
    this.putBlock({ ...frame, kids })
    return kids
  }

  /** The blocks as this transaction's own, to change in place: the first write takes a copy that shares every part. */
  private blocks(): Blocks {
    if (!this.ownBlocks) {
      this.doc.block = this.doc.block.edit()
      this.ownBlocks = true
    }
    return this.doc.block
  }

  /** Store a block, stamping `r` with this transaction's rev. */
  putBlock(block: Block): void {
    const blocks = this.blocks()
    const old = blocks.get(block.id)
    blocks.set(block.id, { ...block, r: this.rev })
    this.changed.add(block.id)
    if (block.type === 'ink' && block.on !== undefined) {
      const held = this.inkOn.get(block.on)
      if (held) held.add(block.id)
      else this.inkOn.set(block.on, new Set([block.id]))
    }
    this.refs?.change(block.id, old, block)
  }

  dropBlock(id: Id): void {
    const blocks = this.blocks()
    const old = blocks.get(id)
    blocks.delete(id)
    this.changed.add(id)
    this.edited.delete(id)
    this.refs?.change(id, old, undefined)
  }

  putPage(page: Page): void {
    if (!this.ownPages) {
      this.doc.page = { ...this.doc.page }
      this.ownPages = true
    }
    this.doc.page[page.id] = page
    this.changed.add(page.id)
  }

  dropPage(id: Id): void {
    if (!this.ownPages) {
      this.doc.page = { ...this.doc.page }
      this.ownPages = true
    }
    delete this.doc.page[id]
    this.changed.add(id)
  }

  putAsset(hash: string, asset: Asset): void {
    this.ownAssetMap()
    this.doc.asset[hash] = asset
    this.changed.add(this.doc.id)
  }

  dropAsset(hash: string): void {
    this.ownAssetMap()
    delete this.doc.asset[hash]
    this.changed.add(this.doc.id)
  }

  setPages(pages: Id[]): void {
    this.doc.pages = pages
    this.changed.add(this.doc.id)
  }

  /** The document's own fields; `pen: null` removes the note's pen switches, and so on. */
  setDocFields(fields: {
    title?: string
    kind?: NoteKind | null
    view?: NoteView | null
    cover?: Hash | null
    rules?: string[]
    pen?: PenOverrides | null
    media?: Media[] | null
    clips?: Clip[] | null
    programs?: ProgramSource[] | null
  }): void {
    if (fields.title !== undefined) this.doc.title = fields.title
    if (fields.kind === null) delete this.doc.kind
    else if (fields.kind !== undefined) this.doc.kind = fields.kind
    if (fields.view === null) delete this.doc.view
    else if (fields.view !== undefined) this.doc.view = fields.view
    if (fields.cover === null) delete this.doc.cover
    else if (fields.cover !== undefined) this.doc.cover = fields.cover
    if (fields.rules !== undefined) this.doc.rules = fields.rules
    if (fields.pen === null) delete this.doc.pen
    else if (fields.pen !== undefined) this.doc.pen = fields.pen
    if (fields.media === null || fields.media?.length === 0) delete this.doc.media
    else if (fields.media !== undefined) this.doc.media = fields.media
    if (fields.clips === null || fields.clips?.length === 0) delete this.doc.clips
    else if (fields.clips !== undefined) this.doc.clips = fields.clips
    if (fields.programs === null || fields.programs?.length === 0) delete this.doc.programs
    else if (fields.programs !== undefined) this.doc.programs = fields.programs
    this.changed.add(this.doc.id)
  }

  markEdited(id: Id, field: ContentField): void {
    const fields = this.edited.get(id) ?? new Set<ContentField>()
    fields.add(field)
    this.edited.set(id, fields)
  }

  /**
   * For AI and MCP edits: refuse to touch a block that changed
   * after the edit was prepared, so it cannot overwrite what the user typed.
   */
  checkFresh(id: Id): void {
    if (this.baseRev === undefined) return
    const before = this.base.block.get(id)
    if (before && before.r > this.baseRev) {
      throw new ValidationError(
        'stale',
        `Block ${id} changed after this edit was prepared (edit based on rev ${this.baseRev}, block changed at rev ${before.r}). Read it again and redo the edit.`,
        { ids: [id] },
      )
    }
  }

  private ownAssetMap(): void {
    if (!this.ownAssets) {
      this.doc.asset = { ...this.doc.asset }
      this.ownAssets = true
    }
  }
}

/**
 * Which blocks point to each block: the ink written on a node, the nodes that link to a node, the frame that
 * continues in a frame, and the things fastened to a text's words. Each is given in the order a walk through the note's blocks meets them, so what is done with
 * them comes out exactly as that walk would have it.
 */
class Refs {
  readonly ink = new Map<Id, Set<Id>>()
  readonly links = new Map<Id, Set<Id>>()
  readonly continued = new Map<Id, Set<Id>>()
  readonly fastened = new Map<Id, Set<Id>>()
  /** Where each block placed on a page lies, in squares of 50 mm, with its page: what lies near a spot, found at once. */
  readonly near = new Squares<Id>(5000)
  /** Each block's place among the note's blocks, the first met first: a block added comes last, as in the note. */
  private readonly place = new Map<Id, number>()
  private placed = 0

  static of(blocks: Blocks): Refs {
    const refs = new Refs()
    blocks.forEach((block) => refs.change(block.id, undefined, block))
    return refs
  }

  /** Block `id` was `old` and is now `now` (missing when added, or dropped). */
  change(id: Id, old: Block | undefined, now: Block | undefined): void {
    if (!old) this.place.set(id, this.placed++)
    else if (!now) this.place.delete(id)
    moved(this.ink, id, old?.type === 'ink' ? old.on : undefined, now?.type === 'ink' ? now.on : undefined)
    moved(this.continued, id, old?.type === 'frame' ? old.next : undefined, now?.type === 'frame' ? now.next : undefined)
    moved(this.fastened, id, tieOf(old)?.text, tieOf(now)?.text)
    const before = linked(old)
    const after = linked(now)
    for (const node of before) if (!after.includes(node)) this.links.get(node)?.delete(id)
    for (const node of after) if (!before.includes(node)) entry(this.links, node).add(id)
    const was = old && 'page' in old ? old : undefined
    const is = now && 'page' in now ? now : undefined
    if (is && !(was && was.page === is.page && was.x === is.x && was.y === is.y && was.w === is.w && was.h === is.h)) this.near.set(id, { x: is.x, y: is.y, w: is.w, h: is.h }, is.page)
    else if (!is && was) this.near.delete(id)
  }

  /** The ids under `key` in `map`, in the order a walk through the note's blocks meets them. */
  ordered(map: Map<Id, Set<Id>>, key: Id): Id[] {
    const ids = [...(map.get(key) ?? [])]
    return ids.length < 2 ? ids : ids.sort((a, b) => this.compare(a, b))
  }

  /** JavaScript's own order of an object's keys: array indices first, by number; then the rest, oldest first. */
  private compare(a: Id, b: Id): number {
    const x = arrayIndex(a)
    const y = arrayIndex(b)
    if (x !== undefined || y !== undefined) return x === undefined ? 1 : y === undefined ? -1 : x - y
    return (this.place.get(a) ?? 0) - (this.place.get(b) ?? 0)
  }
}

/** `id` as an array index, if it is one: a whole number written plainly, below 2³² − 1. */
function arrayIndex(id: Id): number | undefined {
  if (!/^(?:0|[1-9]\d{0,9})$/u.test(id)) return undefined
  const n = Number(id)
  return n < 4294967295 ? n : undefined
}

/** Block `id` pointed to `was` and now points to `is`, in `map`. */
function moved(map: Map<Id, Set<Id>>, id: Id, was: Id | undefined, is: Id | undefined): void {
  if (was === is) return
  if (was !== undefined) map.get(was)?.delete(id)
  if (is !== undefined) entry(map, is).add(id)
}

/** The nodes a block links to: a node's links, and none for any other block. */
function linked(block: Block | undefined): readonly Id[] {
  return block?.type === 'node' && block.to ? block.to.map((link) => link.node) : []
}

function entry(map: Map<Id, Set<Id>>, key: Id): Set<Id> {
  let set = map.get(key)
  if (!set) map.set(key, (set = new Set<Id>()))
  return set
}
