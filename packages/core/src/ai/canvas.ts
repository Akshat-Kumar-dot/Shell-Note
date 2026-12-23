// What the app's AI makes on a canvas: a flowchart's operations on its cards and groups (protocol v1.2). A new card goes
// beside the card it follows and is joined to it, or where the person is looking; a flowchart becomes a map of cards;
// an arrow joins two cards or groups; a card's words are written over whole. Code does every place, as on a flowchart.
import { colourOps } from '../board/canvas.js'
import { cardHolding, cardSize, joinBeside, mapOps, placeCard, rewriteCardOps, wordCardOps, type Beside } from '../board/cards.js'
import { cardWords, type CardWords } from '../board/cardText.js'
import { readFlowchart } from '../board/mermaid.js'
import { linkingTo } from '../draft.js'
import { parseInline, plainText } from '../markdown/inline.js'
import { isLinked, linksOf, MAX_AREA_NAME, MAX_LABEL, MAX_LINKS, type AnyColor, type AreaBlock, type Block, type Doc, type Frame, type Id, type Link, type LinkedBlock } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import type { AiOpOf } from '../schema/protocol.js'
import { ValidationError } from '../validate/errors.js'

const teach = (hint: string): ValidationError => new ValidationError('wrong_type', hint)

/** What a card is, for an error: a picture, a formula, a note… */
export const cardIs = (block: LinkedBlock): string =>
  block.type === 'frame' ? 'a card' : block.type === 'area' ? 'a group' : block.type === 'embed' ? (block.note === undefined ? 'a file' : 'a note of the library') : block.type === 'image' ? 'a picture' : block.type === 'math' ? 'a formula' : 'a diagram'

/** Text at most `most` long on one line, never cutting a character in two. */
function cut(text: string, most: number): string {
  let out = ''
  for (const char of text.replace(/\s+/gu, ' ').trim()) {
    if (out.length + char.length > most) break
    out += char
  }
  return out.trim()
}

/** Where new things go on the canvas. */
export interface CanvasPlace {
  page: Id
  /** The card or group they come after or before, by the alias the model named it. */
  beside?: Beside & { alias: string }
  near?: { x: number; y: number }
}

/** A new card with these words, joined to the one it is beside; or a formula or a diagram, which is a card by itself. */
export function newCard(doc: Doc, place: CanvasPlace, words: readonly CardWords[], newId: () => Id): Op[] {
  const id = newId()
  const only = words.length === 1 ? words[0]! : undefined
  const alone = only?.type === 'math' || only?.type === 'diagram' ? only : undefined
  const size = alone ? (alone.type === 'math' ? { w: 8000, h: 2000 } : { w: 12_000, h: 7000 }) : cardSize(words)
  const box = placeCard(doc, place.page, size, place.beside, place.near)
  const join = joinBeside(place.beside, id)
  if (!join) throw new ValidationError('bad_value', `${place.beside!.alias} leads to ${MAX_LINKS} cards already, the most a card has.`)
  const add = alone ? [{ op: 'add', block: { ...alone, id, r: 0, page: place.page, x: Math.round(box.x), y: Math.round(box.y), w: size.w, h: size.h } as Block } as Op] : wordCardOps(place.page, box, id, words, newId)
  return [...add, ...join]
}

/** A map of cards joined by arrows, read from a flowchart's Mermaid; what does not read is said line by line. */
export function newMap(doc: Doc, place: CanvasPlace, src: string, newId: () => Id): Op[] {
  return mapOps(doc, place.page, readFlowchart(src), newId, place.near).ops
}

/** An arrow from one card or group to another: made, its words and look changed when sent again, taken away with on: false. */
export function arrowOps(op: AiOpOf<'link'>, from: Block, to: Block, doc: Doc): Op[] {
  // Words chosen in a card stand for the card.
  const a = cardHolding(doc, from.id)
  const b = cardHolding(doc, to.id)
  if (!a || !b) throw teach(`${a ? op.to : op.from} is handwriting: an arrow joins two cards or groups.`)
  if (a.id === b.id) throw new ValidationError('bad_value', 'A card does not point to itself: choose another card as "to".')
  const list = linksOf(a)
  const had = list.findIndex((link) => link.node === b.id)
  if (op.on === false) {
    if (had < 0) return []
    const kept = list.filter((_, i) => i !== had)
    return [{ op: 'update', id: a.id, set: { to: kept.length > 0 ? kept : null } }]
  }
  if (had < 0 && list.length >= MAX_LINKS) throw new ValidationError('bad_value', `${op.from} leads to ${MAX_LINKS} cards already, the most a card has.`)
  const made: Record<string, unknown> = { ...(list[had] ?? {}), node: b.id }
  if (op.label !== undefined) {
    const label = cut(op.label, MAX_LABEL)
    if (label === '') delete made.label
    else made.label = label
  }
  // A canvas's arrow is a curve unless it is straight.
  if (op.path === 'straight') made.path = 'straight'
  else if (op.path === 'curved') delete made.path
  if (op.line !== undefined) made.line = op.line
  if (op.head !== undefined) made.head = op.head
  const next = had < 0 ? [...list, made as Link] : list.map((link, i) => (i === had ? (made as Link) : link))
  return JSON.stringify(next) === JSON.stringify(list) ? [] : [{ op: 'update', id: a.id, set: { to: next } }]
}

/** A card's or a group's colour; none for the ink's own. */
export const cardColour = (doc: Doc, id: Id, color: AnyColor): Op[] => colourOps(doc, [id], color === 'ink' ? null : color)

/** The texts of a card, which a change of its words' look goes to. */
export const textsOf = (doc: Doc, card: Frame): Id[] => card.kids.filter((id) => doc.block.get(id)?.type === 'text')

/** A card's words written over, or a group's name. */
export function rewriteOn(doc: Doc, block: Frame | AreaBlock, content: string, newId: () => Id): Op[] {
  if (block.type === 'frame') return rewriteCardOps(doc, block, cardWords(content), newId)
  const name = cut(plainText(parseInline(content)), MAX_AREA_NAME)
  return name === '' || name === block.name ? [] : [{ op: 'update', id: block.id, set: { name } }]
}

/**
 * A formula or a diagram that is a card by itself, turned into words, a table or the other of the two: the new card in
 * its place, with its colour and its arrows, and those that led to it.
 */
export function swapCard(doc: Doc, old: LinkedBlock, words: readonly CardWords[], newId: () => Id): Op[] {
  const [add, ...rest] = newCard(doc, { page: old.page, near: { x: 0, y: 0 } }, words, newId)
  if (add?.op !== 'add') return []
  const made = { ...add.block, x: old.x, y: old.y, ...(old.color === undefined ? {} : { color: old.color }), ...(old.to === undefined ? {} : { to: old.to }) } as Block
  const into = linkingTo(doc.block, old.id).flatMap((id): Op[] => {
    const block = doc.block.get(id)
    return isLinked(block, true) ? [{ op: 'update', id, set: { to: linksOf(block).map((link) => (link.node === old.id ? { ...link, node: made.id } : link)) } }] : []
  })
  return [{ ...add, block: made }, ...rest, ...into, { op: 'remove', id: old.id }]
}
