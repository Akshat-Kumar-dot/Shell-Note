// Cards made from words on a canvas, each about the size its words need: beside the card it follows and joined to it, or
// where there is room; a whole map of cards and arrows read from a flowchart's Mermaid; and a card's words written over.
// The commands, the app's AI, an answer put on a canvas and JSON Canvas files make their cards here. Units are 0.01 mm.
import { parseInline, plainText } from '../markdown/inline.js'
import { isLinked, linksOf, MAX_LINKS, type Block, type Doc, type Frame, type Id, type Link, type LinkedBlock, type TextBlock } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import { besideCard, CARD, roomNear } from './canvas.js'
import { cardWords, cardWordsOps, type CardWords } from './cardText.js'
import { layoutChart, wordLines } from './layout.js'
import type { Chart } from './mermaid.js'
import type { Point } from './route.js'

/** The room between a card's edge and its words, across and down. */
const PAD = { x: 385, y: 285 }
/** A line of words, and the room under a paragraph, a list's item and any other block, as a card draws them. */
const LINE = 565
const UNDER = { p: 140, item: 60, other: 390 }
/** A heading's words, how much larger than the usual; a line of them; and the room round one. */
const HEADINGS = { h1: { larger: 1.82, line: 850, round: 465 }, h2: { larger: 1.36, line: 665, round: 350 }, h3: { larger: 1.14, line: 640, round: 250 } } as const
/** The width of a card that holds a table, a diagram or a long text, and how long a text is long. */
const WIDE = 10_000
const LONG = 700

/** A block of words on a card `width` wide: about how tall it is, and each of its lines, where it begins, how far down its middle is, how long it is and how tall its letters' line. */
export function linesOnCard(block: Pick<TextBlock, 'role' | 'indent' | 'md'>, width: number): { h: number; lines: { x: number; y: number; w: number; line: number }[] } {
  const heading = block.role === 'h1' || block.role === 'h2' || block.role === 'h3' ? HEADINGS[block.role] : undefined
  const item = heading === undefined && block.role !== 'p'
  const x = item ? 600 * (block.indent + 1) : 0
  const larger = heading?.larger ?? 1
  const line = heading?.line ?? LINE
  // A narrow card, or an item far in: a little room all the same.
  const room = Math.max(600, width - 2 * PAD.x - x)
  const long = block.md.split('\n').flatMap((one) => wordLines(one, Math.max(600, room / larger)))
  const above = heading ? heading.round / 2 : 0
  return {
    h: long.length * line + (heading?.round ?? (item ? UNDER.item : UNDER.p)),
    lines: long.map((w, i) => ({ x, y: Math.round(above + (i + 0.5) * line), w: Math.round(Math.min(room, w * larger)), line })),
  }
}

/** About the height some words need on a card of a width, before the screen measures them. */
function heightOf(words: readonly CardWords[], width: number): number {
  let h = 2 * PAD.y
  for (const block of words) {
    if (block.type === 'table') h += block.rows.length * 950 + UNDER.other
    else if (block.type === 'math') h += 1000 + UNDER.other
    else if (block.type === 'diagram' || block.type === 'image') h += 6000 + UNDER.other
    else if (block.type === 'text') h += linesOnCard(block, width).h
  }
  return Math.ceil(h / 100) * 100
}

/** About the size a card needs for its words: the usual width, or a wide one for a table, a diagram or a long text; `least` tall, a card's usual height unless told. */
export function cardSize(words: readonly CardWords[], width?: number, least = CARD.h): { w: number; h: number } {
  const letters = words.reduce((sum, block) => sum + (block.type === 'text' ? block.md.length : 0), 0)
  const wide = letters > LONG || words.some((block) => block.type === 'diagram' || (block.type === 'table' && (block.rows[0]?.length ?? 0) > 2))
  const w = width ?? (wide ? WIDE : CARD.w)
  return { w, h: Math.max(least, heightOf(words, w)) }
}

/** A text card with its words, about the size they need; the screen measures it, and it is never less than a card's height, or than `least`. */
export function wordCardOps(page: Id, box: { x: number; y: number; w: number; h: number }, id: Id, words: readonly CardWords[], fresh: () => Id, more: { to?: Link[]; least?: number } = {}): Op[] {
  const card: Block = { id, r: 0, type: 'frame', page, x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h), kids: [], least: Math.min(CARD.h, Math.round(box.h)), ...more }
  return [{ op: 'add', block: card }, ...cardWordsOps(id, words, fresh)]
}

export interface Beside {
  ref: LinkedBlock
  side: 'after' | 'before'
}

/** Where a new card of a size goes: beside another, or where there is room near a point (or near the canvas's corner). */
export function placeCard(doc: Doc, page: Id, size: { w: number; h: number }, beside: Beside | undefined, near?: Point): { x: number; y: number; w: number; h: number } {
  return beside ? besideCard(doc, beside.ref, beside.side, size) : roomNear(doc, page, size, near ?? { x: size.w / 2, y: size.h / 2 })
}

/** The arrow that joins a new card to the one it is beside; none for a card on its own, undefined when that one has as many as it can. */
export function joinBeside(beside: Beside | undefined, id: Id): Op[] | undefined {
  if (!beside) return []
  const { ref, side } = beside
  if (side === 'before') return [{ op: 'update', id, set: { to: [{ node: ref.id, from: 'right', at: 'left' }] } }]
  const list = linksOf(ref)
  if (list.length >= MAX_LINKS) return undefined
  return [{ op: 'update', id: ref.id, set: { to: [...list, { node: id, from: 'right', at: 'left' }] } }]
}

/** The room between two cards of a map laid out: enough for an arrow and its words. */
const APART = 600

/**
 * A map of cards from a chart read from Mermaid: a card for each of its steps, an arrow for each of its links with its
 * words, laid out as a flowchart is, where there is room near a point. A canvas's cards have one shape, so the chart's
 * shapes are left out.
 */
export function mapOps(doc: Doc, page: Id, chart: Pick<Chart, 'flow' | 'nodes' | 'links'>, newId: () => Id, near?: Point): { ops: Op[]; made: Id[] } {
  const words = new Map(chart.nodes.map((node) => [node.key, cardWords(node.md)]))
  const cards = chart.nodes.map((node) => {
    // As wide as its words need, from a small card to the usual one, whichever way the map runs.
    const longest = Math.max(0, ...node.md.split('\n').flatMap((line) => wordLines(line, CARD.w - 2 * PAD.x)))
    const w = Math.min(CARD.w, Math.max(3500, Math.ceil((longest + 2 * PAD.x) / 500) * 500))
    const inside = words.get(node.key)!
    return { key: node.key, w: w + APART, h: Math.max(1200, heightOf(inside, w)) + APART }
  })
  const laid = layoutChart(cards, chart.links, chart.flow)
  const boxes = [...laid.values()]
  const whole = { w: Math.max(...boxes.map((box) => box.x + box.w)), h: Math.max(...boxes.map((box) => box.y + box.h)) }
  const origin = roomNear(doc, page, whole, near ?? { x: whole.w / 2, y: whole.h / 2 })
  const made = new Map(chart.nodes.map((node) => [node.key, newId()]))
  const ops = chart.nodes.flatMap((node): Op[] => {
    const box = laid.get(node.key)!
    const at = { x: origin.x + box.x + APART / 2, y: origin.y + box.y + APART / 2, w: box.w - APART, h: box.h - APART }
    return wordCardOps(page, at, made.get(node.key)!, words.get(node.key)!, newId)
  })
  // Each card's arrows once every card is there, so that they point at cards that are.
  const arrows = new Map<string, Link[]>()
  for (const link of chart.links) {
    const to = made.get(link.to)
    const list = arrows.get(link.from) ?? []
    if (to === undefined || !made.has(link.from) || link.from === link.to || list.length >= MAX_LINKS || list.some((one) => one.node === to)) continue
    list.push({ node: to, ...(link.label === undefined ? {} : { label: link.label }), ...(link.line === undefined ? {} : { line: link.line }), ...(link.head === undefined ? {} : { head: link.head }) })
    arrows.set(link.from, list)
  }
  for (const [key, to] of arrows) ops.push({ op: 'update', id: made.get(key)!, set: { to } })
  return { ops, made: [...made.values()] }
}

/** The style every text of a card has, when they all have the same one. */
function oneStyle(doc: Doc, card: Frame): TextBlock['style'] {
  const texts = card.kids.flatMap((id) => {
    const block = doc.block.get(id)
    return block?.type === 'text' ? [block] : []
  })
  const first = texts[0]?.style
  return first !== undefined && texts.every((text) => JSON.stringify(text.style) === JSON.stringify(first)) ? first : undefined
}

/**
 * A card's words written over: its paragraphs, tables, formulas and diagrams made anew, the pictures in it kept after
 * them, and the look all its words had. The new go in before the old go, so the card is never empty between.
 */
export function rewriteCardOps(doc: Doc, card: Frame, words: readonly CardWords[], fresh: () => Id): Op[] {
  const style = oneStyle(doc, card)
  const adds = cardWordsOps(card.id, words, fresh).map((op, at): Op => {
    if (op.op !== 'add') return op
    const block = style !== undefined && op.block.type === 'text' ? { ...op.block, style } : op.block
    return { ...op, block, at }
  })
  return [...adds, ...card.kids.filter((id) => doc.block.get(id)?.type !== 'image').map((id): Op => ({ op: 'remove', id }))]
}

/**
 * Several cards' words in one text: a line of three dashes parts one card from the next, but inside a fenced block. A
 * heading's underline is no such line: a card's first line is never one.
 */
export function partCards(markdown: string): string[] {
  const parts: string[][] = [[]]
  let fence: string | undefined
  for (const line of markdown.replace(/\r\n?/gu, '\n').split('\n')) {
    const mark = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1]
    if (mark !== undefined) {
      if (fence === undefined) fence = mark
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = undefined
    }
    if (fence === undefined && /^ {0,3}-{3,}[ \t]*$/u.test(line)) parts.push([])
    else parts.at(-1)!.push(line)
  }
  return parts.map((lines) => lines.join('\n').trim()).filter((text) => text !== '')
}

/** What a card or a group of a canvas is called: its name, or a text card's first words. */
export function cardCalled(doc: Doc, block: LinkedBlock): string {
  if (block.type === 'area' || block.type === 'embed') return block.name
  if (block.type === 'image') return block.alt ?? ''
  if (block.type !== 'frame') return ''
  for (const id of block.kids) {
    const kid = doc.block.get(id)
    const words = kid?.type === 'text' ? plainText(parseInline(kid.md)).trim() : ''
    if (words !== '') return words
  }
  return ''
}

/** The card a block of a canvas is: itself, or the one its words lie in. Undefined for ink. */
export function cardHolding(doc: Doc, id: Id): LinkedBlock | undefined {
  const block = doc.block.get(id)
  const placed = block !== undefined && 'parent' in block ? doc.block.get(block.parent) : block
  return isLinked(placed, true) ? placed : undefined
}
