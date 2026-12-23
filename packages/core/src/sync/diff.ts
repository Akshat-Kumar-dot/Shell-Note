// What differs between two versions of a note, as operations for apply():
// the way a version that arrived from another device goes into the note a
// person has open, as ordinary edits. `rev` and each block's `r` are counted
// on each device by its own apply(), so two notes are the same when everything
// else in them is.
import { apply, type Applied } from '../apply.js'
import { isEndless, isLinked, isLong, tieOf, type Block, type Doc, type Id, type Page } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import { has } from '../util.js'
import { ValidationError } from '../validate/errors.js'

/** True when two values hold the same data, whatever the order of their keys. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false
    return true
  }
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  for (const key of keys) if (!has(b, key) || !same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false
  return true
}

/** JSON with the keys in order, so the same data always reads the same. */
export function stable(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner) ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : inner,
  )
}

/**
 * True when two blocks are the same but for `r`, the count of when each was last changed; and, for a thing fastened to
 * words (`tie`), but for where that comes to on the page, which each device works out for itself.
 */
export function sameBlock(a: Block | undefined, b: Block | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  const fastened = tieOf(a) !== undefined && tieOf(b) !== undefined
  for (const key of keys) if (key !== 'r' && !(fastened && (key === 'x' || key === 'y')) && (!has(b, key) || !same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))) return false
  return true
}

/** The fields of a document besides its pages, blocks and pictures: `update` sets them on the document's own id. */
const DOC_FIELDS = ['title', 'kind', 'view', 'cover', 'rules', 'pen', 'media', 'clips', 'programs'] as const

/**
 * True when two notes are the same but for `rev` and each block's `r`. With `among`, only those blocks are looked at:
 * every other is known to be the same in both.
 */
export function sameContent(a: Doc, b: Doc, among?: readonly Id[]): boolean {
  if (a === b) return true
  if (a.v !== b.v || a.id !== b.id || a.canvas !== b.canvas || !same(a.pages, b.pages) || !same(a.page, b.page) || !same(a.asset, b.asset)) return false
  for (const field of DOC_FIELDS) if (!same(a[field], b[field])) return false
  if (a.block.size !== b.block.size) return false
  for (const id of among ?? a.block.ids()) if (!sameBlock(a.block.get(id), b.block.get(id))) return false
  return true
}

/**
 * A block with what each device keeps for itself taken off: when it was last changed, and, fastened to words, where
 * that comes to on its page. Two blocks that are the same (sameBlock) give the same.
 */
export function bare(block: Block): Block {
  return tieOf(block) && 'page' in block ? { ...block, r: 0, x: 0, y: 0 } : { ...block, r: 0 }
}

/** What `update` may set on each kind of block, a frame's `next` apart (it is linked last). */
const FIELDS: Record<Block['type'], readonly string[]> = {
  frame: ['least'],
  text: ['role', 'indent', 'md', 'style', 'done'],
  math: ['tex', 'value'],
  image: ['asset', 'alt', 'caption'],
  diagram: ['src'],
  ink: ['text', 'on'],
  table: ['rows', 'head', 'alt', 'caption', 'cols', 'width', 'look', 'heights', 'left'],
  node: ['shape', 'md', 'name'],
  area: ['name'],
  embed: ['note', 'asset', 'name'],
  break: ['paper', 'bg'],
}

/** `set` for an `update`: each field that differs, null for one that is gone. */
function fieldsToSet(from: object, to: object, fields: readonly string[]): Record<string, unknown> {
  const a = from as Record<string, unknown>
  const b = to as Record<string, unknown>
  const set: Record<string, unknown> = {}
  for (const field of fields) if (!same(a[field], b[field])) set[field] = b[field] === undefined ? null : b[field]
  return set
}

/**
 * The elements of `current` that may stay where they are while the others
 * move, so that the list ends in the order of `target`: the longest run of
 * them already in that order.
 */
function staying(current: readonly Id[], target: readonly Id[]): Set<Id> {
  const wanted = new Map(target.map((id, index) => [id, index]))
  const order = current.map((id) => wanted.get(id)!)
  // The longest rising run of `order`, by patience sorting: tails[k] ends the best run of length k + 1.
  const tails: number[] = []
  const before: number[] = new Array<number>(order.length).fill(-1)
  for (let i = 0; i < order.length; i++) {
    let low = 0
    let high = tails.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (order[tails[mid]!]! < order[i]!) low = mid + 1
      else high = mid
    }
    before[i] = low > 0 ? tails[low - 1]! : -1
    tails[low] = i
  }
  const keep = new Set<Id>()
  for (let i = tails.length > 0 ? tails[tails.length - 1]! : -1; i >= 0; i = before[i]!) keep.add(current[i]!)
  return keep
}

/** The moves that put `current` in the order of `target` (the same elements): each names an element and its new index in the list without it. */
function reorder(current: Id[], target: readonly Id[], move: (id: Id, at: number) => void): void {
  if (same(current, target)) return
  const keep = staying(current, target)
  target.forEach((id, index) => {
    if (keep.has(id)) return
    current.splice(current.indexOf(id), 1)
    // After the element before it in the target, which is in its place already.
    const at = index === 0 ? 0 : current.indexOf(target[index - 1]!) + 1
    current.splice(at, 0, id)
    move(id, at)
  })
}

/** A page as it is when it is not a note's long page: its paper, and what lies on it. */
function unlong(page: Page): Page {
  if (isEndless(page) || (page.long === undefined && page.wide === undefined)) return page
  const rest: Record<string, unknown> = { ...page }
  delete rest.long
  delete rest.wide
  return rest as Page
}

/** A note's blocks, or those of them named, in the note's order. */
function blocksOf(doc: Doc, among: readonly Id[] | undefined): readonly Block[] {
  if (!among) return doc.block.list()
  const blocks = among.flatMap((id) => doc.block.get(id) ?? [])
  const rank = new Map(blocks.map((block) => [block.id, doc.block.rank(block.id)]))
  return blocks.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
}

/**
 * The operations that turn `from` into `to`: apply(from, difference(from, to))
 * gives a note with the content of `to`. Both must be valid notes with the
 * same id. Nothing is returned when they are the same already. With `among`,
 * the blocks outside which the two are known to be the same, only those are
 * looked at, and the operations are the very ones looking at all would give.
 */
export function difference(from: Doc, to: Doc, among?: readonly Id[]): Op[] {
  if (from.id !== to.id) throw new ValidationError('bad_doc', `These are two different notes (${from.id} and ${to.id}), not two versions of one.`)
  if (sameContent(from, to, among)) return []
  // What may differ of each, in its note's own order. A frame's list is part of it, as a page's is of the page: where a
  // block came, went or moved, the frame it was or is in differs too.
  const olds = blocksOf(from, among)
  const news = blocksOf(to, among)
  const ops: Op[] = []
  // Where everything is as the operations so far leave it: each list an index is counted in.
  const pages = [...from.pages]
  const free = new Map<Id, Id[]>(pages.map((id) => [id, [...from.page[id]!.free]]))
  const kids = new Map<Id, Id[]>()
  const here = new Map<Id, Block>()
  for (const block of olds) {
    here.set(block.id, block)
    if (block.type === 'frame') kids.set(block.id, [...block.kids])
  }
  const listOf = (block: Block): Id[] => ('parent' in block ? kids.get(block.parent)! : free.get(block.page)!)
  const take = (block: Block): void => {
    const list = listOf(block)
    list.splice(list.indexOf(block.id), 1)
  }
  /** The ink that belongs to a step or a card, as the operations so far leave it: one taken out takes it along. */
  const onNode = new Map<Id, Id>()
  const drop = (id: Id): void => {
    const block = here.get(id)
    if (!block) return
    take(block)
    for (const kid of kids.get(id) ?? []) here.delete(kid)
    if (isLinked(block, block.type !== 'node')) {
      for (const [ink, node] of onNode) {
        const held = node === id ? here.get(ink) : undefined
        if (!held) continue
        take(held)
        here.delete(ink)
        onNode.delete(ink)
      }
    }
    onNode.delete(id)
    kids.delete(id)
    here.delete(id)
    ops.push({ op: 'remove', id })
  }

  // Pictures first: a block may show one as soon as it is added.
  for (const [hash, meta] of Object.entries(to.asset)) if (!same(from.asset[hash], meta)) ops.push({ op: 'asset', hash, meta })
  // A long page made pages again stops being long first, so that pages can come beside it; a page made long becomes
  // so last, once the others are gone (apply checks both as the change finally stands). `paper` holds each page's
  // fields as the operations so far leave them, where they differ from `from`'s.
  const paper = new Map<Id, Page>()
  for (const id of from.pages) {
    const before = from.page[id]!
    if (!isLong(before) || (has(to.page, id) && isLong(to.page[id]!))) continue
    ops.push({ op: 'update', id, set: { long: null, ...(before.wide ? { wide: null } : {}) } })
    paper.set(id, unlong(before))
  }
  // A page that takes the id of a block that goes (a page break, made a page) comes once the block is gone.
  for (const id of to.pages) if (!has(from.page, id) && here.has(id)) drop(id)
  for (const id of to.pages) {
    if (has(from.page, id)) continue
    const added = unlong(to.page[id]!)
    ops.push({ op: 'page', add: { ...added, free: [] } })
    paper.set(id, added)
    pages.push(id)
    free.set(id, [])
  }
  // A frame's continuation that changes is unlinked now and linked last, so no two frames ever continue in one.
  for (const block of olds) {
    if (block.type !== 'frame' || block.next === undefined) continue
    const after = to.block.get(block.id)
    if (!after || after.type !== 'frame' || after.next !== block.next) ops.push({ op: 'update', id: block.id, set: { next: null } })
  }
  // Ink that leaves its step or card, or goes to another, is let go of now and given its own last: one taken out takes
  // the ink still on it, and this ink stays.
  for (const block of olds) {
    if (block.type !== 'ink' || block.on === undefined) continue
    const after = to.block.get(block.id)
    if (after?.type === 'ink' && after.on !== block.on) ops.push({ op: 'update', id: block.id, set: { on: null } })
    else onNode.set(block.id, block.on)
  }
  // A block never changes its type: one that did is another block with the same id, taken out and added again.
  for (const block of olds) {
    const after = to.block.get(block.id)
    if (after && after.type !== block.type) drop(block.id)
  }

  // New blocks: frames, then what lies on a page, then what sits in a frame. Each goes to the end; the order comes later.
  const added = new Set<Id>()
  const add = (block: Block): void => {
    if (block.type === 'frame') {
      const frame: Record<string, unknown> = { ...block, kids: [] }
      delete frame.next
      ops.push({ op: 'add', block: frame as Block })
      kids.set(block.id, [])
    } else ops.push({ op: 'add', block })
    here.set(block.id, block)
    listOf(block).push(block.id)
    added.add(block.id)
  }
  const addAll = (blocks: readonly Block[]): void => {
    for (const block of blocks) if (block.type === 'frame') add(block)
    for (const block of blocks) if (block.type !== 'frame' && 'page' in block) add(block)
    for (const block of blocks) if ('parent' in block) add(block)
  }
  const fresh = news.filter((block) => !here.has(block.id))
  // A block that takes the id of a page that goes (a page made a page break) comes once the page is gone, and what
  // sits in it with it.
  const later = new Set<Id>()
  for (const block of fresh) if (has(from.page, block.id) && !has(to.page, block.id)) later.add(block.id)
  for (const block of fresh) if ('parent' in block && later.has(block.parent)) later.add(block.id)
  addAll(fresh.filter((block) => !later.has(block.id)))

  // Blocks that are elsewhere now: in another frame, on another page, or at another spot.
  const sized = new Set<Id>()
  for (const after of news) {
    if (added.has(after.id) || later.has(after.id)) continue
    const before = here.get(after.id)!
    if ('parent' in after) {
      if ('parent' in before && before.parent === after.parent) continue
      take(before)
      const list = kids.get(after.parent)!
      ops.push({ op: 'move', id: after.id, to: { parent: after.parent, at: list.length } })
      list.push(after.id)
    } else {
      const stays = 'page' in before && before.page === after.page
      // Fastened to the same words as before, it lies where they are: that is no move.
      if (stays && ((before.x === after.x && before.y === after.y) || (tieOf(after) !== undefined && same(tieOf(before), tieOf(after))))) continue
      ops.push({ op: 'move', id: after.id, to: { page: after.page, x: after.x, y: after.y, w: after.w, h: after.h } })
      sized.add(after.id)
      if (stays) {
        here.set(after.id, after)
        continue
      }
      take(before)
      free.get(after.page)!.push(after.id)
    }
    here.set(after.id, after)
  }

  // Blocks that are gone: a frame takes what is still in it.
  for (const block of [...here.values()]) if (block.type === 'frame' && !to.block.has(block.id)) drop(block.id)
  for (const block of [...here.values()]) if (!to.block.has(block.id)) drop(block.id)
  for (const id of [...pages]) {
    if (has(to.page, id)) continue
    ops.push({ op: 'page', remove: id })
    pages.splice(pages.indexOf(id), 1)
  }
  addAll(fresh.filter((block) => later.has(block.id)))

  // The order of the pages, of what lies on each, and of what sits in each frame.
  reorder(pages, to.pages, (id, at) => ops.push({ op: 'page', move: id, to: at }))
  for (const id of to.pages) {
    reorder(free.get(id)!, to.page[id]!.free, (blockId, at) => {
      // One that is the same in both may be what moves in the list, as another took its place.
      const block = (here.get(blockId) ?? from.block.get(blockId)) as Extract<Block, { page: Id }>
      ops.push({ op: 'move', id: blockId, to: { page: block.page, x: block.x, y: block.y, at } })
    })
  }
  for (const block of news) {
    if (block.type === 'frame') reorder(kids.get(block.id)!, block.kids, (kid, at) => ops.push({ op: 'move', id: kid, to: { parent: block.id, at } }))
  }

  // What each block holds.
  for (const after of news) {
    const before = from.block.get(after.id)
    if (!before || added.has(after.id) || before === after) continue
    // Placed on a page, its size unless a move gave it; in a frame, the room above it (version 8). A picture has fields of its own in each (version 10).
    const placed = 'page' in after ? (sized.has(after.id) ? ['tie', 'color', 'to'] : ['w', 'h', 'tie', 'color', 'to']) : ['above']
    const picture = after.type !== 'image' ? [] : 'page' in after ? ['behind', 'fixed'] : ['width', 'wrap']
    const set = fieldsToSet(before, after, [...FIELDS[after.type], ...picture, ...placed])
    // A move takes a fastened thing further from its words: what it is fastened to, and how far, is said after it.
    if (sized.has(after.id) && tieOf(before)) set.tie = tieOf(after) ?? null
    // apply() clears a math block's cached value when its tex changes, unless the value comes too.
    if (after.type === 'math' && has(set, 'tex') && after.value !== undefined) set.value = after.value
    if (Object.keys(set).length > 0) ops.push({ op: 'update', id: after.id, set })
    if (after.type === 'ink' && before.type === 'ink' && before.strokes !== after.strokes) {
      const a = before.strokes
      const b = after.strokes
      let start = 0
      while (start < a.length && start < b.length && same(a[start], b[start])) start++
      let enda = a.length
      let endb = b.length
      while (enda > start && endb > start && same(a[enda - 1], b[endb - 1])) {
        enda--
        endb--
      }
      for (let i = start; i < enda; i++) ops.push({ op: 'stroke', id: after.id, at: start, remove: true })
      for (let i = start; i < endb; i++) ops.push({ op: 'stroke', id: after.id, at: i, add: b[i]! })
    }
  }
  for (const after of news) {
    if (after.type !== 'frame' || after.next === undefined) continue
    const before = from.block.get(after.id)
    if (added.has(after.id) || before?.type !== 'frame' || before.next !== after.next) ops.push({ op: 'update', id: after.id, set: { next: after.next } })
  }
  for (const id of to.pages) {
    const before = paper.get(id) ?? from.page[id]!
    // A board's endless page has no size; a note's page may be its long page, and that endless across too.
    const set = fieldsToSet(before, to.page[id]!, isEndless(before) ? ['bg'] : ['w', 'h', 'bg', 'long', 'wide'])
    if (Object.keys(set).length > 0) ops.push({ op: 'update', id, set })
  }
  const set = fieldsToSet(from, to, DOC_FIELDS)
  if (Object.keys(set).length > 0) ops.push({ op: 'update', id: from.id, set })
  // Last, the pictures nothing shows any more.
  for (const hash of Object.keys(from.asset)) if (!has(to.asset, hash)) ops.push({ op: 'asset', hash, meta: null })
  return ops
}

/**
 * Make `doc` hold what `target` holds, through apply(): one transaction, so
 * `rev` goes up by one and each changed block's `r` with it. Throws a
 * ValidationError, changing nothing, when the two cannot be brought together.
 * `among` as for difference().
 */
export function become(doc: Doc, target: Doc, among?: readonly Id[]): Applied {
  const result = apply(doc, difference(doc, target, among))
  if (!sameContent(result.doc, target, among)) throw new ValidationError('bad_doc', 'These two versions of the note could not be brought together.')
  return result
}
