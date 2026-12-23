// A canvas: a board of cards, groups and arrows (version 11), where a flowchart has steps and links. Everything placed
// on it is a card (a text, a picture, a formula, a diagram, a note, a file), but ink; a group is a named box, an area.
//
// An arrow leaves the side of its card it was drawn from and comes to the side it was let go at; where it does not say,
// the sides that lie nearest each other. It is one curve, or a straight line when it says so, and its words sit at its
// middle. What a group holds is never kept: it is what lies wholly inside it when it is asked. Units are 0.01 mm.
import { inkOn, placedNear } from '../draft.js'
import type { Box } from '../ink/geometry.js'
import { holdsInk, isLinked, linksOf, MAX_EMBED_NAME, MAX_LINKS, Side, type AnyColor, type AreaBlock, type Block, type Doc, type FreeBlock, type Id, type Link, type LinkedBlock, type Page } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import { pageChanges, type Change } from './changes.js'
import type { DrawnLink } from './drawing.js'
import { portOf } from './geometry.js'
import { labelSize } from './labels.js'
import { alongLinks, byPlace, chartsOf } from './order.js'
import { curveBetween, type Point, type Route } from './route.js'

/** Where an arrow meets a side of a card: its middle. */
export const sidePoint = (box: Box, side: Side): Point => portOf('box', box, side)

/** The sides an arrow joins where it does not say: of all the pairs, the two whose middles lie nearest each other. */
export function sidesBetween(from: Box, to: Box, out?: Side, into?: Side): { from: Side; at: Side } {
  let best: { from: Side; at: Side } | undefined
  let least = Infinity
  for (const a of out ? [out] : Side.options)
    for (const b of into ? [into] : Side.options) {
      const [p, q] = [sidePoint(from, a), sidePoint(to, b)]
      const far = Math.hypot(p.x - q.x, p.y - q.y)
      if (far < least) [best, least] = [{ from: a, at: b }, far]
    }
  return best!
}

/** The path of an arrow between two cards. */
export function arrowRoute(from: Box, to: Box, link: Pick<Link, 'from' | 'at' | 'path'>): Route {
  const sides = sidesBetween(from, to, link.from, link.at)
  const [start, end] = [sidePoint(from, sides.from), sidePoint(to, sides.at)]
  if (link.path === 'straight') return { kind: 'straight', points: [start, end], from: sides.from, to: sides.at, label: { x: Math.round((start.x + end.x) / 2), y: Math.round((start.y + end.y) / 2) } }
  return curveBetween(start, sides.from, end, sides.at)
}

/** An arrow as it is drawn, its words on a patch at its middle. */
function arrow(from: LinkedBlock, index: number, link: Link, to: FreeBlock): DrawnLink {
  const route = arrowRoute(from, to, link)
  const words = link.label ?? ''
  const size = labelSize(words)
  return {
    from: from.id,
    index,
    to: to.id,
    link,
    route,
    flow: 'down',
    ...(words === '' ? {} : { label: { x: Math.round(route.label.x - size.w / 2), y: Math.round(route.label.y - size.h / 2), ...size } }),
  }
}

const sameBox = (a: Box, b: Box): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
/** Whether a block's arrows are the very ones they were: a change to anything else of it keeps its list. */
const sameLinks = (a: FreeBlock, b: FreeBlock): boolean => ('to' in a ? a.to : undefined) === ('to' in b ? b.to : undefined)
const keyOf = (from: Id, to: Id): string => `${from}>${to}`

/** An arrow with what it was made from. */
interface Kept {
  drawn: DrawnLink
  from: FreeBlock
  to: FreeBlock
  place: number
}

/**
 * Every arrow of a canvas's page drawn, kept from one version of the note to the next, as `BoardLinks` keeps a
 * flowchart's: an arrow neither of whose cards changed is given out as it was.
 */
export class CanvasLinks {
  #doc: Doc | undefined
  #page: Id | undefined
  #kept = new Map<string, Kept>()
  #drawn: DrawnLink[] = []
  #changed: Set<string> | undefined
  #blocks: Map<Id, Change> | undefined
  /** The page's blocks as they were last looked at. */
  #seen = new Map<Id, FreeBlock>()

  /** The keys of the arrows given out anew by the last update, and of those gone; undefined when every one was. */
  get changed(): ReadonlySet<string> | undefined {
    return this.#changed
  }

  /** The blocks of the page that changed, came or went in the last update; undefined when every one is to be looked at. */
  get blocksChanged(): ReadonlyMap<Id, Change> | undefined {
    return this.#blocks
  }

  link(key: string): DrawnLink | undefined {
    return this.#kept.get(key)?.drawn
  }

  /** An arrow's place among those last given out. */
  at(key: string): number | undefined {
    return this.#kept.get(key)?.place
  }

  update(doc: Doc, pageId: Id): DrawnLink[] {
    if (doc === this.#doc && pageId === this.#page) {
      this.#changed = new Set()
      this.#blocks = new Map()
      return this.#drawn
    }
    const first = this.#doc === undefined || this.#page !== pageId
    // Where no card came, went, moved or was joined differently (words typed in one), every arrow is as it was.
    const [was, page] = [first ? undefined : this.#doc!.page[pageId], doc.page[pageId]]
    const changes = was && page ? pageChanges(this.#doc!, doc, pageId, was, page) : undefined
    if (changes && [...changes.values()].every((one) => one.was && one.now && sameBox(one.was, one.now) && sameLinks(one.was, one.now))) {
      this.#doc = doc
      for (const [id, { now }] of changes) this.#seen.set(id, now!)
      this.#changed = new Set()
      this.#blocks = changes
      return this.#drawn
    }
    if (first) {
      this.#kept = new Map()
      this.#seen = new Map()
    }
    this.#doc = doc
    this.#page = pageId
    const seen = new Map<Id, FreeBlock>()
    const blocks = new Map<Id, Change>()
    for (const id of doc.page[pageId]?.free ?? []) {
      const now = doc.block.get(id)
      if (!now || !('page' in now)) continue
      seen.set(id, now)
      const was = this.#seen.get(id)
      if (was !== now) blocks.set(id, { was, now })
    }
    for (const [id, was] of this.#seen) if (!seen.has(id)) blocks.set(id, { was })
    this.#seen = seen
    this.#blocks = first ? undefined : blocks

    const kept = new Map<string, Kept>()
    const changed = new Set<string>()
    const drawn: DrawnLink[] = []
    for (const from of seen.values()) {
      linksOf(from).forEach((link, index) => {
        const to = seen.get(link.node)
        if (!to) return
        const key = keyOf(from.id, to.id)
        const had = this.#kept.get(key)
        const same = had !== undefined && had.drawn.link === link && had.drawn.index === index && sameBox(had.from, from) && sameBox(had.to, to)
        const one = same ? had.drawn : arrow(from as LinkedBlock, index, link, to)
        if (!same) changed.add(key)
        kept.set(key, { drawn: one, from, to, place: drawn.length })
        drawn.push(one)
      })
    }
    for (const key of this.#kept.keys()) if (!kept.has(key)) changed.add(key)
    this.#kept = kept
    this.#changed = first ? undefined : changed
    this.#drawn = drawn
    return drawn
  }
}

// ----- groups ---------------------------------------------------------------------------

/** Whether a block lies wholly inside a group, by their boxes. */
export const liesIn = (group: Box, block: Box): boolean => block.x >= group.x && block.y >= group.y && block.x + block.w <= group.x + group.w && block.y + block.h <= group.y + group.h

/** What lies wholly inside a group as it is now, other groups too: what goes with it when it is moved. */
export function heldBy(doc: Doc, group: AreaBlock): Id[] {
  return placedNear(doc.block, group.page, group).filter((id) => {
    const block = doc.block.get(id)
    return id !== group.id && block !== undefined && 'page' in block && liesIn(group, block)
  })
}

/**
 * The moves that take some of a canvas's blocks `dx`, `dy` along, in the note's order: a group with what lies wholly
 * inside it, a card with the ink written on it.
 */
export function moveCardOps(doc: Doc, ids: Iterable<Id>, dx: number, dy: number): Op[] {
  if (dx === 0 && dy === 0) return []
  const moving = alongWith(doc, ids)
  return [...moving]
    .sort((a, b) => doc.block.rank(a)! - doc.block.rank(b)!)
    .flatMap((id): Op[] => {
      const block = doc.block.get(id)!
      return 'page' in block ? [{ op: 'move', id, to: { page: block.page, x: block.x + dx, y: block.y + dy } }] : []
    })
}

/** Some of a canvas's blocks with what goes along when they are moved: what a group holds, the ink on a card. */
export function alongWith(doc: Doc, ids: Iterable<Id>): Set<Id> {
  const all = new Set<Id>()
  const take = (id: Id): void => {
    if (!doc.block.has(id)) return
    all.add(id)
    for (const ink of inkOn(doc.block, id)) all.add(ink)
  }
  for (const id of ids) {
    take(id)
    const block = doc.block.get(id)
    if (block?.type === 'area') for (const held of heldBy(doc, block)) take(held)
  }
  return all
}

/** Past this many groups, a canvas is read as it lies, not group by group: a file made to be slow stays quick. */
const MOST_GROUPS = 2000

/**
 * What lies on a canvas in the order it is read: top to bottom, cards joined by arrows along them as a flowchart is
 * read, and a group with what lies inside it right after it. Ink written on a card comes right after the card.
 */
export function canvasOrder(doc: Doc, page: Page): FreeBlock[] {
  const stack = new Map(page.free.map((id, i) => [id, i]))
  const order = byPlace(stack)
  const blocks = page.free.map((id): Block | undefined => doc.block.get(id)).filter((block): block is FreeBlock => block !== undefined && 'page' in block)
  const inkOn = new Map<Id, FreeBlock[]>()
  const placed: FreeBlock[] = []
  for (const block of blocks) {
    if (block.type !== 'ink' || block.on === undefined || !holdsInk(doc.block.get(block.on), true)) placed.push(block)
    else inkOn.set(block.on, [...(inkOn.get(block.on) ?? []), block])
  }
  // The groups, the largest first: a block belongs to the smallest that holds it, and of two of one size and place, the
  // one behind holds the other.
  const every = placed.filter((block): block is AreaBlock => block.type === 'area')
  const groups = every.length > MOST_GROUPS ? [] : every.sort((a, b) => b.w * b.h - a.w * a.h || stack.get(a.id)! - stack.get(b.id)!)
  const rank = new Map(groups.map((group, i) => [group.id, i]))
  const inside = new Map<Id | undefined, FreeBlock[]>()
  for (const block of placed) {
    let holder: Id | undefined
    for (let i = (rank.get(block.id) ?? groups.length) - 1; i >= 0 && holder === undefined; i--) if (liesIn(groups[i]!, block)) holder = groups[i]!.id
    const list = inside.get(holder)
    if (list) list.push(block)
    else inside.set(holder, [block])
  }
  const read = (holder: Id | undefined): FreeBlock[] => {
    const mine = inside.get(holder) ?? []
    const joined = mine.filter((block): block is LinkedBlock => isLinked(block, true))
    const units = [
      ...chartsOf(joined, order).map((chart) => ({ first: chart[0]!, blocks: alongLinks(chart) as FreeBlock[] })),
      ...mine.filter((block) => !isLinked(block, true)).map((block) => ({ first: block, blocks: [block] })),
    ]
    return units
      .sort((a, b) => order(a.first, b.first))
      .flatMap((unit) => unit.blocks)
      .flatMap((block) => [block, ...(inkOn.get(block.id) ?? []), ...(rank.has(block.id) ? read(block.id) : [])])
  }
  return read(undefined)
}

// ----- made by hand -------------------------------------------------------------------------

/** A card as it is made: 65 mm across, and 20 mm tall until its words need more. */
export const CARD = { w: 6500, h: 2000 }
/** The smallest a card is made by its corners. */
export const LEAST_CARD = { w: 1500, h: 1000 }

/** A text card with no words yet: its text (`words`) one empty paragraph, for the caret. */
export function newCardOps(page: Id, box: Box, id: Id, words: Id): Op[] {
  const at = { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) }
  return [
    { op: 'add', block: { id, r: 0, type: 'frame', page, ...at, kids: [], least: at.h } },
    { op: 'add', block: { id: words, r: 0, type: 'text', parent: id, role: 'p', indent: 0, md: '' } },
  ]
}

/** The size of a card that shows a note, or a file that can be read in it (a PDF, a video): 100 mm by 120 mm. */
export const NOTE_CARD = { w: 10000, h: 12000 }
/** The size of a card that shows a file by its name alone. */
export const FILE_CARD = { w: 6500, h: 1500 }

/** A name kept on one line, no longer than a card's name can be, never cut in the middle of a character. */
function cardName(name: string): string {
  let out = ''
  for (const char of name.replace(/\s+/gu, ' ').trim()) {
    if (out.length + char.length > MAX_EMBED_NAME) break
    out += char
  }
  return out
}

/** A card that shows a note of the library (its id), or a file kept with this note (its bytes' hash). */
export function embedOp(page: Id, box: Box, id: Id, shows: { note: Id } | { asset: string }, name: string): Op {
  const at = { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) }
  return { op: 'add', block: { id, r: 0, type: 'embed', page, ...at, ...shows, name: cardName(name) } }
}

/** The box of a card with the middle of one side at a point: where an arrow let go on the bare canvas makes one. */
export function cardAt(point: Point, side: Side, size: { w: number; h: number } = CARD): Box {
  const x = side === 'left' ? point.x : side === 'right' ? point.x - size.w : point.x - size.w / 2
  const y = side === 'top' ? point.y : side === 'bottom' ? point.y - size.h : point.y - size.h / 2
  return { x: Math.round(x), y: Math.round(y), w: size.w, h: size.h }
}

const FACING: Readonly<Record<Side, Side>> = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }

/** The side of a new card that faces back along an arrow drawn from a side of another and let go at a point. */
export function facing(from: Box, side: Side, point: Point): Side {
  const start = sidePoint(from, side)
  const [dx, dy] = [point.x - start.x, point.y - start.y]
  if (dx === 0 && dy === 0) return FACING[side]
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'top' : 'bottom'
}

/** The side of a card nearest a point: where an arrow let go on it joins. */
export function sideNear(box: Box, point: Point): Side {
  let best: Side = 'left'
  let least = Infinity
  for (const side of Side.options) {
    // Measured to the whole edge, not its middle: near the left end of a wide card's top is its top still.
    const far = side === 'top' ? Math.abs(point.y - box.y) : side === 'bottom' ? Math.abs(point.y - box.y - box.h) : side === 'left' ? Math.abs(point.x - box.x) : Math.abs(point.x - box.x - box.w)
    if (far < least) [best, least] = [side, far]
  }
  return best
}

/** How far a point lies from a box: 0 in it. */
const awayFrom = (box: Box, x: number, y: number): number => Math.hypot(Math.max(box.x - x, 0, x - box.x - box.w), Math.max(box.y - y, 0, y - box.y - box.h))
/** How far a point lies from a box's edges, in it or out of it. */
const fromEdges = (box: Box, x: number, y: number): number => awayFrom(box, x, y) || Math.min(x - box.x, box.x + box.w - x, y - box.y, box.y + box.h - y)

/**
 * What an arrow joins at a point of a canvas: the card in front there, or else the nearest card within `reach` of it, or
 * else a group whose edge passes within `reach` of it. None inside a group away from its edges, which is the bare canvas
 * still.
 */
export function cardUnder(doc: Doc, page: Id, x: number, y: number, reach = 0, except?: Id): LinkedBlock | undefined {
  const near = placedNear(doc.block, page, { x: x - reach, y: y - reach, w: 2 * reach, h: 2 * reach }).flatMap((id): LinkedBlock[] => {
    const block = id === except ? undefined : doc.block.get(id)
    return isLinked(block, true) ? [block] : []
  })
  let found: LinkedBlock | undefined
  let far = Infinity
  // Back to front, so that of two as near the one in front is found.
  for (const block of near.sort((a, b) => doc.block.rank(a.id)! - doc.block.rank(b.id)!)) {
    if (block.type === 'area') continue
    const away = awayFrom(block, x, y)
    if (away <= Math.min(far, reach)) [found, far] = [block, away]
  }
  if (found) return found
  for (const block of near) {
    if (block.type !== 'area') continue
    const away = fromEdges(block, x, y)
    if (away <= Math.min(far, reach)) [found, far] = [block, away]
  }
  return found
}

/** The room kept between a card and the next one made beside it, and between two where there is room for a new one. */
const APART = { beside: 2000, clear: 500, named: 1000 }
/** The room kept clear round a card of a size: more round one that shows a note, whose name stands over it. */
const clearOf = (size: { h: number }): number => (size.h >= NOTE_CARD.h ? APART.named : APART.clear)
/** The room a group drawn round some cards keeps on every side of them. */
export const GROUP_ROOM = 1000

/** Whether a box would lie on a card, or nearer to one than the room it keeps clear. Groups and ink leave room. */
function onCard(doc: Doc, page: Id, box: Box): boolean {
  const clear = clearOf(box)
  return placedNear(doc.block, page, { x: box.x - clear, y: box.y - clear, w: box.w + 2 * clear, h: box.h + 2 * clear }).some((id) => {
    const block = doc.block.get(id)
    if (!block || !('page' in block) || block.type === 'area' || block.type === 'ink') return false
    return block.x < box.x + box.w + clear && box.x - clear < block.x + block.w && block.y < box.y + box.h + clear && box.y - clear < block.y + block.h
  })
}

/** How many rings of places round a point are looked at for room, before anywhere right of all the cards does. */
const RINGS = 12

/**
 * The place nearest a point where a card has room: its middle there, or as few cards' widths away as there is room, to the right
 * and then below before the other ways.
 */
export function roomNear(doc: Doc, page: Id, size: { w: number; h: number }, near: Point): Box {
  const step = { x: size.w + clearOf(size), y: size.h + clearOf(size) }
  const at = (across: number, down: number): Box => ({ x: Math.round(near.x - size.w / 2) + across * step.x, y: Math.round(near.y - size.h / 2) + down * step.y, w: size.w, h: size.h })
  for (let ring = 0; ring <= RINGS; ring++) {
    const places: Box[] = []
    for (let across = -ring; across <= ring; across++) for (let down = -ring; down <= ring; down++) if (Math.max(Math.abs(across), Math.abs(down)) === ring) places.push(at(across, down))
    const far = (box: Box): number => Math.hypot(box.x + box.w / 2 - near.x, box.y + box.h / 2 - near.y)
    const free = places.sort((a, b) => far(a) - far(b) || b.x - a.x || b.y - a.y).find((box) => !onCard(doc, page, box))
    if (free) return free
  }
  let right = near.x
  for (const id of doc.page[page]?.free ?? []) {
    const block = doc.block.get(id)
    if (block && 'page' in block) right = Math.max(right, block.x + block.w)
  }
  return { x: right + APART.beside, y: Math.round(near.y - size.h / 2), ...size }
}

/**
 * Where a card goes beside another and is joined to it: level with it and to the right (`after`) or the left
 * (`before`), or under the ones there already.
 */
export function besideCard(doc: Doc, card: FreeBlock, side: 'after' | 'before', size: { w: number; h: number } = CARD): Box {
  const x = side === 'after' ? card.x + card.w + APART.beside : card.x - APART.beside - size.w
  const level = Math.round(card.y + card.h / 2 - size.h / 2)
  for (let n = 0; n < 200; n++) {
    const box = { x, y: level + n * (size.h + clearOf(size)), ...size }
    if (!onCard(doc, card.page, box)) return box
  }
  return roomNear(doc, card.page, size, { x: x + size.w / 2, y: level })
}

/** The box a group drawn round some blocks takes: what they and their ink cover, with room on every side; none for none. */
export function roundCards(doc: Doc, ids: Iterable<Id>): Box | undefined {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const id of alongWith(doc, ids)) {
    const block = doc.block.get(id)
    if (!block || !('page' in block)) continue
    left = Math.min(left, block.x)
    top = Math.min(top, block.y)
    right = Math.max(right, block.x + block.w)
    bottom = Math.max(bottom, block.y + block.h)
  }
  if (left === Infinity) return undefined
  return { x: left - GROUP_ROOM, y: top - GROUP_ROOM, w: right - left + 2 * GROUP_ROOM, h: bottom - top + 2 * GROUP_ROOM }
}

/** A colour given to some cards and groups, or taken from them (null): only those it changes. */
export function colourOps(doc: Doc, ids: Iterable<Id>, color: AnyColor | null): Op[] {
  return [...new Set(ids)].flatMap((id): Op[] => {
    const block = doc.block.get(id)
    return isLinked(block, true) && (block.color ?? null) !== color ? [{ op: 'update', id, set: { color } }] : []
  })
}

const twoOf = (doc: Doc, from: Id, to: Id): [LinkedBlock, LinkedBlock] | undefined => {
  const [a, b] = [doc.block.get(from), doc.block.get(to)]
  return isLinked(a, true) && isLinked(b, true) && from !== to && a.page === b.page ? [a, b] : undefined
}

/**
 * The change that joins two cards or groups by an arrow from one side to another. Joined that way already, the arrow
 * there takes the two sides; none when the first has as many arrows as one can, or nothing would change.
 */
export function drawArrowOps(doc: Doc, from: Id, out: Side, to: Id, into: Side): Op[] {
  const two = twoOf(doc, from, to)
  if (!two) return []
  const list = linksOf(two[0])
  const had = list.find((link) => link.node === to)
  if (had ? had.from === out && had.at === into : list.length >= MAX_LINKS) return []
  return [{ op: 'update', id: from, set: { to: had ? list.map((link) => (link === had ? { ...link, from: out, at: into } : link)) : [...list, { node: to, from: out, at: into }] } }]
}

/** A chosen arrow's end taken to a side of a card: of the one it joins already, or of another, its words and look kept. */
export function moveArrowOps(doc: Doc, from: Id, to: Id, end: 'from' | 'to', onto: Id, side: Side): Op[] {
  const two = twoOf(doc, from, to)
  const link = linksOf(two?.[0]).find((one) => one.node === to)
  if (!two || !link) return []
  const list = linksOf(two[0])
  const placed: Link = { ...link, ...(end === 'from' ? { from: side } : { at: side }) }
  if (onto === (end === 'from' ? from : to)) return (end === 'from' ? link.from : link.at) === side ? [] : [{ op: 'update', id: from, set: { to: list.map((one) => (one === link ? placed : one)) } }]
  if (end === 'to') {
    if (!twoOf(doc, from, onto) || list.some((one) => one.node === onto)) return []
    return [{ op: 'update', id: from, set: { to: list.map((one) => (one === link ? { ...placed, node: onto } : one)) } }]
  }
  const next = twoOf(doc, onto, to)
  if (!next) return []
  const theirs = linksOf(next[0])
  if (theirs.some((one) => one.node === to) || theirs.length >= MAX_LINKS) return []
  const kept = list.filter((one) => one !== link)
  return [
    { op: 'update', id: from, set: { to: kept.length > 0 ? kept : null } },
    { op: 'update', id: onto, set: { to: [...theirs, placed] } },
  ]
}
