// The scope rule, checked on the whole note once an AI edit
// is compiled, whatever the model was told: it changes only what was
// selected, whole blocks or, inside a block, only the chosen words; and it adds
// only where it may, inside a Select box, or next to the selection.
//
// Compiling already keeps to this by construction. This is the second line:
// a mistake in code, or a reply that slipped through, is refused here before
// the note changes.
import { linksPast, type Gone } from '../board/bridge.js'
import { lettersOf } from '../markdown/range.js'
import { isEndless, isLinked, linksOf, type Block, type Doc, type Frame, type Id, type Link } from '../schema/doc.js'
import { same as sameValue } from '../sync/diff.js'
import type { Here, Selection, WordRange } from '../select/selection.js'
import { inBox, type Aliases } from './alias.js'

type Letter = { ch: string; style: string }

/** Null when an edit keeps to its scope, or what it did outside it, in words a model can act on. */
export function outsideScope(before: Doc, after: Doc, selection: Selection, aliases: Aliases): string | null {
  const whole = new Set(aliases.selected.filter((s) => s.words === undefined).map((s) => s.id))
  const pieces = new Map<Id, WordRange[]>()
  for (const s of aliases.selected) if (s.words) pieces.set(s.id, [...(pieces.get(s.id) ?? []), s.words])
  // On a canvas, a card chosen whole is chosen with all it holds, before and after.
  if (before.canvas) for (const id of [...whole]) for (const doc of [before, after]) for (const kid of kidsOf(doc.block.get(id))) whole.add(kid)
  const near = new Set(aliases.near.map((n) => n.id))
  const box = inBox(selection) ? (selection.here as Extract<Here, { page: Id }>) : undefined
  // A place marked in a text column: between two of its blocks, or at its start or end.
  const spot = selection.here !== undefined && 'parent' in selection.here ? selection.here : undefined

  if (before.title !== after.title || JSON.stringify(before.rules) !== JSON.stringify(after.rules)) {
    return 'The note\'s title and rules are not part of the selection: leave them as they are.'
  }
  if (box && JSON.stringify(before.pages) !== JSON.stringify(after.pages)) return 'New things go only into the box, never onto another page.'

  for (const id of new Set([...before.block.ids(), ...after.block.ids()])) {
    const old = before.block.get(id)
    const now = after.block.get(id)
    // A block no change touched is the very same object in both: nothing to compare.
    if (old === now) continue
    if (old && now) {
      if (same(old, now) || whole.has(id)) continue
      if (madeRoom(old, now, before, after) || joinedAnew(old, now, before, after)) continue
      if (old.type === 'frame' && now.type === 'frame') {
        // A frame changes only by its blocks coming and going, which are checked one by one.
        if (same({ ...old, kids: [] }, { ...now, kids: [] })) continue
        return 'A text column changes only by its blocks coming and going: leave the column itself as it is.'
      }
      const words = pieces.get(id)
      if (words && old.type === 'text' && now.type === 'text') {
        if (same({ ...old, md: '' }, { ...now, md: '' }) && sameOutside(old.md, now.md, words)) continue
        return `Only the chosen words of ${aliases.alias(id) ?? 'a block'} may change: the rest of its text, and the block itself, stay as they are.`
      }
      return 'Only what is selected may change: leave the other blocks as they are.'
    }
    if (old && !now) {
      if (whole.has(id)) continue
      // Ink written on a step that was removed goes with it.
      if (old.type === 'ink' && old.on !== undefined && whole.has(old.on) && after.block.get(old.on) === undefined) continue
      const words = pieces.get(id)
      // Deleting all of a block's words takes the block along.
      if (words && old.type === 'text' && onlyWords(old.md, words)) continue
      // A frame goes when all its blocks have gone; they are checked one by one.
      if (old.type === 'frame' && old.kids.every((kid) => after.block.get(kid) === undefined)) continue
      return 'Only what is selected may be removed.'
    }
    if (!old && now) {
      const problem = placed(now, before, after, whole, pieces, near, box, spot)
      if (problem) return problem
    }
  }
  return null
}

/**
 * On a board, what code does around a step that comes or goes (v1.2): steps, and the ink on them, moved aside to make
 * room; a link to a step that went, gone, or run on to where that step led (board/bridge.ts, as taking a step out
 * does); a link to a new step, and a link that now runs through new steps to where it ran before (a step put between
 * two). Never a step's words, shape or colour, nor where its links lead among the steps that stay.
 */
function madeRoom(old: Block, now: Block, before: Doc, after: Doc): boolean {
  if (old.type !== now.type || (old.type !== 'node' && old.type !== 'ink') || !('page' in now) || old.page !== now.page) return false
  const page = before.page[old.page]
  if (!page || !isEndless(page)) return false
  const lasts = (id: Id): boolean => before.block.get(id) !== undefined && after.block.get(id) !== undefined
  /** The links as they lead among the steps that stay, followed through new steps; each keeps its own words. */
  const among = (links: readonly Link[] | undefined, seen: ReadonlySet<Id>): Link[] =>
    (links ?? []).flatMap((link) => {
      if (lasts(link.node)) return [link]
      const through = before.block.get(link.node) === undefined ? after.block.get(link.node) : undefined
      if (through?.type !== 'node' || seen.has(through.id)) return []
      return among(through.to, new Set([...seen, through.id])).map((onward) => ({ ...link, node: onward.node }))
    })
  const kept = (block: Block, links = block.type === 'node' ? block.to : undefined): Record<string, unknown> => {
    const rest: Record<string, unknown> = { ...block, r: 0, x: 0, y: 0 }
    if (block.type === 'node') rest.to = among(links, new Set())
    return rest
  }
  if (sameValue(kept(old), kept(now))) return true
  const gone: Gone = (id) => {
    const step = after.block.get(id) === undefined ? before.block.get(id) : undefined
    return step?.type === 'node' ? step : undefined
  }
  return old.type === 'node' && sameValue(kept(old, linksPast(old.id, old.to ?? [], gone)), kept(now))
}

const kidsOf = (block: Block | undefined): readonly Id[] => (block?.type === 'frame' ? block.kids : [])

/**
 * On a canvas, what code does to a card or a group an edit did not choose: an arrow to a new card made, and one to a
 * card that went, gone. Never where its arrows lead among the cards that stay, nor anything else of it; a card's own
 * words are checked one by one.
 */
function joinedAnew(old: Block, now: Block, before: Doc, after: Doc): boolean {
  if (!before.canvas || !isLinked(old, true) || !isLinked(now, true)) return false
  const stays = (id: Id): boolean => before.block.get(id) !== undefined && after.block.get(id) !== undefined
  const kept = (block: Block): Record<string, unknown> => ({ ...block, r: 0, to: linksOf(block).filter((link) => stays(link.node)), ...(block.type === 'frame' ? { kids: [] } : {}) })
  return sameValue(kept(old), kept(now))
}

/** A block the same, apart from the revision it was last changed in. */
function same(a: Block, b: Block): boolean {
  return JSON.stringify({ ...a, r: 0 }) === JSON.stringify({ ...b, r: 0 })
}

/** Whether a new block stands where the AI may add: inside the box, or next to the selection. */
function placed(block: Block, before: Doc, after: Doc, whole: Set<Id>, pieces: Map<Id, WordRange[]>, near: Set<Id>, box: Extract<Here, { page: Id }> | undefined, spot?: Extract<Here, { parent: Id }>): string | null {
  if ('parent' in block) {
    // In a new frame: the frame is checked itself. In a canvas's card chosen whole, anywhere.
    if (before.block.get(block.parent) === undefined || (before.canvas && whole.has(block.parent))) return null
    const kids = (after.block.get(block.parent) as Frame).kids
    const at = kids.indexOf(block.id)
    const old = (from: number, step: number): Id | undefined => {
      for (let i = from; i >= 0 && i < kids.length; i += step) if (before.block.get(kids[i]!) !== undefined) return kids[i]
      return undefined
    }
    const previous = old(at - 1, -1)
    const following = old(at + 1, 1)
    const chosen = (id: Id | undefined): boolean => id !== undefined && (whole.has(id) || pieces.has(id))
    // Blocks that stood where the new one stands, and have gone: convert puts new blocks in the place of chosen ones.
    const was = (before.block.get(block.parent) as Frame).kids
    const from = previous === undefined ? -1 : was.indexOf(previous)
    const to = following === undefined ? was.length : was.indexOf(following)
    if (was.slice(from + 1, to < 0 ? was.length : to).some(chosen)) return null
    // At the place marked in this column: between the blocks that stood on either side of it, which an empty column has none of.
    if (spot && block.parent === spot.parent && previous === was[spot.at - 1] && following === was[spot.at]) return null
    // In a box, new blocks follow what it holds; elsewhere they may also stand before it, or next to a neighbour.
    if (box ? chosen(previous) : chosen(previous) || chosen(following) || near.has(previous ?? '') || near.has(following ?? '')) return null
    return 'A new block goes only next to what is selected.'
  }
  if (!box) return null
  const inside = block.page === box.page && block.x >= box.x && block.y >= box.y && block.x + block.w <= box.x + box.w && (block.h === 0 || block.y + block.h <= box.y + box.h)
  // Or right below a block the box holds that is placed on the page, such as a picture, in its column.
  const below = [...whole].some((id) => {
    const held = before.block.get(id)
    return held !== undefined && 'page' in held && held.page === block.page && held.x === block.x && held.w === block.w && block.y >= held.y + held.h
  })
  return inside || below ? null : 'New things go only into the box, or right below what it holds.'
}

/** Whether a block's text is only the chosen words, and spaces. */
function onlyWords(md: string, words: readonly WordRange[]): boolean {
  return lettersOf(md).every((letter, i) => /\s/u.test(letter.ch) || words.some((w) => i >= w.start && i < w.end))
}

/**
 * Whether the text outside the chosen words is the same, letter by letter and
 * formatting and all, and in the same order: the words themselves may change,
 * grow, shrink or go, and new words may follow them. Deleting whole words takes
 * one space beside them along, so a stretch of text between chosen words may
 * lose one space at either end.
 */
export function sameOutside(beforeMd: string, afterMd: string, words: readonly WordRange[]): boolean {
  const was = lettersOf(beforeMd)
  const now = lettersOf(afterMd)
  const sorted = [...words].sort((a, b) => a.start - b.start)
  const stretches: Letter[][] = []
  let at = 0
  for (const w of sorted) {
    stretches.push(was.slice(at, w.start))
    at = w.end
  }
  stretches.push(was.slice(at))

  const equal = (a: Letter, b: Letter | undefined): boolean => b !== undefined && a.ch === b.ch && a.style === b.style
  const fits = (stretch: Letter[], from: number): boolean => stretch.every((letter, i) => equal(letter, now[from + i]))
  // A stretch as it was, or without the one space a delete beside it took.
  const forms = (stretch: Letter[], first: boolean, last: boolean): Letter[][] => {
    const out = [stretch]
    const space = (letter: Letter | undefined): boolean => letter !== undefined && /\s/u.test(letter.ch)
    if (!first && space(stretch[0])) out.push(stretch.slice(1))
    if (!last && space(stretch.at(-1))) out.push(stretch.slice(0, -1))
    if (!first && !last && stretch.length > 1 && space(stretch[0]) && space(stretch.at(-1))) out.push(stretch.slice(1, -1))
    return out
  }

  // The first stretch starts the text and the last ends it; those between follow in order.
  // Each takes the form that ends earliest, which leaves the most room for the rest.
  const heads = forms(stretches[0]!, true, false).filter((form) => fits(form, 0))
  if (heads.length === 0) return false
  let pos = Math.min(...heads.map((form) => form.length))
  for (let i = 1; i < stretches.length - 1; i++) {
    let end = -1
    for (const form of forms(stretches[i]!, false, false)) {
      for (let j = pos; j + form.length <= now.length; j++) {
        if (fits(form, j)) {
          if (end < 0 || j + form.length < end) end = j + form.length
          break
        }
      }
    }
    if (end < 0) return false
    pos = end
  }
  return forms(stretches.at(-1)!, false, true).some((form) => now.length - form.length >= pos && fits(form, now.length - form.length))
}
