// A note's blocks, kept in parts, so that a change copies what it touches rather than every block of the note. The
// note before a change stays exactly as it was (undo, sync, the AI's check that nothing changed under its edit and the
// library all read it) and shares with the note after it every part the change did not touch.
//
// Each block has a slot in a list of parts of 64, in the note's order, and its slot is found from its id through 1,024
// small tables, in 32 groups of 32. A block changed copies its part and the list of parts; a block added or taken away
// also copies one small table and the group above it. A block taken away leaves its slot empty, and the slots are made
// whole again when more than half of them are empty.
//
// The blocks come in the order a plain JavaScript object gives its keys, the order a note's blocks have always come in:
// ids that are array indices ("12") first, by number; then the others in the order they came, one taken away and put
// back coming last. A note is read whole only where it leaves the app or comes into it (`toJSON`, `of`).
import type { Block, Id } from './schema/doc.js'

/** Blocks to a part, and the bits of a slot that are its place in its part. */
const PART = 64
const SHIFT = 6
const MASK = PART - 1

/**
 * Set on every instance, so that the browser refuses to copy one as plain data (storage, a message to another tab) and
 * says so, rather than quietly copying none of its blocks: a note goes there through `toJSON`.
 */
const KEPT_IN_PARTS: unique symbol = Symbol('a note’s blocks')

/** `id` as an array index, if it is one: a whole number written plainly, below 2³² − 1. */
export function arrayIndex(id: string): number | undefined {
  const first = id.charCodeAt(0)
  if (!(first >= 48 && first <= 57) || id.length > 10 || !/^(?:0|[1-9]\d*)$/u.test(id)) return undefined
  const n = Number(id)
  return n < 4294967295 ? n : undefined
}

/** The table an id's slot is kept in: ten bits of the id's FNV-1a hash. */
function tableOf(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return (h >>> 0) & 1023
}

type Part = (Block | undefined)[]
/** The blocks whose ids are array indices as one list, made once for each version of them; none, one list for every note. */
const NONE: Part = []
const fronts = new WeakMap<Map<Id, Block>, Part>()
type Table = Map<Id, number>
type Group = (Table | undefined)[]

const byNumber = (a: [Id, Block], b: [Id, Block]): number => Number(a[0]) - Number(b[0])

export class Blocks {
  /** Never read: see KEPT_IN_PARTS. */
  readonly kept = KEPT_IN_PARTS
  /** The blocks whose ids are array indices, by number: few or none. */
  #front: Map<Id, Block>
  #parts: Part[]
  #groups: (Group | undefined)[]
  #size: number
  /** Slots left empty by blocks taken away. */
  #holes: number
  /** While being changed (`edit`): the lists and tables this change has copied already, its own to change in place. */
  #own: Set<object> | undefined

  private constructor(front: Map<Id, Block>, parts: Part[], groups: (Group | undefined)[], size: number, holes: number, own: Set<object> | undefined) {
    this.#front = front
    this.#parts = parts
    this.#groups = groups
    this.#size = size
    this.#holes = holes
    this.#own = own
  }

  /** No blocks. */
  static readonly EMPTY: Blocks = new Blocks(new Map(), [], [], 0, 0, undefined)

  /** The blocks of a plain object, as a note is written in a file or kept as data, in its order. */
  static of(plain: Readonly<Record<Id, Block>>): Blocks {
    const blocks = Blocks.EMPTY.edit()
    for (const id of Object.keys(plain)) blocks.set(id, plain[id]!)
    return blocks.freeze()
  }

  /** The blocks of a list, in its order (array indices first, by number, as a plain object has them). */
  static from(list: Iterable<Block>): Blocks {
    const blocks = Blocks.EMPTY.edit()
    for (const block of list) blocks.set(block.id, block)
    return blocks.freeze()
  }

  /** How many blocks there are. */
  get size(): number {
    return this.#size
  }

  /** The block with this id. */
  get(id: Id): Block | undefined {
    if (this.#front.size > 0) {
      const block = this.#front.get(id)
      if (block !== undefined) return block
    }
    const slot = this.#slot(id)
    return slot === undefined ? undefined : this.#parts[slot >> SHIFT]![slot & MASK]
  }

  has(id: Id): boolean {
    return this.get(id) !== undefined
  }

  /** A number that puts blocks in the note's order, the lowest first: not a count, since it leaves gaps. */
  rank(id: Id): number | undefined {
    if (this.#front.size > 0 && this.#front.has(id)) {
      let at = 0
      for (const key of this.#front.keys()) {
        if (key === id) return at
        at++
      }
    }
    const slot = this.#slot(id)
    return slot === undefined ? undefined : this.#front.size + slot
  }

  /** Each block, in the note's order. */
  forEach(each: (block: Block) => void): void {
    for (const block of this.#front.values()) each(block)
    for (const part of this.#parts) for (const block of part) if (block !== undefined) each(block)
  }

  /** The blocks, in the note's order: a new list each time. */
  list(): Block[] {
    const list: Block[] = []
    this.forEach((block) => list.push(block))
    return list
  }

  /** The ids, in the note's order: a new list each time. */
  ids(): Id[] {
    const ids: Id[] = []
    this.forEach((block) => ids.push(block.id))
    return ids
  }

  /** Each id with its block, in the note's order: a new list each time. */
  pairs(): [Id, Block][] {
    const pairs: [Id, Block][] = []
    this.forEach((block) => pairs.push([block.id, block]))
    return pairs
  }

  /** The first block, in the note's order, for which `test` is true. */
  find(test: (block: Block) => boolean): Block | undefined {
    for (const block of this.#front.values()) if (test(block)) return block
    for (const part of this.#parts) for (const block of part) if (block !== undefined && test(block)) return block
    return undefined
  }

  /** True when `test` is true for some block. */
  some(test: (block: Block) => boolean): boolean {
    return this.find(test) !== undefined
  }

  /** The blocks for which `test` is true, in the note's order. */
  filter<T extends Block>(test: (block: Block) => block is T): T[]
  filter(test: (block: Block) => boolean): Block[]
  filter(test: (block: Block) => boolean): Block[] {
    const found: Block[] = []
    this.forEach((block) => {
      if (test(block)) found.push(block)
    })
    return found
  }

  /**
   * The ids whose block is not the same one as in `before`: changed, come or gone. Only the parts the two do not share
   * are looked at, so after a change this costs what the change touched, however many blocks there are.
   */
  changedFrom(before: Blocks): Id[] {
    const ids = new Set<Id>()
    const look = (a: Block | undefined, b: Block | undefined): void => {
      if (a === b) return
      if (a !== undefined) ids.add(a.id)
      if (b !== undefined) ids.add(b.id)
    }
    if (this.#front !== before.#front) for (const front of [before.#front, this.#front]) for (const [id, block] of front) look(block, (front === this.#front ? before : this).#front.get(id))
    if (this.#parts !== before.#parts) {
      for (let i = Math.max(this.#parts.length, before.#parts.length) - 1; i >= 0; i--) {
        const [a, b] = [before.#parts[i], this.#parts[i]]
        if (a !== b) for (let k = 0; k < PART; k++) look(a?.[k], b?.[k])
      }
    }
    // Made whole again in between, every slot is another: the blocks themselves say which are the same.
    return [...ids].filter((id) => before.get(id) !== this.get(id))
  }

  /**
   * The lists these blocks are kept in, in the note's order, of 64 or so each: a list is the very same one in two versions
   * of a note when nothing in it changed between them, so whoever keeps or counts a big note again looks only at the
   * lists that are new. A list may have empty places. Never of blocks being changed, whose lists still change.
   */
  lists(): readonly (readonly (Block | undefined)[])[] {
    if (this.#own !== undefined) throw new Error('These blocks are being changed: their lists are not settled yet.')
    let front = this.#front.size === 0 ? NONE : fronts.get(this.#front)
    if (!front) fronts.set(this.#front, (front = [...this.#front.values()]))
    return [front, ...this.#parts]
  }

  /** The blocks as a plain object, as a note is written in a file or kept as data: each id its block, in this order. */
  toJSON(): Record<Id, Block> {
    const plain: Record<Id, Block> = {}
    this.forEach((block) => {
      plain[block.id] = block
    })
    return plain
  }

  /** The same blocks with `block` put in, in its place if its id is there already, else last. */
  with(block: Block): Blocks {
    return this.edit().set(block.id, block).freeze()
  }

  /** The same blocks without the block `id`. */
  without(id: Id): Blocks {
    return this.edit().delete(id).freeze()
  }

  /**
   * A copy of these blocks to change in place, for one change: each part, table and list it changes is copied the
   * first time, then changed in place, so these blocks stay exactly as they are. `freeze` it when the change is done.
   */
  edit(): Blocks {
    return new Blocks(this.#front, this.#parts, this.#groups, this.#size, this.#holes, new Set())
  }

  /** Put `block` in under `id`: in its place if the id is there already, else last. Only while being changed. */
  set(id: Id, block: Block): this {
    const own = this.#changing()
    if (arrayIndex(id) !== undefined) {
      this.#setFront(own, id, block)
      return this
    }
    const slot = this.#slot(id)
    if (slot !== undefined) {
      this.#ownPart(own, slot >> SHIFT)[slot & MASK] = block
      return this
    }
    const parts = this.#ownParts(own)
    let last = parts.length - 1
    if (last < 0 || parts[last]!.length === PART) {
      const part: Part = []
      parts.push(part)
      own.add(part)
      last++
    }
    const part = this.#ownPart(own, last)
    this.#ownTable(own, id).set(id, (last << SHIFT) | part.length)
    part.push(block)
    this.#size++
    return this
  }

  /** Take the block `id` out. Only while being changed. */
  delete(id: Id): this {
    const own = this.#changing()
    if (this.#front.has(id)) {
      const front = this.#ownFront(own)
      front.delete(id)
      this.#size--
      return this
    }
    const slot = this.#slot(id)
    if (slot === undefined) return this
    this.#ownPart(own, slot >> SHIFT)[slot & MASK] = undefined
    this.#ownTable(own, id).delete(id)
    this.#size--
    this.#holes++
    return this
  }

  /** The change is done: from now on these blocks never change. Made whole again when over half the slots are empty. */
  freeze(): Blocks {
    if (this.#own === undefined) return this
    this.#own = undefined
    if (this.#holes > PART && this.#holes * 2 > this.#size + this.#holes) this.#compact()
    return this
  }

  /** True while being changed. */
  get changing(): boolean {
    return this.#own !== undefined
  }

  #changing(): Set<object> {
    if (this.#own === undefined) throw new Error('These blocks are a note’s and never change: change a copy from edit().')
    return this.#own
  }

  #slot(id: Id): number | undefined {
    const t = tableOf(id)
    return this.#groups[t >> 5]?.[t & 31]?.get(id)
  }

  #ownParts(own: Set<object>): Part[] {
    if (!own.has(this.#parts)) {
      this.#parts = this.#parts.slice()
      own.add(this.#parts)
    }
    return this.#parts
  }

  #ownPart(own: Set<object>, at: number): Part {
    const parts = this.#ownParts(own)
    let part = parts[at]!
    if (!own.has(part)) {
      part = part.slice()
      parts[at] = part
      own.add(part)
    }
    return part
  }

  #ownTable(own: Set<object>, id: Id): Table {
    const t = tableOf(id)
    if (!own.has(this.#groups)) {
      this.#groups = this.#groups.slice()
      own.add(this.#groups)
    }
    let group = this.#groups[t >> 5]
    if (group === undefined || !own.has(group)) {
      group = group === undefined ? [] : group.slice()
      this.#groups[t >> 5] = group
      own.add(group)
    }
    let table = group[t & 31]
    if (table === undefined || !own.has(table)) {
      table = table === undefined ? new Map() : new Map(table)
      group[t & 31] = table
      own.add(table)
    }
    return table
  }

  #ownFront(own: Set<object>): Map<Id, Block> {
    if (!own.has(this.#front)) {
      this.#front = new Map(this.#front)
      own.add(this.#front)
    }
    return this.#front
  }

  #setFront(own: Set<object>, id: Id, block: Block): void {
    const had = this.#front.has(id)
    const front = this.#ownFront(own)
    if (had) {
      front.set(id, block)
      return
    }
    this.#size++
    let last: Id | undefined
    for (const key of front.keys()) last = key
    front.set(id, block)
    if (last !== undefined && Number(last) > Number(id)) {
      const sorted = [...front].sort(byNumber)
      front.clear()
      for (const [key, value] of sorted) front.set(key, value)
    }
  }

  /** Every block given a slot again, in order, with no empty ones between. */
  #compact(): void {
    const parts: Part[] = []
    const groups: Group[] = []
    let n = 0
    for (const part of this.#parts)
      for (const block of part) {
        if (block === undefined) continue
        if ((n & MASK) === 0) parts.push([])
        parts[parts.length - 1]!.push(block)
        const t = tableOf(block.id)
        const group = (groups[t >> 5] ??= [])
        ;(group[t & 31] ??= new Map()).set(block.id, n++)
      }
    this.#parts = parts
    this.#groups = groups
    this.#holes = 0
  }
}

/** True when `value` is a note's blocks kept in parts, rather than a plain object of them. */
export function isBlocks(value: unknown): value is Blocks {
  return value instanceof Blocks
}
