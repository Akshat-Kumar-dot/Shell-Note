// A text that runs on through a note's pages. A text box taller than the room on its page goes on over the pages after
// it, as one box: the last lines of a page, then the first lines of the next, as in any word processor. Nothing but its
// height says so: `h` counts the writing areas it goes through, one after another, without the margins and the gaps
// between them, so which pages it covers, and how far down the last of them, is worked out here from the note alone. It
// runs on over pages of its own size only.
//
// Where the lines themselves go is the page view's to say, as it draws them; what is asked here of a text's blocks
// (which of them begin on a page) is asked with where they lie in it (`Lay`), measured there, or estimated.
//
// Notes made before had a box on each page, each naming the one it went on in (`next`): joinParts makes them one.
import { apply } from '../apply.js'
import { isLong, sizedPage, type Doc, type Frame, type Id, type SizedPage } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import { linesTogether } from './cut.js'
import { estimatedLines } from './estimate.js'
import { writingArea } from './settle.js'

/** A text box runs on only from where at least this much of its page's writing area is left for it: 10 mm. */
export const LEAST_ROOM = 1000

/** A page's part of a text: where it begins on the page, and how far down it goes there. */
export interface TextPart {
  page: Id
  y: number
  h: number
}

/** Where each block of a text lies in it, from the top of the box, counted as the box's height is: through the writing areas. */
export type Lay = (frame: Frame) => ReadonlyMap<Id, { top: number; bottom: number }>

/**
 * What a text leaves at the foot of each page it runs on from, its first page's first: how much room is left there
 * below its last line, and the block that begins the next page, when a block does and not a later line of one.
 */
export type Feet = (frame: Frame) => readonly { left: number; next?: Id | undefined }[]

/** How tall a page's writing area is. */
export function writingHeight(page: Pick<SizedPage, 'h'>): number {
  const { top, bottom } = writingArea(page)
  return bottom - top
}

/** The room a text box has on its own page, from its top to the foot of the writing area; 0 where it cannot run on. */
export function roomOnPage(doc: Doc, frame: Frame): number {
  const page = sizedPage(doc.page[frame.page])
  // An endless sheet has no foot, and a box that names the one it goes on in keeps to its page.
  if (!page || isLong(page) || frame.next !== undefined) return 0
  const room = writingArea(page).bottom - frame.y
  return room >= LEAST_ROOM ? room : 0
}

/** Whether a text box runs on past its page. */
export function runsOn(doc: Doc, frame: Frame): boolean {
  const room = roomOnPage(doc, frame)
  return room > 0 && frame.h > room
}

const samePaper = (a: SizedPage, b: SizedPage): boolean => a.w === b.w && a.h === b.h

/** How many pages a text box of height `h` needs, its own page the first. */
export function pagesNeeded(doc: Doc, frame: Frame, h = frame.h): number {
  const room = roomOnPage(doc, frame)
  if (room === 0 || h <= room) return 1
  return 1 + Math.ceil((h - room) / writingHeight(sizedPage(doc.page[frame.page])!))
}

/** The parts of a text box, page by page: one for a box that stays on its page. A page of another size ends it. */
export function partsOf(doc: Doc, frame: Frame): TextPart[] {
  const room = roomOnPage(doc, frame)
  if (room === 0 || frame.h <= room) return [{ page: frame.page, y: frame.y, h: frame.h }]
  const own = sizedPage(doc.page[frame.page])!
  const { top } = writingArea(own)
  const tall = writingHeight(own)
  const rows: TextPart[] = [{ page: own.id, y: frame.y, h: room }]
  let left = frame.h - room
  for (let i = doc.pages.indexOf(own.id) + 1; left > 0 && i < doc.pages.length; i++) {
    const page = sizedPage(doc.page[doc.pages[i]!])
    if (!page || !samePaper(own, page)) break
    rows.push({ page: page.id, y: top, h: Math.min(left, tall) })
    left -= tall
  }
  return rows
}

/** The text boxes of a note that run on past their pages. */
export function runningTexts(doc: Doc): Frame[] {
  const out: Frame[] = []
  for (const id of doc.pages) {
    for (const free of doc.page[id]?.free ?? []) {
      const block = doc.block.get(free)
      if (block?.type === 'frame' && runsOn(doc, block)) out.push(block)
    }
  }
  return out
}

/** The text boxes with a part on a page: those placed on it, back to front, then those that run on to it from pages before. */
export function textsOn(doc: Doc, id: Id): { frame: Frame; part: TextPart }[] {
  const out: { frame: Frame; part: TextPart }[] = []
  const own = sizedPage(doc.page[id])
  for (const free of own?.free ?? []) {
    const block = doc.block.get(free)
    if (block?.type === 'frame') out.push({ frame: block, part: partsOf(doc, block)[0]! })
  }
  for (const frame of runningTexts(doc)) {
    const part = frame.page === id ? undefined : partsOf(doc, frame).find((one) => one.page === id)
    if (part) out.push({ frame, part })
  }
  return out
}

/**
 * Where each block of a text lies in it, estimated from its words, for what never draws the note (the MCP server, the
 * agent): a line that would pass the foot of a page goes to the top of the next.
 */
export function estimatedLay(doc: Doc): Lay {
  const lines = estimatedLines(doc)
  return (frame) => {
    const lies = new Map<Id, { top: number; bottom: number }>()
    const page = sizedPage(doc.page[frame.page])
    const room = roomOnPage(doc, frame)
    const tall = page && room > 0 ? writingHeight(page) : Infinity
    let foot = room > 0 ? room : Infinity
    let head = 0
    let pushed = 0
    const own = lines(frame)
    for (const together of linesTogether(doc, own)) {
      while (together.top + pushed >= foot || (together.bottom + pushed > foot && together.top + pushed > head)) {
        pushed += Math.max(0, foot - together.top - pushed)
        head = foot
        foot += tall
      }
      for (const line of own.slice(together.from, together.to + 1)) {
        const at = lies.get(line.block)
        if (at) at.bottom = line.bottom + pushed
        else lies.set(line.block, { top: line.top + pushed, bottom: line.bottom + pushed })
      }
    }
    return lies
  }
}

/** Where a text box's part on a page begins and ends, in the box, `at` the page's place after the box's own page. */
function partOn(doc: Doc, frame: Frame, at: number): { from: number; to: number } {
  const room = roomOnPage(doc, frame)
  const tall = writingHeight(sizedPage(doc.page[frame.page])!)
  return at === 0 ? { from: 0, to: room } : { from: room + (at - 1) * tall, to: room + at * tall }
}

/**
 * The page each block of a text begins on. `drawn`: the page a block is drawn on, for the blocks it knows; where the
 * others begin is estimated from their words, never before a drawn one above them nor after a drawn one below.
 */
export function pagesOfKids(doc: Doc, frame: Frame, lay: Lay = estimatedLay(doc), drawn?: (kid: Id) => Id | undefined): Map<Id, Id> {
  const rows = partsOf(doc, frame).map((part) => part.page)
  const out = new Map<Id, Id>()
  if (rows.length === 1) {
    for (const kid of frame.kids) out.set(kid, frame.page)
    return out
  }
  const seen = frame.kids.map((kid) => rows.indexOf(drawn?.(kid) ?? ''))
  // The estimate is made only where the drawing leaves one out.
  const lies = seen.includes(-1) ? lay(frame) : undefined
  const { to } = partOn(doc, frame, 0)
  const tall = writingHeight(sizedPage(doc.page[frame.page])!)
  let from = 0
  frame.kids.forEach((kid, i) => {
    let row = seen[i]!
    if (row === -1) {
      const top = lies?.get(kid)?.top ?? 0
      const next = seen.slice(i + 1).find((one) => one !== -1) ?? rows.length - 1
      row = Math.min(next, top < to ? 0 : 1 + Math.floor((top - to) / tall))
    }
    from = Math.max(from, Math.min(row, rows.length - 1))
    out.set(kid, rows[from]!)
  })
  return out
}

/** The page a block is on: its own; its text's; or, of a text that runs on through pages, the one it begins on. */
export function pageOfBlock(doc: Doc, id: Id, drawn?: (kid: Id) => Id | undefined): Id | undefined {
  const block = doc.block.get(id)
  if (!block) return undefined
  if ('page' in block) return block.page
  const frame = doc.block.get(block.parent)
  if (frame?.type !== 'frame') return undefined
  return runsOn(doc, frame) ? (drawn?.(id) ?? pagesOfKids(doc, frame).get(id)) : frame.page
}

/** Which pages a text that runs on goes through, by number, for whoever reads the note without seeing it: [1, 3]. */
export function pagesSpan(doc: Doc, frame: Frame): [number, number] | undefined {
  if (!runsOn(doc, frame)) return undefined
  const first = doc.pages.indexOf(frame.page) + 1
  const last = first + partsOf(doc, frame).length - 1
  return last > first ? [first, last] : undefined
}

/** Whether a page holds nothing of its own: nothing placed on it, no text box, no video's mark. */
function empty(doc: Doc, id: Id): boolean {
  const page = sizedPage(doc.page[id])
  return page !== undefined && page.free.length === 0 && !(doc.clips ?? []).some((clip) => clip.page === id)
}

/**
 * A text box now as tall as `h` as it is drawn. The pages it goes on to, past those it covered: the page after, when it
 * is of its size and holds nothing of its own; else a new page like the text's own, put in before it. The pages it no
 * longer reaches go, when they are the note's last and hold nothing: they were there for it. Then its height is written.
 */
export function heightOps(doc: Doc, frame: Frame, h: number, fresh: () => Id): Op[] {
  const own = sizedPage(doc.page[frame.page])
  if (!own) return []
  const ops: Op[] = []
  const home = doc.pages.indexOf(own.id)
  const covered = partsOf(doc, frame).length
  const need = pagesNeeded(doc, frame, h)
  const ids = [...doc.pages]
  for (let i = covered; i < need; i++) {
    const at = home + i
    const after = sizedPage(doc.page[ids[at] ?? ''])
    if (after && samePaper(own, after) && empty(doc, after.id)) continue
    const id = fresh()
    ops.push({ op: 'page', add: { id, w: own.w, h: own.h, bg: own.bg, free: [] }, at })
    ids.splice(at, 0, id)
  }
  const others = need < covered ? runningTexts(doc).filter((text) => text.id !== frame.id) : []
  for (let i = covered - 1; i >= need; i--) {
    const id = doc.pages[home + i]!
    if (home + i !== ids.length - 1 || !empty(doc, id) || others.some((text) => partsOf(doc, text).some((row) => row.page === id))) break
    ops.push({ op: 'page', remove: id })
    ids.pop()
  }
  if (h !== frame.h) ops.push({ op: 'update', id: frame.id, set: { h } })
  return ops
}

/**
 * The texts that run on across the line between page `index - 1` and page `index` parted there: the blocks from the
 * first that reaches past the line go into a box of their own at the top of page `index`. A block begun above the line
 * goes with them, whole, unless it is the text's first.
 */
export function partTexts(doc: Doc, index: number, lay: Lay, fresh: () => Id): Op[] {
  const ops: Op[] = []
  const onto = sizedPage(doc.page[doc.pages[index] ?? ''])
  if (!onto) return ops
  for (const frame of runningTexts(doc)) {
    const at = index - doc.pages.indexOf(frame.page)
    if (at < 1 || at >= partsOf(doc, frame).length) continue
    const line = partOn(doc, frame, at).from
    const lies = lay(frame)
    const from = frame.kids.findIndex((kid, i) => i > 0 && (lies.get(kid)?.bottom ?? 0) > line)
    if (from === -1) continue
    const top = Math.min(line, lies.get(frame.kids[from]!)!.top)
    const id = fresh()
    ops.push({ op: 'add', block: { id, r: 0, type: 'frame', page: onto.id, x: frame.x, y: writingArea(onto).top, w: frame.w, h: Math.max(0, frame.h - line), kids: [] } })
    frame.kids.slice(from).forEach((kid, i) => ops.push({ op: 'move', id: kid, to: { parent: id, at: i } }))
    ops.push({ op: 'update', id: frame.id, set: { h: top } })
  }
  return ops
}

/**
 * A page put in at `at` in the page list, like the one before it (the first page's like the first), blank: a text that
 * ran on there is parted, and goes on after it.
 */
export function insertPageOps(doc: Doc, at: number, lay: Lay, fresh: () => Id): Op[] {
  const like = sizedPage(doc.page[doc.pages[Math.max(0, at - 1)] ?? ''])
  if (!like) return []
  return [...partTexts(doc, at, lay, fresh), { op: 'page', add: { id: fresh(), w: like.w, h: like.h, bg: like.bg, free: [] }, at }]
}

/**
 * A page taken out, with what is placed on it and the words that begin on it: never the rest of a text that runs on
 * through it. A text that began on it goes on from the page after.
 */
export function removePageOps(doc: Doc, id: Id, lay: Lay): Op[] {
  const ops: Op[] = []
  const index = doc.pages.indexOf(id)
  for (const frame of runningTexts(doc)) {
    const rows = partsOf(doc, frame)
    const at = index - doc.pages.indexOf(frame.page)
    if (at < 0 || at >= rows.length) continue
    const { from, to } = partOn(doc, frame, at)
    const lies = lay(frame)
    const here = frame.kids.filter((kid) => {
      const top = lies.get(kid)?.top ?? 0
      return top >= from && top < to
    })
    const next = doc.pages[index + 1]
    // All its words are on the page, or it has no page to go on to: a box that began there goes with the page.
    if (at === 0 && (here.length === frame.kids.length || next === undefined)) continue
    for (const kid of here) ops.push({ op: 'remove', id: kid })
    if (at === 0) ops.push({ op: 'move', id: frame.id, to: { page: next!, x: frame.x, y: writingArea(sizedPage(doc.page[next!])!).top } })
    ops.push({ op: 'update', id: frame.id, set: { h: Math.max(0, frame.h - Math.min(frame.h, to) + from) } })
  }
  // A text of a note made before, going on from page to page in boxes of its own, ends before this one.
  const gone = new Set(sizedPage(doc.page[id])?.free ?? [])
  for (const block of doc.block.list()) {
    if (block.type === 'frame' && block.page !== id && block.next !== undefined && gone.has(block.next)) ops.push({ op: 'update', id: block.id, set: { next: null } })
  }
  ops.push({ op: 'page', remove: id })
  return ops
}

/** A page moved to `to` in the page list (counted without it), with the words on it: a text that runs on through it is parted at its top and its foot. */
export function movePageOps(doc: Doc, id: Id, to: number, lay: Lay, fresh: () => Id): Op[] {
  const index = doc.pages.indexOf(id)
  // The foot first: the text above it keeps its box, so its top can be parted by the same measures.
  const foot = partTexts(doc, index + 1, lay, fresh)
  const then = foot.length === 0 ? doc : apply(doc, foot).doc
  return [...foot, ...partTexts(then, index, (frame) => lay(doc.block.get(frame.id) as Frame), fresh), { op: 'page', move: id, to }]
}

/**
 * The parts of a text made before, a box on each page naming the one it goes on in, made one box that runs on: the
 * blocks of each part go into the first, and the parts go. A part moved elsewhere (another place across, another width, a
 * page further on, lower on its page) is a text of its own from there. None for a box that is no part of any.
 */
export function joinParts(doc: Doc, id: Id): Op[] {
  const before = new Map<Id, Frame>()
  for (const block of doc.block.list()) if (block.type === 'frame' && block.next !== undefined) before.set(block.next, block)
  let head = doc.block.get(id)
  if (head?.type !== 'frame' || (head.next === undefined && !before.has(id))) return []
  const seen = new Set<Id>([id])
  for (let up = before.get(head.id); up && !seen.has(up.id); up = before.get(up.id)) {
    seen.add(up.id)
    head = up
  }
  const ops: Op[] = []
  let text = head
  let last = head
  let count = head.kids.length
  let h = head.h
  let joined = false
  const close = (): void => {
    if (joined) ops.push({ op: 'update', id: text.id, set: { h } })
  }
  const met = new Set<Id>([head.id])
  for (let part = head.next === undefined ? undefined : doc.block.get(head.next); part?.type === 'frame' && !met.has(part.id); part = part.next === undefined ? undefined : doc.block.get(part.next)) {
    met.add(part.id)
    const own = sizedPage(doc.page[text.page])!
    const page = sizedPage(doc.page[part.page])!
    const room = writingArea(own).bottom - text.y
    const step = doc.pages.indexOf(part.page) - doc.pages.indexOf(last.page)
    const goesOn = part.x === text.x && part.w === text.w && step === 1 && samePaper(own, page) && part.y === writingArea(page).top && room >= LEAST_ROOM
    if (goesOn) {
      part.kids.forEach((kid, i) => ops.push({ op: 'move', id: kid, to: { parent: text.id, at: count + i } }))
      ops.push({ op: 'remove', id: part.id })
      if (part.kids.length > 0) {
        const pages = doc.pages.indexOf(part.page) - doc.pages.indexOf(text.page)
        h = room + (pages - 1) * writingHeight(own) + Math.max(1, part.h)
      }
      count += part.kids.length
      joined = true
    } else {
      close()
      // A part joined went with the name of the one after it.
      if (!joined) ops.push({ op: 'update', id: text.id, set: { next: null } })
      text = part
      count = part.kids.length
      h = part.h
      joined = false
    }
    last = part
  }
  close()
  return ops
}

/** joinParts for every text of a note that a box on each page holds: none for a note made since. */
export function joinAllParts(doc: Doc): Op[] {
  const next = new Set<Id>()
  const linked = doc.block.list().filter((block): block is Frame => block.type === 'frame' && block.next !== undefined)
  for (const frame of linked) next.add(frame.next!)
  return linked.filter((frame) => !next.has(frame.id)).flatMap((frame) => joinParts(doc, frame.id))
}

/**
 * The text a box at the top of a page's writing area carries on from: one of its place and width across, of the same
 * paper, that ends on the page before. The lowest, when there are more.
 */
export function textBefore(doc: Doc, frame: Frame): Frame | undefined {
  const page = sizedPage(doc.page[frame.page])
  const index = doc.pages.indexOf(frame.page)
  const above = doc.pages[index - 1]
  if (!page || isLong(page) || index < 1 || frame.y !== writingArea(page).top || frame.next !== undefined) return undefined
  let best: { frame: Frame; y: number } | undefined
  for (const block of doc.block.list()) {
    if (block.type !== 'frame' || block.id === frame.id || block.next !== undefined || block.x !== frame.x || block.w !== frame.w) continue
    const own = sizedPage(doc.page[block.page])
    const row = partsOf(doc, block).at(-1)!
    if (!own || !samePaper(own, page) || row.page !== above || roomOnPage(doc, block) === 0) continue
    if (!best || row.y > best.y) best = { frame: block, y: row.y }
  }
  return best?.frame
}

/** A box's blocks taken into the text it carries on from, after that text's own; the box goes. */
export function joinTexts(doc: Doc, text: Frame, part: Frame): Op[] {
  const pages = doc.pages.indexOf(part.page) - doc.pages.indexOf(text.page)
  const own = sizedPage(doc.page[text.page])!
  const h = part.kids.length === 0 ? text.h : roomOnPage(doc, text) + (pages - 1) * writingHeight(own) + Math.max(1, part.h)
  return [
    ...part.kids.map((kid, i): Op => ({ op: 'move', id: kid, to: { parent: text.id, at: text.kids.length + i } })),
    { op: 'remove', id: part.id },
    ...(h === text.h ? [] : [{ op: 'update', id: text.id, set: { h } } satisfies Op]),
  ]
}
