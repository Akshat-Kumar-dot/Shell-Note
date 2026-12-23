// A canvas's commands (version 11) made into the note's own operations: the board's commands, on cards and groups where
// a flowchart has steps. A card is named by its id, by its words, or by its name (a group's, a note's, a file's).
import { besideCard, CARD, cardAt, colourOps, newCardOps, roomNear, roundCards } from '../board/canvas.js'
import { cardTextOps } from '../board/cardText.js'
import { newAreaOp } from '../board/making.js'
import { plain } from '../board/named.js'
import { blockOf } from '../command/page.js'
import { parseInline, plainText } from '../markdown/inline.js'
import { isLinked, linksOf, MAX_AREA_NAME, MAX_LABEL, MAX_LINKS, type Doc, type Id, type Link, type LinkedBlock } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import type { Compiled, NoteContext, NoteInput } from './compile.js'
import { quoted } from './picture.js'
import type { Referred } from './refer.js'

const oneLine = (words: string): string => words.replace(/\s*\n\s*/gu, ' ').trim()

/** Text at most `most` long, never cutting a character in two. */
function cut(text: string, most: number): string {
  let out = ''
  for (const char of text) {
    if (out.length + char.length > most) break
    out += char
  }
  return out
}

/** What a card or a group is called when it is named: a group's, a note's or a file's name, or a text card's first words. */
function nameOf(doc: Doc, block: LinkedBlock): string {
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

const KIND: Readonly<Record<LinkedBlock['type'], string>> = { frame: 'card', area: 'group', embed: 'note or file', image: 'picture', math: 'formula', diagram: 'diagram', node: 'step' }

/** A card as an offer: its id, what it is and its first words. */
const offer = (doc: Doc, block: LinkedBlock): string => {
  const name = nameOf(doc, block)
  return `${block.id} (${KIND[block.type]}${name === '' ? '' : ` ${quoted(name)}`})`
}

/** The cards and groups of a canvas, as the page holds them. */
function cardsOf(doc: Doc): LinkedBlock[] {
  return (doc.page[doc.pages[0]!]?.free ?? []).flatMap((id) => {
    const block = doc.block.get(id)
    return isLinked(block, true) ? [block] : []
  })
}

/** A block of a canvas named in words: its id; "the group Before we go", "the note Hotel", a card's first words. Two that fit are offered, never guessed between. */
export function referOnCanvas(doc: Doc, written: string): Referred {
  const said = written.trim().replace(/[.,;:!?]+$/u, '')
  if (doc.block.has(said)) return { ok: true, id: said }
  const text = plain(said).replace(/^(?:the|this|that|my)\s+/u, '')
  const typed = /^(card|group|note|file|picture|formula|diagram)\s+(?:called\s+|named\s+)?(.+)$/u.exec(text) ?? /^(.+)\s+(card|group|note|file)$/u.exec(text)
  const kinds: Readonly<Record<string, (block: LinkedBlock) => boolean>> = {
    group: (block) => block.type === 'area',
    note: (block) => block.type === 'embed' && block.note !== undefined,
    file: (block) => block.type === 'embed' && block.asset !== undefined,
    picture: (block) => block.type === 'image',
    formula: (block) => block.type === 'math',
    diagram: (block) => block.type === 'diagram',
  }
  const cards = cardsOf(doc)
  const find = (words: string, fits: (block: LinkedBlock) => boolean = () => true): LinkedBlock[] => {
    const among = cards.filter(fits).map((block) => ({ block, name: plain(nameOf(doc, block)) }))
    const whole = among.filter(({ name }) => name === words)
    return (whole.length > 0 ? whole : words.length >= 3 ? among.filter(({ name }) => name.startsWith(words)) : []).map(({ block }) => block)
  }
  let found = find(text)
  if (found.length === 0 && typed) found = typed[1]! in { card: 1, ...kinds } ? find(typed[2]!, kinds[typed[1]!]) : find(typed[1]!, kinds[typed[2]!])
  if (found.length === 1) return { ok: true, id: found[0]!.id }
  if (found.length > 1) return { ok: false, why: `${found.length} fit "${said}": ${found.slice(0, 6).map((block) => offer(doc, block)).join(', ')}. Name one by its id.` }
  try {
    return { ok: true, id: blockOf(doc, said) }
  } catch {
    return { ok: false, why: `Nothing on the canvas is "${said}". ${cards.length === 0 ? 'It is empty yet: board: add makes a card.' : `On it: ${cards.slice(0, 10).map((block) => offer(doc, block)).join(', ')}${cards.length > 10 ? `, and ${cards.length - 10} more` : ''}.`}` }
  }
}

/** A card or a group named in words, or why not. A block of a card's words is its card. */
function cardOf(doc: Doc, written: string | number | undefined, what: string): LinkedBlock {
  if (written === undefined || String(written).trim() === '') throw new Error(`Name the ${what}: its id, or its first words.`)
  const found = referOnCanvas(doc, String(written))
  if (!found.ok) throw new Error(found.why)
  const block = doc.block.get(found.id)!
  const placed = 'parent' in block ? doc.block.get(block.parent) : block
  if (!isLinked(placed, true)) throw new Error(`${found.id} is ink: name a card or a group.`)
  return placed
}

/** An arrow with what a command gives changed, the rest kept. */
function changedArrow(had: Link | undefined, to: Id, input: NoteInput): Link {
  const link: Record<string, unknown> = { ...(had ?? {}), node: to }
  const put = (field: string, value: unknown): void => {
    if (value === undefined) delete link[field]
    else link[field] = value
  }
  if (input.label !== undefined) put('label', cut(oneLine(input.label), MAX_LABEL).trim() || undefined)
  // A canvas's arrow is a curve or a straight line: right angles are a flowchart's.
  if (input.route !== undefined) put('path', input.route === 'straight' ? 'straight' : undefined)
  if (input.line !== undefined) put('line', input.line === 'plain' ? undefined : input.line)
  const heads = input.heads ?? (input.arrow === undefined ? undefined : input.arrow ? 'end' : 'none')
  if (heads !== undefined) {
    put('head', heads === 'none' ? 'none' : undefined)
    put('both', heads === 'both' ? true : undefined)
  }
  if (input.colour !== undefined) put('color', input.colour === 'ink' ? undefined : input.colour)
  return link as Link
}

function arrowWords(link: Link): string {
  const parts = [link.label !== undefined ? quoted(link.label) : undefined, link.path, link.line, link.head === 'none' ? 'no arrow' : link.both ? 'an arrow at both ends' : undefined, link.color].filter(Boolean)
  return parts.length > 0 ? ` (${parts.join(', ')})` : ''
}

/** A canvas's own command made into operations. */
export function compileOnCanvas(doc: Doc, command: string, page: Id, input: NoteInput, context: NoteContext, fresh: () => Id): Compiled {
  switch (command) {
    case 'board.add': {
      if (input.after !== undefined && input.before !== undefined) throw new Error('Give after=… or before=…, not both.')
      if (input.shape !== undefined) throw new Error('A canvas has cards, all of one shape: leave shape= out. Shapes are a flowchart\'s steps (note.new type=board).')
      const id = fresh()
      const side = input.after !== undefined ? 'after' : 'before'
      const ref = input.after !== undefined || input.before !== undefined ? cardOf(doc, input.after ?? input.before, 'card') : undefined
      const box = ref ? besideCard(doc, ref, side) : roomNear(doc, page, CARD, context.near ?? { x: CARD.w / 2, y: CARD.h / 2 })
      const written = (input.words ?? '').trim()
      const ops: Op[] = [newCardOps(page, box, id, id)[0]!, ...cardTextOps(id, written, fresh)]
      if (input.colour !== undefined && input.colour !== 'ink') ops.push({ op: 'update', id, set: { color: input.colour } })
      if (ref && side === 'before') ops.push({ op: 'update', id, set: { to: [{ node: ref.id, from: 'right', at: 'left' }] } })
      if (ref && side === 'after') {
        const list = linksOf(ref)
        if (list.length >= MAX_LINKS) throw new Error(`${ref.id} leads to ${MAX_LINKS} cards already, the most a card has.`)
        ops.push({ op: 'update', id: ref.id, set: { to: [...list, { node: id, from: 'right', at: 'left' }] } })
      }
      const said = written === '' ? 'with no words yet' : quoted(plainText(parseInline(oneLine(written))))
      return { ops, made: [id], said: `added a card (${id}) ${said}${ref ? `, ${side} ${ref.id} and joined to it` : ''}` }
    }
    case 'board.link': {
      const from = cardOf(doc, input.from, 'card an arrow leaves')
      const to = cardOf(doc, input.to, 'card an arrow leads to')
      if (from.id === to.id) throw new Error('An arrow joins two cards: name another as to=.')
      const list = linksOf(from)
      const at = list.findIndex((link) => link.node === to.id)
      if (at < 0 && list.length >= MAX_LINKS) throw new Error(`${from.id} leads to ${MAX_LINKS} cards already, the most a card has.`)
      const link = changedArrow(at < 0 ? undefined : list[at], to.id, input)
      const next = at < 0 ? [...list, link] : list.map((each, i) => (i === at ? link : each))
      if (JSON.stringify(next) === JSON.stringify(list)) return { ops: [], made: [], said: `${from.id} → ${to.id} is so already: nothing changed` }
      return { ops: [{ op: 'update', id: from.id, set: { to: next } }], made: [], said: `${at < 0 ? 'joined' : 'changed the arrow'} ${from.id} → ${to.id}${arrowWords(link)}` }
    }
    case 'board.unlink': {
      const from = cardOf(doc, input.from, 'card an arrow leaves')
      const to = cardOf(doc, input.to, 'card an arrow leads to')
      const list = linksOf(from)
      if (!list.some((link) => link.node === to.id)) return { ops: [], made: [], said: `no arrow leads from ${from.id} to ${to.id}: nothing changed` }
      const kept = list.filter((link) => link.node !== to.id)
      return { ops: [{ op: 'update', id: from.id, set: { to: kept.length > 0 ? kept : null } }], made: [], said: `took away the arrow ${from.id} → ${to.id}` }
    }
    case 'board.look': {
      if (input.shape !== undefined) throw new Error('A canvas has cards, all of one shape: colour= colours one.')
      if (input.colour === undefined) throw new Error('Say the colour: colour=red, or colour=ink for none.')
      const color = input.colour === 'ink' ? null : input.colour
      // With no card named, what is chosen.
      const ids = input.block === undefined && context.chosen && context.chosen.length > 0 ? context.chosen.map((id) => cardOf(doc, id, 'card').id) : [cardOf(doc, input.block, 'card').id]
      const ops = colourOps(doc, ids, color)
      return { ops, made: [], said: ops.length === 0 ? 'coloured so already: nothing changed' : `${ops.map((op) => ('id' in op ? op.id : '')).join(', ')}: ${color === null ? 'no colour' : `colour ${color}`}` }
    }
    case 'board.area': {
      const words = input.words === undefined ? undefined : cut(oneLine(input.words), MAX_AREA_NAME).trim()
      const target = input.block === undefined ? undefined : cardOf(doc, input.block, 'card')
      if (target?.type === 'area' && words !== undefined && words !== '') {
        if (words === target.name) return { ops: [], made: [], said: `the group ${target.id} is called that already: nothing changed` }
        return { ops: [{ op: 'update', id: target.id, set: { name: words } }], made: [], said: `renamed the group ${target.id} "${words}"` }
      }
      const chosen = target ? [target.id] : (context.chosen ?? []).flatMap((id) => (doc.block.has(id) ? [cardOf(doc, id, 'card').id] : []))
      const near = context.near ?? { x: 0, y: 0 }
      const box = roundCards(doc, chosen) ?? { ...cardAt({ x: near.x, y: near.y - CARD.h * 2 }, 'top', { w: CARD.w * 2, h: CARD.h * 4 }) }
      const id = fresh()
      const op = newAreaOp(doc, page, box, id, words || undefined)
      // Behind the cards, and in front of the groups it lies in, so its name and edges can be pressed.
      const placed = op.op === 'add' ? { ...op, at: behindCards(doc, page) } : op
      const name = op.op === 'add' && op.block.type === 'area' ? op.block.name : ''
      return { ops: [placed], made: [id], said: `drew the group "${name}" (${id})${chosen.length > 0 ? ` round ${chosen.length} ${chosen.length === 1 ? 'card' : 'cards'}` : ''}` }
    }
    case 'board.draw':
      throw new Error('A canvas has cards, not a flowchart\'s steps: board: add makes a card, board: link joins two. A flowchart goes on a flowchart board (note.new type=board).')
    case 'board.tidy':
      throw new Error('A canvas lies as a person lays it: only a flowchart is tidied.')
    default:
      throw new Error(`${command} is not a command of a canvas.`)
  }
}

/** Where a new group goes among what lies on the page: after the groups at its back, before the first card. */
export function behindCards(doc: Doc, page: Id): number {
  const free = doc.page[page]?.free ?? []
  const first = free.findIndex((id) => doc.block.get(id)?.type !== 'area')
  return first < 0 ? free.length : first
}

/** Words written over a card's own by a command: its paragraphs made anew from Markdown. Undefined for what is not a text card. */
export function rewriteCard(doc: Doc, input: NoteInput, fresh: () => Id): Compiled | undefined {
  if (input.block === undefined) return undefined
  const found = referOnCanvas(doc, input.block)
  const card = found.ok ? doc.block.get(found.id) : undefined
  if (card?.type !== 'frame') return undefined
  if (input.words === undefined || input.words.trim() === '') throw new Error('No words: write the card\'s words on the line under the command, then a line end (block.remove takes the card away).')
  const ops = [...cardTextOps(card.id, input.words, fresh), ...card.kids.map((id): Op => ({ op: 'remove', id }))]
  // The new words go in before the old go, so the card is never empty between.
  let at = 0
  return { ops: ops.map((op) => (op.op === 'add' ? { ...op, at: at++ } : op)), made: ops.flatMap((op) => (op.op === 'add' ? [op.block.id] : [])), said: `rewrote the card ${card.id}` }
}
