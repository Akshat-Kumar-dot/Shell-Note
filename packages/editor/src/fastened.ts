// The things fastened to words (core's tie/), as the note is drawn: on a note's long page whatever lies at them, on its
// pages what lies over them. Each lies by its words wherever they are drawn now, which is no change of the note and no
// step to undo; but for one whose word went to another page, which goes there with it as the pages of its text come and
// go, in the undo step of the change that brought it. What is put down or moved is fastened to the words it lies at, in
// the same undo step. A change of things alone is fastened as it is made, since the words lie where they did; one that
// changes words too, once they are drawn (overflow.ts). A paragraph the person takes out takes along what is fastened to
// it, and one cut brings it back where it is pasted.
import { fastenedPlaces, fastenOps, holdsTies, idTaken, longPageOf, mayFasten, newId, pageOps, runsOn, shownWords, sizedPage, textsAt, tieOf, wentWith, type Block, type Doc, type FastenedBlock, type Id, type Op } from '@shellnote/core'
import { drawnWords } from './drawnWords.js'
import { frameEditors } from './frame/active.js'
import { ownRows } from './pushed.js'
import type { EditorStore } from './store.js'

/** How far a thing may lie from where its words say before it is drawn again: 0.2 mm, more than measuring ever errs. */
const NEAR = 20

/** Whether a note is one long page whose things are fastened to the words they lie at, over, beside and below them. */
export const fastensAll = (doc: Doc): boolean => mayFasten(doc) && longPageOf(doc) !== undefined

/**
 * Draw each fastened thing by its words as they are drawn now. Returns how far down each that moved lay before. `after`:
 * whether the words moved by a change the person can undo, in whose step a thing goes with its word to another page.
 */
export function placeFastened(store: EditorStore, after = false): Map<Id, number> {
  const was = new Map<Id, number>()
  if (!mayFasten(store.doc) || !holdsTies(store.doc.block)) return was
  const places = fastenedPlaces(store.doc, drawnWords(store.doc), NEAR)
  for (const id of places.keys()) was.set(id, (store.doc.block.get(id) as Block & { y: number }).y)
  const ops = pageOps(store.doc, places)
  if (ops.length > 0 && after) store.apply(ops, { origin: 'layout', join: true })
  else if (ops.length > 0) store.arrange(ops)
  store.place(places)
  return was
}

/** A picture put behind the text or in front of it, or told to stay in its place or to move with the words. */
const laidOtherwise = (was: Block, now: Block): boolean => was.type === 'image' && now.type === 'image' && 'page' in was && 'page' in now && (was.behind !== now.behind || was.fixed !== now.fixed)

/** What a change did, for fastening: the things it put down or changed the box of, or how they lie, and whether any words changed or were set anew. */
export function thingsPut(before: Doc, after: Doc, changed: Iterable<Id>): { things: Id[]; words: boolean } {
  const things: Id[] = []
  let words = false
  for (const id of changed) {
    const was = before.block.get(id)
    const now = after.block.get(id)
    const block = now ?? was
    if (!block) continue
    if ('parent' in block || (was && 'parent' in was)) words = true
    if (block.type === 'frame') {
      if (!now || was?.type !== 'frame' || now.type !== 'frame' || now.kids !== was.kids || now.w !== was.w) words = true
    } else if (block.type !== 'ink' && block.type !== 'image' && block.type !== 'math' && block.type !== 'diagram') continue
    if (!now || !('page' in now)) continue
    if (!was || !('page' in was) || now.page !== was.page || now.x !== was.x || now.y !== was.y || (now.type !== 'frame' && (now.w !== was.w || now.h !== was.h)) || laidOtherwise(was, now)) things.push(id)
  }
  return { things, words }
}

/** Who takes out only what is asked for: what the person drew stays, whatever words an AI or a command takes away. */
const NOT_BY_HAND: ReadonlySet<string | undefined> = new Set(['ai', 'agent', 'terminal', 'layout'])

/** What was fastened to the paragraphs last cut, by their words, until something else is copied or cut. */
let cut: { words: string; things: readonly FastenedBlock[] }[] = []
/** What is done with the clipboard while the change it makes goes through. */
let clipboard: 'cut' | 'paste' | undefined

/** A text's words are being cut, copied or pasted: said just before the change they make, if any. */
export function withClipboard(what: 'cut' | 'copy' | 'paste'): void {
  if (what !== 'paste') cut = []
  clipboard = what === 'copy' ? undefined : what
  // The editor makes its change within the same event.
  queueMicrotask(() => (clipboard = undefined))
}

/**
 * What a change does besides to things fastened to words: those of paragraphs the person took out go with them, those of
 * paragraphs cut before and pasted now come back with them, and things put down among words that lie as they are drawn
 * are fastened to them.
 */
export function alsoFastened(before: Doc, after: Doc, changed: readonly Id[], origin: string | undefined): Op[] {
  if (!mayFasten(after)) return []
  const ops: Op[] = []
  if (!NOT_BY_HAND.has(origin)) {
    const went = wentWith(before, after, changed, clipboard === 'cut')
    for (const things of went.values()) for (const thing of things) if (after.block.has(thing.id)) ops.push({ op: 'remove', id: thing.id })
    if (clipboard === 'cut') cut = [...went].map(([id, things]) => ({ words: shownWords(before.block.get(id)), things }))
    if (clipboard === 'paste') ops.push(...pastedOps(before, after, changed))
  }
  if (ops.length > 0) return ops
  const put = thingsPut(before, after, changed)
  return put.words ? [] : fastenedOps(after, put.things)
}

/** The operations that bring back what was fastened to paragraphs cut, by the words now pasted. */
function pastedOps(before: Doc, after: Doc, changed: readonly Id[]): Op[] {
  const ops: Op[] = []
  const taken = new Set<Id>()
  const left = cut.filter(({ words }) => words !== '')
  for (const id of changed) {
    const text = after.block.get(id)
    const box = text?.type === 'text' ? after.block.get(text.parent) : undefined
    if (text?.type !== 'text' || box?.type !== 'frame') continue
    const words = shownWords(text)
    const at = left.findIndex((one) => words.includes(one.words) && !shownWords(before.block.get(id)).includes(one.words))
    if (at === -1) continue
    const [one] = left.splice(at, 1)
    const from = words.indexOf(one!.words)
    for (const thing of one!.things) {
      // A picture of another note, beside this one, is not among this note's.
      if (thing.type === 'image' && !Object.hasOwn(after.asset, thing.asset)) continue
      const fresh = newId((candidate) => idTaken(after, candidate) || taken.has(candidate))
      taken.add(fresh)
      const tie = thing.tie!
      // On pages, only what lay over the words.
      if (tie.at !== 'over' && !longPageOf(after)) continue
      ops.push({ op: 'add', block: { ...thing, id: fresh, r: 0, page: box.page, tie: { ...tie, text: id, ...(tie.char === undefined ? {} : { char: tie.char + from }) } } })
    }
  }
  return ops
}

/** The operations that fasten these things to the words they lie at, as the words are drawn now. */
export function fastenedOps(doc: Doc, things: readonly Id[]): Op[] {
  return things.length === 0 || !mayFasten(doc) ? [] : fastenOps(doc, drawnWords(doc), things)
}

/**
 * The things that lie fastened to nothing, as in a note an older app wrote, on the pages not `looked` at yet whose texts
 * are drawn, which then count as looked at. A browser that cannot put a text in rows ends its pages at other lines than
 * the app that wrote the note did: where a text runs on through a page there, what lies over which word is not known.
 */
export function looseThings(doc: Doc, looked: Set<Id>): Id[] {
  return doc.pages.flatMap((id) => {
    if (looked.has(id)) return []
    const texts = textsAt(doc, id).map(({ text }) => text)
    if (texts.some((text) => !frameEditors.has(text.id))) return []
    looked.add(id)
    return !ownRows() && texts.some((text) => runsOn(doc, text)) ? [] : (sizedPage(doc.page[id])?.free ?? []).filter((thing) => !tieOf(doc.block.get(thing)))
  })
}
