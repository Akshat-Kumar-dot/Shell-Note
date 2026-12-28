// What a text box's size does to the note as it is typed in. A frame's `h`, a cache of its height, is written as it is
// drawn; a text too long for its page runs on over the pages after it (core's pages/run.ts), so it brings the pages it
// needs and lets go of the last ones it leaves bare. A frame that grows moves what lies below it, in its column, down
// out of its way. These changes follow from the person's own, so they join the same undo step: one undo takes back the
// typing and what came of it together, and the pages are not settled again. A note's long page has no foot: a frame
// there only grows, and what lies below it in its column, a page break too, moves down as far as it must. There, what is
// fastened to words goes with them first (fastened.ts), and a drawing is moved out of the way whole. On pages, what lies
// over words goes with them too, to the page they go to: before the texts' pages are counted, as one it leaves bare can
// then go, and once more when they came to more.
//
// A note as it was opened, or with another device's changes, is set right as it is drawn, with nothing to undo or save
// (the store's arrange): the boxes of a text made before joined into one, the pages a text needs, heights left behind.
import { apply, drawingsOf, heightOps, idTaken, isLong, joinAllParts, LEAST_ROOM, longPageOf, mayFasten, newId, pagesNeeded, partsOf, roomOnPage, runningTexts, tieOf, writingArea, type Doc, type Frame, type FreeBlock, type Id, type Op, sized, type SizedPage } from '@shellnote/core'
import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import { forgetWords } from './drawnWords.js'
import { alsoFastened, fastenedOps, fastensAll, looseThings, placeFastened, thingsPut } from './fastened.js'
import { frameEditors, onFrameDrawn } from './frame/active.js'
import { shownSize } from './geometry.js'
import { drawnText } from './running.js'
import type { EditorStore } from './store.js'

/** How far a frame's drawn height may be from its h, in document units, before h is written again: 1 mm. */
const SLACK = 100

/** The update that writes a frame's drawn height into its h, when they differ by more than 1 mm. */
export function heightOp(frame: Frame, drawn: number): Op | undefined {
  const h = Math.max(0, Math.round(drawn))
  return Math.abs(h - frame.h) > SLACK ? { op: 'update', id: frame.id, set: { h } } : undefined
}

/** How long a note's texts keep their size before it counts as drawn, once opened. */
const STILL_AFTER = 600

/** The gap kept between a growing frame and what it pushes down, at most: 5 mm. A wider gap closes first. */
const KEEP_GAP = 500

/** New ids for a change to a note, no two the same. */
export function freshIds(doc: Doc): () => Id {
  const made = new Set<Id>()
  return () => {
    const id = newId((candidate) => idTaken(doc, candidate) || made.has(candidate))
    made.add(id)
    return id
  }
}

/**
 * The moves that keep a frame growing to height `h` from running over what
 * lies below it on the page it ends on: each
 * block below it, in the same column, moves down only as far as it must,
 * keeping the gap it had, up to 5 mm; what that block then reaches moves on
 * in turn. Blocks beside the frame stay, a picture behind the text too, and so does what lies in the page's
 * bottom margin, where no text comes; what is fastened to words goes with them, and nothing moves up. When the text goes on
 * to another page, what lay below it goes there with it, still below it. A
 * frame pushed past the foot of its page's writing area goes to a page after
 * it; anything else pushed across the page's line goes on to the next page by
 * the page rule (core's settle), as the store applies these moves. A long page
 * has no foot: what is pushed there goes as far down as it must
 * (sheetRoomOps). `was` gives how far down the things that just went with
 * their words lay before: they push what lies below them too.
 */
export function roomOps(doc: Doc, frameId: Id, h: number, was: ReadonlyMap<Id, number> = new Map(), fresh: () => Id = freshIds(doc)): Op[] {
  const frame = doc.block.get(frameId)
  if (frame?.type !== 'frame') return []
  const own = sized(doc.page[frame.page]!)
  if (isLong(own)) return sheetRoomOps(doc, own, frame, h, was)
  if (h <= frame.h) return []
  // Where the text ends now, and where it will.
  const before = partsOf(doc, frame).at(-1)!
  const after = partsOf(doc, { ...frame, h }).at(-1)!
  const page = sized(doc.page[before.page]!)
  const { bottom } = writingArea(page)
  const foot = before.y + before.h
  const below = page.free
    .flatMap((id) => {
      const block = doc.block.get(id)
      return block && 'page' in block && block.id !== frameId && !stays(block) && !tieOf(block) && block.y >= foot && block.y < bottom && sideBySide(block, frame) ? [block] : []
    })
    .sort((a, b) => a.y - b.y)
  const first = below[0]
  if (!first) return []
  const to = (block: FreeBlock, onto: Id, y: number): Op => ({ op: 'move', id: block.id, to: { page: onto, x: block.x, y: Math.round(y) } })
  /** Things put on a page from `top` down as they lay, a gap wider than 5 mm between them closed to that. */
  const down = (blocks: readonly FreeBlock[], onto: Id, top: number): Op[] => {
    let by = top - blocks[0]!.y
    let end = blocks[0]!.y
    return blocks.map((block) => {
      by -= Math.max(0, block.y - end - KEEP_GAP)
      end = Math.max(end, block.y + block.h)
      return to(block, onto, block.y + by)
    })
  }
  if (after.page !== before.page) return down(below, after.page, after.y + after.h + Math.min(KEEP_GAP, first.y - foot))
  // What has grown or moved so far: its edges before and after.
  const pushers = [{ x: frame.x, w: frame.w, was: foot, now: after.y + after.h }]
  const ops: Op[] = []
  // Texts pushed past the foot of the page, and what lay below them, go to the page after when it is bare, or a new one.
  const over: FreeBlock[] = []
  for (const block of below) {
    let y = block.y
    for (const above of pushers) {
      if (sideBySide(above, block) && block.y >= above.was) y = Math.max(y, above.now + Math.min(KEEP_GAP, block.y - above.was))
    }
    if (y > block.y && (over.length > 0 || (block.type === 'frame' && y > bottom - LEAST_ROOM))) {
      over.push(block)
      continue
    }
    if (y > block.y) ops.push(to(block, page.id, y))
    pushers.push({ x: block.x, w: block.w, was: block.y + block.h, now: Math.max(block.y, y) + block.h })
  }
  if (over.length === 0) return ops
  const at = doc.pages.indexOf(page.id) + 1
  const next = doc.pages[at]
  const bare = next !== undefined && sized(doc.page[next]!).free.length === 0 && !runningTexts(doc).some((text) => partsOf(doc, text).some((part) => part.page === next))
  const onto = bare ? next : fresh()
  if (!bare) ops.unshift({ op: 'page', add: { id: onto, w: page.w, h: page.h, bg: page.bg, free: [] }, at })
  const { top } = writingArea(bare ? sized(doc.page[next]!) : page)
  return [...ops, ...down(over, onto, top)]
}

/** A picture no growing text moves: the words run over one that lies behind them, and one told to stay in its place stays. */
const stays = (block: FreeBlock): boolean => block.type === 'image' && (block.behind === true || block.fixed === true)

const sideBySide = (a: { x: number; w: number }, b: { x: number; w: number }): boolean => a.x < b.x + b.w && b.x < a.x + a.w

/**
 * roomOps on a note's long page. What moves out of the way moves as one: a drawing with all its pieces, a text box with
 * what is fastened to the words in it, which then goes with them. What lies over the words of the growing text sits on
 * them, and is not in its way; nor is a picture behind the text, or one told to stay in its place.
 */
function sheetRoomOps(doc: Doc, page: SizedPage, frame: Frame, h: number, was: ReadonlyMap<Id, number>): Op[] {
  const before = (block: FreeBlock): number => was.get(block.id) ?? block.y
  // What has grown or moved so far: its foot before and after.
  const pushers = h > frame.h ? [{ x: frame.x, w: frame.w, was: frame.y + frame.h, now: frame.y + h }] : []
  for (const [id, y] of was) {
    const block = doc.block.get(id)
    if (block && 'page' in block && !stays(block) && block.y > y) pushers.push({ x: block.x, w: block.w, was: y + block.h, now: block.y + block.h })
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
    if (id === frame.id || stays(block) || before(block) + block.h < highest) continue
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

/** How tall a frame on a long page is as it is drawn, in document units: a long page has no foot for it to pass. */
function drawnOnSheet(doc: Doc, page: SizedPage, frame: Frame): number | undefined {
  const element = document.querySelector<HTMLElement>(`.nw-frame[data-id="${CSS.escape(frame.id)}"]`)
  const sheet = element?.closest('.nw-page')?.getBoundingClientRect()
  if (!element || !sheet || sheet.width === 0) return undefined
  return (element.getBoundingClientRect().height * shownSize(doc, page).w) / sheet.width
}

/** How far past the foot of its page a text may end as it is drawn and still be on it, for the browser's own rounding: half a pixel. */
const ROUNDING = 13

/**
 * What a text box on one of a note's pages, drawn `h` tall with its last line ending at `foot`, changes: its height, the
 * pages it brings or lets go of, and the room it takes from what lies below it. Its last line's own room below it never
 * takes a text to another page. A box too low on its page to run on goes up as it grows past the paper's foot.
 */
export function textOps(doc: Doc, frame: Frame, drawn: { h: number; foot: number }, fresh: () => Id = freshIds(doc)): Op[] {
  const room = roomOnPage(doc, frame)
  const page = sized(doc.page[frame.page]!)
  if (room === 0) {
    const height = heightOp(frame, drawn.h)
    const y = Math.max(writingArea(page).top, page.h - Math.round(drawn.h))
    const up: Op[] = frame.next === undefined && y < frame.y ? [{ op: 'move', id: frame.id, to: { page: page.id, x: frame.x, y } }] : []
    return [...up, ...(height ? [height] : []), ...(height && up.length === 0 ? roomOps(doc, frame.id, Math.round(drawn.h), undefined, fresh) : [])]
  }
  const fits = drawn.foot <= room + ROUNDING
  let h = Math.max(0, Math.round(fits ? Math.min(drawn.h, room) : Math.max(drawn.h, room + 1)))
  if (Math.abs(h - frame.h) <= SLACK && pagesNeeded(doc, frame, h) === pagesNeeded(doc, frame)) h = frame.h
  const ops = heightOps(doc, frame, h, fresh)
  if (h <= frame.h) return ops
  // The room it takes is worked out with the pages it goes on to there.
  const pages = ops.filter((op) => op.op === 'page')
  return [...ops, ...roomOps(pages.length === 0 ? doc : apply(doc, pages).doc, frame.id, h, undefined, fresh)]
}

/** A text as tall as these operations make it. */
function heightIn(ops: readonly Op[], frame: Frame): Frame {
  const h = ops.flatMap((op) => (op.op === 'update' && op.id === frame.id && typeof op.set.h === 'number' ? [op.set.h] : []))[0]
  return h === undefined ? frame : { ...frame, h }
}

/** How many times a text is measured again after what its size changed: its lines break anew as it goes on to a page. */
const PASSES = 5

/**
 * A text on a note's pages set right as it is drawn: in the undo step of the change that made it so, or quietly.
 * Returns the frames pushed along, which are to be set right in turn.
 */
function settleText(store: EditorStore, id: Id, quiet: boolean): Id[] {
  const pushed = new Set<Id>()
  let turned = false
  for (let pass = 0; pass < PASSES; pass++) {
    const doc = store.doc
    const frame = doc.block.get(id)
    const drawn = frame?.type === 'frame' ? drawnText(doc, frame) : undefined
    if (frame?.type !== 'frame' || !drawn) break
    const ops = textOps(doc, frame, drawn)
    // Where nobody has changed anything, only the pages the text needs: a height that was behind is written with the
    // next change made, so that opening a note changes nothing in it.
    if (ops.length === 0 || (quiet && !ops.some((op) => op.op === 'page') && pagesNeeded(doc, frame) === pagesNeeded(doc, heightIn(ops, frame)))) break
    turned ||= ops.some((op) => op.op === 'page')
    for (const op of ops) if (op.op === 'move' && doc.block.get(op.id)?.type === 'frame' && op.id !== id) pushed.add(op.id)
    try {
      // Drawn at once, so that it is measured again as it now is, before anything is shown.
      flushSync(() => (quiet ? store.arrange(ops) : store.apply(ops, { origin: 'layout', join: true })))
    } catch (error) {
      console.warn('shellnote: the pages could not be settled', error)
      break
    }
  }
  // The caret gone on to another page with its words is kept in view.
  const editor = frameEditors.get(id)
  if (turned && !quiet && editor?.isFocused) editor.view.dispatch(editor.state.tr.scrollIntoView())
  return [...pushed]
}

/** Texts on a note's pages set right, and those they push along, each once. Returns whether any changed. */
function settlePages(store: EditorStore, ids: Iterable<Id>, quiet: boolean): boolean {
  const before = store.doc
  const left = [...ids]
  const met = new Set<Id>()
  for (let id = left.shift(); id !== undefined; id = left.shift()) {
    if (met.has(id)) continue
    met.add(id)
    left.push(...settleText(store, id, quiet))
  }
  return store.doc !== before
}

/** Settle frames on a note's long page after a change: write the drawn height, and move what lies below out of the way. */
function settle(store: EditorStore, frameIds: readonly Id[], was: ReadonlyMap<Id, number>): Id[] {
  const pushedDown: Id[] = []
  for (const id of frameIds) {
    const doc = store.doc
    const frame = doc.block.get(id)
    if (frame?.type !== 'frame') continue
    const drawn = drawnOnSheet(doc, sized(doc.page[frame.page]!), frame)
    if (drawn === undefined) continue
    const height = heightOp(frame, drawn)
    // A frame that grows moves what lies below it down, in the same undo step.
    const room = height || was.size > 0 ? roomOps(doc, id, height ? Math.max(0, Math.round(drawn)) : frame.h, was) : []
    const ops = height ? [height, ...room] : room
    if (ops.length === 0) continue
    for (const op of room) if (op.op === 'move') pushedDown.push(op.id)
    try {
      flushSync(() => store.apply(ops, { origin: 'layout', join: true }))
    } catch (error) {
      console.warn('shellnote: the page layout could not be settled', error)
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
 * new change: after undo or redo the note is as it was, and settling it again
 * would trap undo. On a note's long page, what is fastened to words is drawn by
 * them after any change, undo too, and whenever the words are drawn anew, as
 * when a picture among them loads: that is no change, and never saved for itself.
 * A text on pages that comes to be drawn, or to be drawn at another size with no
 * change of the person's, is set right quietly.
 */
export function useOverflow(store: EditorStore | undefined): void {
  useEffect(() => {
    if (!store) return
    const frames = new Set<Id>()
    const things = new Set<Id>()
    /** Texts on pages drawn anew with no change made to them. */
    const redrawn = new Set<Id>()
    /** The boxes of a text made before, one on each page, made one text. */
    const joinBefore = (): void => {
      if (longPageOf(store.doc)) return
      try {
        store.arrange(joinAllParts(store.doc))
      } catch (error) {
        console.warn('shellnote: the parts of a text could not be joined', error)
      }
    }
    let request = 0
    let lastRecorded = true
    let last = store.doc

    store.fasten = alsoFastened
    // What an older app left fastened to nothing is fastened where it lies as the note is opened, once its fonts,
    // pictures and diagrams are drawn and nothing in it has changed size for a while: on pages, those near the screen,
    // and the rest as they come there.
    const looked = new Set<Id>()
    let opening: ReturnType<typeof setTimeout> | undefined
    const open = (): void => {
      if (store.doc.pages.every((id) => looked.has(id))) return
      clearTimeout(opening)
      opening = setTimeout(() => {
        if (document.fonts.status === 'loading') {
          open()
          return
        }
        try {
          store.hold(fastenedOps(store.doc, looseThings(store.doc, looked)))
        } catch (error) {
          console.warn('shellnote: what lies on the page could not be fastened to its words', error)
        }
      }, STILL_AFTER)
    }

    const run = (): void => {
      request = 0
      const long = fastensAll(store.doc)
      if (long) watch()
      if (mayFasten(store.doc)) open()
      const was = long ? placeFastened(store) : new Map<Id, number>()
      const ids = [...frames]
      const put = [...things]
      const anew = [...redrawn].filter((id) => !lastRecorded || !frames.has(id))
      frames.clear()
      things.clear()
      redrawn.clear()
      if (!long) {
        joinBefore()
        // An undo since the change: the step to join is not this change's.
        const typed = lastRecorded && ids.length > 0
        placeFastened(store, typed)
        const settled = typed && settlePages(store, ids, false)
        if (settlePages(store, anew, true) || settled) placeFastened(store, typed)
        if (lastRecorded) fasten(store, put)
        watch()
        return
      }
      if (!lastRecorded || ids.length === 0) return
      const pushed = settle(store, ids, was)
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
      const touched = new Set<Id>()
      for (const id of change.changed) {
        const block = change.doc.block.get(id)
        if (block?.type === 'frame') touched.add(id)
        else if (block && 'parent' in block) touched.add(block.parent)
      }
      if (!longPageOf(change.doc) && change.doc.page !== before.page) {
        // A page taken out, put in or of another size under a text that runs on: it needs its pages again.
        for (const text of runningTexts(change.doc)) if (partsOf(change.doc, text).length < pagesNeeded(change.doc, text)) touched.add(text.id)
      }
      if (!change.recorded) {
        frames.clear()
        things.clear()
        if (!fastensAll(change.doc)) for (const id of touched) redrawn.add(id)
        if (mayFasten(change.doc) || redrawn.size > 0) later()
        return
      }
      for (const id of touched) frames.add(id)
      if (change.origin !== 'layout' && mayFasten(change.doc)) {
        const put = thingsPut(before, change.doc, change.changed)
        if (put.words) for (const id of put.things) things.add(id)
      }
      if (frames.size > 0) later()
    })

    // Drawn anew with no change to the note: a picture in a text loaded, a font arrived.
    const resized = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const id = target.closest<HTMLElement>('.nw-frame')?.dataset.id
        if (id !== undefined && !fastensAll(store.doc)) redrawn.add(id)
      }
      later()
    })
    const watched = new Set<Element>()
    const watch = (): void => {
      for (const element of watched) {
        if (element.isConnected) continue
        resized.unobserve(element)
        watched.delete(element)
      }
      const long = longPageOf(store.doc)
      for (const id of long ? long.free : frameEditors.keys()) {
        const words = frameEditors.get(id)?.view.dom as HTMLElement | undefined
        // On pages, the words themselves: the box of a text that runs on is as tall as its pages.
        const element = long ? words?.closest('.nw-frame') : store.doc.block.has(id) ? words : undefined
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
    // A text drawn as its page comes near the screen.
    const stopDrawn = onFrameDrawn((id) => {
      if (fastensAll(store.doc) || !store.doc.block.has(id)) return
      redrawn.add(id)
      later()
    })
    for (const id of frameEditors.keys()) if (!fastensAll(store.doc) && store.doc.block.has(id)) redrawn.add(id)
    later()
    return () => {
      stop()
      stopDrawn()
      store.fasten = undefined
      resized.disconnect()
      document.fonts.removeEventListener('loadingdone', fonts)
      cancelAnimationFrame(request)
      clearTimeout(opening)
    }
  }, [store])
}
