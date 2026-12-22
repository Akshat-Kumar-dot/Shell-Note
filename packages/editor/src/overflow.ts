// Page overflow. When a frame reaches the bottom margin,
// the blocks that no longer fit move, whole, into its continuation frame on
// the next page, linked with `next`; and a frame's `h`, a cache of its height,
// is written as it is drawn. A frame that grows moves what lies below it, in
// its column, down out of its way. Version 1 only pushes forward: it does not
// pull text or blocks back when room frees up. These changes follow from the
// person's own, so they join the same undo step: one undo takes back the
// typing and the push together, and the page does not push again. A note's
// long page has no bottom margin to reach: a frame there only grows, and what
// lies below it in its column, a page break too, moves down as far as it must.
// There, what is fastened to words goes with them first (fastened.ts), and a
// drawing is moved out of the way whole.
import { drawingsOf, idTaken, isLong, longPageOf, MARGIN, newId, tieOf, type Doc, type Frame, type FreeBlock, type Id, type Op, sized, type SizedPage } from '@shellnote/core'
import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import { forgetWords } from './drawnWords.js'
import { alsoFastened, fastenedOps, fastens, looseThings, placeFastened, thingsPut } from './fastened.js'
import { focusAt, frameEditors } from './frame/active.js'
import { shownSize } from './geometry.js'
import type { EditorStore } from './store.js'

/** How far a frame's drawn height may be from its h, in document units, before h is written again: 1 mm. */
const SLACK = 100

/**
 * The operations that push a frame's overflowing blocks into its
 * continuation frame. `bottoms` gives each block's bottom edge as drawn, in
 * document units from the top of its page. The first block stays even when it
 * alone is too tall, so nothing is pushed for ever. A frame without a
 * continuation gets one at the top of the next page, when that page is empty,
 * or of a new page after this one; it is as wide as this frame.
 */
export function overflowOps(doc: Doc, frameId: Id, bottoms: ReadonlyMap<Id, number>): Op[] {
  const frame = doc.block.get(frameId)
  if (frame?.type !== 'frame') return []
  const page = sized(doc.page[frame.page]!)
  if (isLong(page)) return []
  const limit = page.h - MARGIN
  const from = frame.kids.findIndex((id, i) => i > 0 && (bottoms.get(id) ?? 0) > limit)
  if (from === -1) return []
  const ops: Op[] = []
  let target = frame.next
  if (target === undefined) {
    const taken = new Set<Id>()
    const fresh = (): Id => {
      const id = newId((candidate) => idTaken(doc, candidate) || taken.has(candidate))
      taken.add(id)
      return id
    }
    const index = doc.pages.indexOf(page.id)
    const after = doc.pages[index + 1]
    let onto = after !== undefined && doc.page[after]!.free.length === 0 ? after : undefined
    if (onto === undefined) {
      onto = fresh()
      ops.push({ op: 'page', add: { id: onto, w: page.w, h: page.h, bg: page.bg, free: [] }, at: index + 1 })
    }
    target = fresh()
    ops.push({ op: 'add', block: { id: target, r: 0, type: 'frame', page: onto, x: frame.x, y: MARGIN, w: frame.w, h: 0, kids: [] } })
    ops.push({ op: 'update', id: frameId, set: { next: target } })
  }
  frame.kids.slice(from).forEach((id, i) => ops.push({ op: 'move', id, to: { parent: target, at: i } }))
  return ops
}

/** The update that writes a frame's drawn height into its h, when they differ by more than 1 mm. */
export function heightOp(frame: Frame, drawn: number): Op | undefined {
  const h = Math.max(0, Math.round(drawn))
  return Math.abs(h - frame.h) > SLACK ? { op: 'update', id: frame.id, set: { h } } : undefined
}

/** How long a note's texts keep their size before it counts as drawn, once opened. */
const STILL_AFTER = 600

/** The gap kept between a growing frame and what it pushes down, at most: 5 mm. A wider gap closes first. */
const KEEP_GAP = 500

/**
 * The moves that keep a frame growing to height `h` from running over what
 * lies below it on its page: each
 * block below it, in the same column, moves down only as far as it must,
 * keeping the gap it had, up to 5 mm; what that block then reaches moves on
 * in turn. Blocks beside the frame stay; nothing moves up. A frame pushed
 * stops at the foot of its page, where its own lines then flow on; anything
 * else pushed across the page's line goes on to the next page by the page rule
 * (core's settle), as the store applies these moves. A long page has no foot:
 * what is pushed there goes as far down as it must (sheetRoomOps). `was` gives
 * how far down the things that just went with their words lay before: they push
 * what lies below them too.
 */
export function roomOps(doc: Doc, frameId: Id, h: number, was: ReadonlyMap<Id, number> = new Map()): Op[] {
  const frame = doc.block.get(frameId)
  if (frame?.type !== 'frame') return []
  const page = sized(doc.page[frame.page]!)
  if (isLong(page)) return sheetRoomOps(doc, page, frame, h, was)
  if (h <= frame.h) return []
  const below = page.free
    .flatMap((id) => {
      const block = doc.block.get(id)
      return block && 'page' in block && block.id !== frameId && block.y >= frame.y + frame.h && sideBySide(block, frame) ? [block] : []
    })
    .sort((a, b) => a.y - b.y)
  // What has grown or moved so far: its edges before and after.
  const pushers = [{ x: frame.x, w: frame.w, was: frame.y + frame.h, now: frame.y + h }]
  const ops: Op[] = []
  for (const block of below) {
    let y = block.y
    for (const above of pushers) {
      if (sideBySide(above, block) && block.y >= above.was) y = Math.max(y, above.now + Math.min(KEEP_GAP, block.y - above.was))
    }
    if (block.type === 'frame') y = Math.min(y, page.h - block.h)
    if (y > block.y) ops.push({ op: 'move', id: block.id, to: { page: page.id, x: block.x, y: Math.round(y) } })
    pushers.push({ x: block.x, w: block.w, was: block.y + block.h, now: Math.max(block.y, y) + block.h })
  }
  return ops
}

const sideBySide = (a: { x: number; w: number }, b: { x: number; w: number }): boolean => a.x < b.x + b.w && b.x < a.x + a.w

/**
 * roomOps on a note's long page. What moves out of the way moves as one: a drawing with all its pieces, a text box with
 * what is fastened to the words in it, which then goes with them. What lies over the words of the growing text sits on
 * them, and is not in its way.
 */
function sheetRoomOps(doc: Doc, page: SizedPage, frame: Frame, h: number, was: ReadonlyMap<Id, number>): Op[] {
  const before = (block: FreeBlock): number => was.get(block.id) ?? block.y
  // What has grown or moved so far: its foot before and after.
  const pushers = h > frame.h ? [{ x: frame.x, w: frame.w, was: frame.y + frame.h, now: frame.y + h }] : []
  for (const [id, y] of was) {
    const block = doc.block.get(id)
    if (block && 'page' in block && block.y > y) pushers.push({ x: block.x, w: block.w, was: y + block.h, now: block.y + block.h })
  }
  if (pushers.length === 0) return []
  const highest = Math.min(...pushers.map((one) => one.was))

  /** What each thing moves with: the text box whose words it is fastened to, and what that is fastened to in turn, unless that is the growing text; else its drawing. */
  const drawings = drawingsOf(doc, was)
  const unitOf = (block: FreeBlock): string | undefined => {
    const tie = tieOf(block)
    const text = tie && doc.block.get(tie.text)
    const box = text && 'parent' in text ? doc.block.get(text.parent) : undefined
    if (box?.type === 'frame' && box.id !== frame.id) return unitOf(box)
    if (tie?.at === 'over') return undefined
    return drawings(block.id)
  }
  const units = new Map<string, FreeBlock[]>()
  for (const id of page.free) {
    const block = doc.block.get(id) as FreeBlock
    if (id === frame.id || before(block) + block.h < highest) continue
    const unit = unitOf(block)
    if (unit === undefined || unit === frame.id) continue
    const held = units.get(unit)
    if (held) held.push(block)
    else units.set(unit, [block])
  }
  const topOf = (unit: readonly FreeBlock[]): number => Math.min(...unit.map(before))
  const ops: Op[] = []
  for (const [, unit] of [...units].sort((a, b) => topOf(a[1]) - topOf(b[1]))) {
    // Only what lies wholly below something that grew is in its way: what lies beside it stays there.
    const top = topOf(unit)
    let by = 0
    for (const block of unit) {
      for (const above of pushers) {
        if (top >= above.was && sideBySide(above, block)) by = Math.max(by, above.now + Math.min(KEEP_GAP, before(block) - above.was) - block.y)
      }
    }
    by = Math.round(by)
    if (by <= 0) continue
    for (const block of unit) {
      pushers.push({ x: block.x, w: block.w, was: before(block) + block.h, now: block.y + by + block.h })
      // What hangs on a text box's words goes where they go.
      const text = doc.block.get(tieOf(block)?.text ?? '')
      if (text && 'parent' in text && text.parent !== frame.id) continue
      ops.push({ op: 'move', id: block.id, to: { page: page.id, x: block.x, y: block.y + by } })
    }
  }
  return ops
}

/**
 * A frame as drawn: its height, and its blocks' bottom edges, in document units from the top of the page. A long page
 * has no foot for its blocks to pass, so there only the height is measured: a long text's thousands of paragraphs are
 * not looked up one by one after each key.
 */
function measure(doc: Doc, frame: Frame): { height: number; bottoms: Map<Id, number> } | undefined {
  const element = document.querySelector<HTMLElement>(`.nw-frame[data-id="${CSS.escape(frame.id)}"]`)
  const sheet = element?.closest('.nw-page')?.getBoundingClientRect()
  if (!element || !sheet || sheet.width === 0) return undefined
  const page = sized(doc.page[frame.page]!)
  const scale = shownSize(doc, page).w / sheet.width
  const bottoms = new Map<Id, number>()
  for (const kid of isLong(page) ? [] : frame.kids) {
    const drawn = element.querySelector(`[data-id="${CSS.escape(kid)}"]`)
    if (drawn) bottoms.set(kid, (drawn.getBoundingClientRect().bottom - sheet.top) * scale)
  }
  return { height: element.getBoundingClientRect().height * scale, bottoms }
}

/**
 * Settle frames after a change: push what overflows, or else write the
 * drawn height. The caret moves with the block it is in.
 */
function settle(store: EditorStore, frameIds: readonly Id[], was: ReadonlyMap<Id, number>): Id[] {
  const pushedDown: Id[] = []
  for (const id of frameIds) {
    const doc = store.doc
    const frame = doc.block.get(id)
    if (frame?.type !== 'frame') continue
    const drawn = measure(doc, frame)
    if (!drawn) continue
    const pushed = overflowOps(doc, id, drawn.bottoms)
    const height = pushed.length === 0 ? heightOp(frame, drawn.height) : undefined
    // A frame that grows moves what lies below it down, in the same undo step.
    const room = pushed.length === 0 && (height || was.size > 0) ? roomOps(doc, id, height ? Math.max(0, Math.round(drawn.height)) : frame.h, was) : []
    const ops = height ? [height, ...room] : pushed.length > 0 ? pushed : room
    if (ops.length === 0) continue
    for (const op of room) if (op.op === 'move') pushedDown.push(op.id)
    // Where the caret is, in case its block is pushed along.
    const editor = frameEditors.get(id)
    const caret = editor?.isFocused ? editor.state.selection.$head : undefined
    const caretBlock = caret && caret.depth > 0 ? (caret.node(1).attrs.id as Id | null) : null
    try {
      // Drawn at once, with a new continuation frame's editor, so the caret can move before the next key.
      flushSync(() => store.apply(ops, { origin: 'layout', join: true }))
    } catch (error) {
      console.warn('shellnote: the page layout could not be settled', error)
      continue
    }
    const target = (store.doc.block.get(id) as Frame).next
    if (caret && caretBlock && target && pushed.some((op) => op.op === 'move' && op.id === caretBlock)) {
      const offset = caret.depth === 1 ? caret.parentOffset : 0
      store.focusRequest = { frame: target, block: caretBlock, offset }
      const next = frameEditors.get(target)
      if (next) focusAt(next, caretBlock, offset)
    }
  }
  return pushedDown
}

/** Fasten things to the words they lie at, in the same undo step as the change that put them there. */
function fasten(store: EditorStore, things: readonly Id[]): void {
  try {
    const ops = fastenedOps(store.doc, things)
    if (ops.length > 0) store.apply(ops, { origin: 'layout', join: true })
  } catch (error) {
    console.warn('shellnote: what was put down could not be fastened to its words', error)
  }
}

/**
 * Settle the frames a change touched as the page is next drawn. Only after a
 * new change: after undo or redo the note is as it was, and pushing again
 * would trap undo. On a note's long page, what is fastened to words is drawn by
 * them after any change, undo too, and whenever the words are drawn anew, as
 * when a picture among them loads: that is no change, and never saved for itself.
 */
export function useOverflow(store: EditorStore | undefined): void {
  useEffect(() => {
    if (!store) return
    const frames = new Set<Id>()
    const things = new Set<Id>()
    let request = 0
    let lastRecorded = true
    let last = store.doc

    store.fasten = alsoFastened
    // What an older app left fastened to nothing is fastened where it lies as the note is opened, once its fonts,
    // pictures and diagrams are drawn and nothing in it has changed size for a while.
    let opened = false
    let opening: ReturnType<typeof setTimeout> | undefined
    const open = (): void => {
      if (opened) return
      clearTimeout(opening)
      opening = setTimeout(() => {
        if (document.fonts.status === 'loading') {
          open()
          return
        }
        opened = true
        try {
          store.hold(fastenedOps(store.doc, looseThings(store.doc)))
        } catch (error) {
          console.warn('shellnote: what lies on the page could not be fastened to its words', error)
        }
      }, STILL_AFTER)
    }

    const run = (): void => {
      request = 0
      const long = fastens(store.doc)
      if (long) {
        watch()
        open()
      }
      const was = long ? placeFastened(store) : new Map<Id, number>()
      const ids = [...frames]
      const put = [...things]
      frames.clear()
      things.clear()
      // An undo since the change: the step to join is not this change's.
      if (!lastRecorded || ids.length === 0) return
      const pushed = settle(store, ids, was)
      if (!long) return
      // A text box pushed down takes what is fastened to its words with it.
      if (pushed.length > 0) placeFastened(store)
      fasten(store, [...put, ...pushed])
    }
    const later = (): void => {
      if (request === 0) request = requestAnimationFrame(run)
    }
    const stop = store.subscribe((change) => {
      const before = last
      last = change.doc
      if (change.placed) return
      lastRecorded = change.recorded
      if (!change.recorded) {
        frames.clear()
        things.clear()
        if (fastens(change.doc)) later()
        return
      }
      for (const id of change.changed) {
        const block = change.doc.block.get(id)
        if (block?.type === 'frame') frames.add(id)
        else if (block && 'parent' in block) frames.add(block.parent)
      }
      if (change.origin !== 'layout' && fastens(change.doc)) {
        const put = thingsPut(before, change.doc, change.changed)
        if (put.words) for (const id of put.things) things.add(id)
      }
      if (frames.size > 0) later()
    })

    // Drawn anew with no change to the note: a picture in a text loaded, a font arrived.
    const resized = new ResizeObserver(later)
    const watched = new Set<Element>()
    const watch = (): void => {
      for (const element of watched) {
        if (element.isConnected) continue
        resized.unobserve(element)
        watched.delete(element)
      }
      for (const id of longPageOf(store.doc)?.free ?? []) {
        const element = (frameEditors.get(id)?.view.dom as HTMLElement | undefined)?.closest('.nw-frame')
        if (!element || watched.has(element)) continue
        watched.add(element)
        resized.observe(element)
      }
    }
    const fonts = (): void => {
      forgetWords()
      later()
    }
    document.fonts.addEventListener('loadingdone', fonts)
    later()
    return () => {
      stop()
      store.fasten = undefined
      resized.disconnect()
      document.fonts.removeEventListener('loadingdone', fonts)
      cancelAnimationFrame(request)
      clearTimeout(opening)
    }
  }, [store])
}
