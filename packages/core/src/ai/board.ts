// What a request to the app's own AI shows of a board (protocol v1.2). What is chosen comes first; then the steps
// linked to it, nearest first (the steps it links to, then those linking to it, then theirs), until BOARD_SHOWN are
// shown in all; with nothing chosen, the steps in view, the nearest its middle first. Each is found through what
// points to what and the board's squares, never by looking at every block, so a request costs the same, in time and in
// what the model reads, on a board of 50 steps or 50,000.
//
// Also here: the requests on a board that code reads with no model (tier 0), a link between two steps and a new empty
// step, with the steps they name in words chosen with them. On a canvas, all of it is of its cards and groups.
import { cardCalled, cardHolding } from '../board/cards.js'
import { cardsNamed, plain, SHAPE_NAMES, STEP_WORDS, stepsNamed, stepWords } from '../board/named.js'
import { SHAPE_WORDS } from '../board/shape.js'
import { linkingTo, placedNear } from '../draft.js'
import type { Box } from '../ink/geometry.js'
import { isLinked, linksOf, type Block, type Doc, type Id, type Link, type LinkedBlock, type NodeBlock, type NodeShape } from '../schema/doc.js'
import type { AiOp } from '../schema/protocol.js'
import type { Selection } from '../select/selection.js'
import type { Aliases } from './alias.js'
import { wordsText } from '../board/code/write.js'

/** The most steps a request on a board shows the model, what is chosen among them. */
export const BOARD_SHOWN = 60

/** Where a block lies on the board, for putting what is chosen in order: its own place, or its text column's. */
function placeOf(doc: Doc, block: Block): { x: number; y: number } {
  if ('page' in block) return block
  const frame = doc.block.get(block.parent)
  return frame && 'page' in frame ? frame : { x: 0, y: 0 }
}

/**
 * What is chosen on a board, in reading order: top to bottom, then left to right, the words of a text column in its
 * own order. A text column chosen stands for its words, as a block of text chosen does (a canvas's card, for itself);
 * the blocks words are chosen in come too. Only these are put in order, never the whole board.
 */
export function chosenInOrder(doc: Doc, selection: Selection): Id[] {
  const out: { id: Id; x: number; y: number; at: number }[] = []
  const seen = new Set<Id>()
  const take = (id: Id): void => {
    const block = doc.block.get(id)
    if (!block || seen.has(id)) return
    seen.add(id)
    // On a canvas a card is chosen whole.
    if (block.type === 'frame' && !doc.canvas) {
      for (const kid of block.kids) take(kid)
      return
    }
    const place = placeOf(doc, block)
    const frame = 'parent' in block ? doc.block.get(block.parent) : undefined
    out.push({ id, x: place.x, y: place.y, at: frame?.type === 'frame' ? frame.kids.indexOf(id) : 0 })
  }
  for (const id of selection.blocks) take(id)
  for (const piece of selection.words ?? (selection.range ? [selection.range] : [])) take(piece.block)
  return out.sort((a, b) => a.y - b.y || a.x - b.x || a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((entry) => entry.id)
}

/**
 * The steps a request on a board shows besides what is chosen (NEAR): the steps linked to the chosen steps, nearest
 * first, or with nothing chosen, the steps in `view`, nearest its middle first; BOARD_SHOWN at most with what is
 * chosen. None with nothing chosen and no view (a request from outside the board's screen). On a canvas, its cards and
 * groups are its steps; words chosen in a card bring the card itself first. The steps the request names come before all.
 */
export function boardNear(doc: Doc, chosen: readonly Id[], view?: Box, named: readonly Id[] = []): Id[] {
  const shown = new Set(chosen)
  const room = BOARD_SHOWN - shown.size
  if (room <= 0) return []
  const near: Id[] = named.filter((id) => !shown.has(id)).slice(0, room)
  for (const id of near) shown.add(id)
  const canvas = doc.canvas === true
  const node = (id: Id): LinkedBlock | undefined => {
    const block = doc.block.get(id)
    return isLinked(block, canvas) ? block : undefined
  }
  const inPlace = (a: Id, b: Id): number => {
    const [one, two] = [node(a)!, node(b)!]
    return one.y - two.y || one.x - two.x || (a < b ? -1 : a > b ? 1 : 0)
  }
  if (chosen.length > 0) {
    // Ring after ring of links, out and in, from the chosen steps.
    let ring = chosen.filter((id) => node(id) !== undefined)
    if (canvas) {
      for (const id of chosen) {
        const card = node(id) ? undefined : cardHolding(doc, id)
        if (!card || shown.has(card.id) || near.length === room) continue
        shown.add(card.id)
        near.push(card.id)
        ring = [...ring, card.id]
      }
    }
    while (ring.length > 0 && near.length < room) {
      const next: Id[] = []
      for (const id of ring) {
        const out = linksOf(node(id)).map((link) => link.node).filter((other) => node(other) !== undefined)
        const into = linkingTo(doc.block, id).filter((other) => node(other) !== undefined).sort(inPlace)
        for (const other of [...out, ...into]) {
          if (shown.has(other)) continue
          shown.add(other)
          near.push(other)
          next.push(other)
          if (near.length === room) return near
        }
      }
      ring = next
    }
    return near
  }
  const page = doc.pages[0]
  if (view === undefined || page === undefined) return []
  const middle = { x: view.x + view.w / 2, y: view.y + view.h / 2 }
  const away = (step: LinkedBlock): number => Math.hypot(step.x + step.w / 2 - middle.x, step.y + step.h / 2 - middle.y)
  return placedNear(doc.block, page, view)
    .flatMap((id) => {
      const step = node(id)
      return step ? [{ id, away: away(step) }] : []
    })
    .sort((a, b) => a.away - b.away || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, room)
    .map((entry) => entry.id)
}

/**
 * One step as the model reads it: its shape, its words, then the steps it links to by their aliases, with the words
 * on each link, and how many it links to that are not shown: box Write the draft → b, c "no", 1 not shown.
 */
export function stepLine(step: NodeBlock, alias: (id: Id) => string | undefined, max: number): string {
  return `${step.shape} ${oneLine(step.md, max) || '(empty)'}${waysSaid(step.to ?? [], alias)}`
}

/** Words on one line, cut to `most` characters. */
function oneLine(text: string, most: number): string {
  const flat = text.replace(/\s*\n\s*/gu, ' ').trim()
  return flat.length > most ? `${flat.slice(0, most)}…` : flat
}

/** Where links lead, by the aliases of what is shown, with their words: → b, c "no", 1 not shown. Nothing for none. */
export function waysSaid(links: readonly Link[], alias: (id: Id) => string | undefined): string {
  const named = links.flatMap((link) => {
    const to = alias(link.node)
    return to === undefined ? [] : [link.label === undefined ? to : `${to} "${oneLine(link.label, 40).replace(/"/gu, "'")}"`]
  })
  const hidden = links.length - named.length
  const ways = [...named, ...(hidden > 0 ? [`${hidden} not shown`] : [])]
  return ways.length > 0 ? ` → ${ways.join(', ')}` : ''
}

/** The middle of what the person is looking at, where a new flowchart or step goes. */
export function middleOf(view: Box): { x: number; y: number } {
  return { x: Math.round(view.x + view.w / 2), y: Math.round(view.y + view.h / 2) }
}

// ----- what code reads on a board with no model ---------------------------------------------

/** Words that point at the chosen step: "this", "it", "this step". */
const POINTED = /^(?:it|this|that|this\s+one|(?:this|that)\s+(?:step|box|node|card|shape|group|note|picture))$/u
/** Words anywhere in a request that point at what is chosen. */
const POINTS = /\b(?:it|its|this|that|these|those|them|both|selected|chosen)\b/iu
/** "link these", "connect the two": the two steps chosen, the first in reading order to the second. */
const BOTH = /^(?:link|connect|join)\s+(?:up\s+)?(?:these|those|them|both|the\s+two)(?:\s+two)?(?:\s+(?:steps|boxes|nodes|cards))?(?:\s+(?:up|together))?$/u
/** "link this to Publish", "connect Draft and Review", "link to Publish". */
const LINK = /^(?:link|connect|join|point)\s+(?:up\s+)?(.+)$/u
/** "add an arrow from Draft to Publish". */
const ARROW = /^(?:add|draw|make|put)\s+(?:a|an)\s+(?:link|arrow|line|connection)\s+from\s+(.+)$/u
/** "remove the arrow from Draft to Publish", "delete the link between Draft and Review", "take away the arrow back to Draft". */
const UNLINK = /^(?:delete|remove|erase|cut|take\s+(?:away|out|off)|get\s+rid\s+of)\s+(?:the|this|that)\s+(?:link|arrow|line|connection)\s+(?:(from|between)\s+(.+)|(?:back\s+)?to\s+(.+))$/u
/** "unlink this from Publish", "disconnect Draft and Review". */
const PARTED = /^(?:unlink|disconnect)\s+(.+)$/u
/** The two chosen, as the ends of a link: "delete the arrow between them", "unlink these". */
const BOTH_ENDS = /^(?:these|those|them|both|the\s+two)(?:\s+two)?(?:\s+(?:steps|boxes|nodes|cards))?$/u
/** "remove the arrow", with nothing said of its ends: the one between the two chosen. */
const UNLINK_IT = /^(?:delete|remove|erase|cut|take\s+(?:away|out|off)|get\s+rid\s+of)\s+(?:the|this|that)\s+(?:link|arrow|line|connection)$/u
/** Words for the arrows of a board: a request with one is about them, not only about the steps chosen. */
export const ARROW_WORDS = /\b(?:arrows?|links?|lines?|connections?|connectors?)\b/iu
/** "call it Proofread", "rename this step to Proofread". */
const RENAME = /^(?:call|rename|retitle|name)\s+(?:it|(?:this|that|the)\s+(?:step|box|node|group|decision|diamond)|this|that)\s+(?:to\s+|as\s+)?(?!(?:step|box|node|group|decision|diamond|after|like|for|the\s+same)\b)(.+)$/iu
/** Words that tell what the words should be, and are not the words: "something shorter", "what comes next", "a better name". "How to pay" with a capital, or in quotes, is the words. */
const DESCRIBED = /^(?:something|anything|whatever|what|how|why|where|when|who)\b|^(?:a|an|the|another|its)\s(?:.*\s)?(?:name|title|words?|wording|label|one)\b/u
/** The same after "rename it": "in French", "by what it does", "properly". */
const HOW_NAMED = /^(?:in|by|be|so|from|with|using|based|match|properly|correctly|differently|again|better|shorter|longer|simpler|clearer|more|less)\b/u
/** A kind of step a new one may be: any step, or one of a shape. */
const KINDS = [...STEP_WORDS, ...SHAPE_NAMES].filter((word) => word !== 'shape').sort((a, b) => b.length - a.length)
/** "add a step after this", "add a decision below Review", "add an end step", "add a step on its own". */
const NEW_STEP = new RegExp(
  `^(?:add|insert|put|create|draw)\\s+(?:(?:a|an|another|one|more|new|empty|blank)\\s+)*(${KINDS.join('|')})(?:\\s+(?:step|box))?(?:\\s+(?:(here|on\\s+its\\s+own|by\\s+itself)|(after|before|below|above|under|beneath|next\\s+to|following)\\s+(.+)))?$`,
  'u',
)
/** Words a request gives for what it makes, after what it asks: "called Proofread", "that says Finished", ": Is it brown?". */
const GIVEN = /^(.+?)(?:\s*:|,?\s+(?:called|named|titled|labell?ed|saying|(?:that|which)\s+(?:says|reads)|with\s+the\s+(?:words?|text|label))(?:\s*:)?)\s+(.+)$/iu
/** The same for an arrow, said last: 'and write "paid by" on it'. */
const GIVEN_ARROW = /^(.+?),?\s+and\s+(?:write|put|say|label\s+it)\s+(.+?)(?:\s+on\s+(?:it|the\s+(?:arrow|link|line)))?$/iu
/** Where a new step goes, said after its words: "called Celebrate after Tell the readers". */
const PLACE = /\s+(after|before|below|above|under|beneath|next\s+to|following)\s+/giu
/** The most letters of words a request gives that code takes as they are. */
const GIVEN_MOST = 120

/** A request without "please" or a full stop at its end, its letters as they are. */
const bare = (instruction: string): string =>
  instruction
    .replace(/\b(?:please|pls|plz)\b/giu, ' ')
    .replace(/[\s.!]+$/u, '')
    .replace(/\s+/gu, ' ')
    .trim()

/**
 * Words a request gives, as they are to be written: what is in quotes, whole; else all of them, when they are plainly
 * only words. "Packing, with a list of things" is more than a name: the model's.
 */
function givenWords(text: string): string | undefined {
  const quoted = /^["“']([^"“”]+)["”']$/u.exec(text)
  const words = (quoted?.[1] ?? text).trim()
  if (!quoted && DESCRIBED.test(words)) return undefined
  if (words === '' || words.length > GIVEN_MOST || /["“”]/u.test(words)) return undefined
  return quoted || !/[,;]|\b(?:and|with|about|which|then|for\s+each|listing|including|on\s+(?:it|the))\b/iu.test(words) ? words : undefined
}

/** One way to read a link a request asks for: its steps, the two chosen or as the words split, and the words on it. */
interface LinkWay {
  sides: 'both' | { from: string; to: string }[]
  label?: string
  /** Taken away, not made: from the one to the other, or with `either`, whichever way it runs. */
  off?: { either: boolean }
}
/** The ways to read a link a request asks for, the plainest first. */
type LinkAsked = LinkWay[]

/** A link a request asks for, or undefined when it asks for none. */
export function linkAsked(instruction: string): LinkAsked | undefined {
  const text = bare(instruction)
  const low = text.toLowerCase()
  const plainly = linkSaid(low)
  if (plainly === undefined) return unlinkSaid(low)
  const labelled = [GIVEN_ARROW, GIVEN].flatMap((form): LinkWay[] => {
    const m = form.exec(text)
    const [sides, label] = m ? [linkSaid(m[1]!.toLowerCase()), givenWords(m[2]!)] : []
    return sides === undefined || label === undefined ? [] : [{ sides, label }]
  })
  return [{ sides: plainly }, ...labelled]
}

/** The ways words split in two at one of some words between: "Draft to Publish", "this back to Draft". */
const splitsAt = (text: string, between: RegExp): { from: string; to: string }[] => [...text.matchAll(between)].map((m) => ({ from: text.slice(0, m.index), to: text.slice(m.index + m[0].length) }))

/** A link a request asks to take away, or undefined when it asks for none. */
function unlinkSaid(text: string): LinkAsked | undefined {
  const m = UNLINK.exec(text)
  const parted = PARTED.exec(text)?.[1]
  const either = m ? m[1] === 'between' : true
  if (UNLINK_IT.test(text) || (either && BOTH_ENDS.test(m?.[2] ?? parted ?? ''))) return [{ sides: 'both', off: { either: true } }]
  const sides = m ? (m[3] === undefined ? splitsAt(m[2]!, either ? /\sand\s/gu : /\s(?:back\s+)?to\s/gu) : [{ from: 'this', to: m[3] }]) : parted === undefined ? [] : splitsAt(parted, /\s(?:from|and)\s/gu)
  return sides.length > 0 ? [{ sides, off: { either } }] : undefined
}

/** The steps of a link in words of a request, without what is said of its label. */
function linkSaid(text: string): LinkWay['sides'] | undefined {
  if (BOTH.test(text)) return 'both'
  const arrow = ARROW.exec(text)
  const rest = arrow?.[1] ?? LINK.exec(text)?.[1]
  if (rest === undefined) return undefined
  // "link to Publish": from the step chosen.
  const to = /^(?:to|with|at|onto)\s+(.+)$/u.exec(rest)
  if (to && !arrow) return [{ from: 'this', to: to[1]! }]
  // "from this back to Draft": the way back is a link like any other.
  const splits = splitsAt(rest, arrow ? /\s(?:back\s+)?to\s/gu : /\s(?:(?:back\s+)?to|with|and|at|onto|into)\s/gu)
  return splits.length > 0 ? splits : undefined
}

/** "a chart with three steps: Draft, Review, Publish", "flowchart: Boil -> Pour -> Drink": every step given, and nothing else asked. */
const LISTED = /^(?:(?:make|draw|create|add|insert|put|give\s+me)\s+)?(?:(?:a|an|the|another|one)\s+)?(?:(?:simple|small|new|short|quick|plain)\s+)*(?:flow\s?chart|chart|diagram)(?:\s+(?:with|of|for|from|showing)(?:\s+(?:the|these))?(?:\s+(\d+|two|three|four|five|six|seven|eight|nine|ten))?\s+(?:steps|stages|boxes))?\s*:\s*(.+)$/iu
const COUNTS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** What makes a list of steps more than a row of them: a question, a choice, a way back. */
const BRANCHES = /[?"\n]|\b(?:if|or|else|otherwise|unless|back\s+to|yes|no)\b/iu
/** The most steps a request lists that code draws by itself. */
const LISTED_MOST = 30

/** A flowchart of the steps a request lists, in a row, as Mermaid; undefined when it asks for more, or does not list them all. */
export function chartAsked(instruction: string): string | undefined {
  const m = LISTED.exec(bare(instruction))
  if (!m || BRANCHES.test(m[2]!)) return undefined
  const arrows = /\s*(?:-+>|=+>|→)\s*/u
  let steps = m[2]!.split(arrows.test(m[2]!) ? arrows : /\s*(?:;|,(?!\d))\s*(?:and\s+then\s+|then\s+|and\s+(?=[^,;]*$))?/u)
  // "Draft, Review and Publish": the last two, where no comma parts them.
  const last = /^(.+?)\s+and\s+(.+)$/u.exec(steps.at(-1)!)
  if (last && steps.length > 1 && !arrows.test(m[2]!) && !/[,;]\s*and\s+[^,;]*$/u.test(m[2]!)) steps = [...steps.slice(0, -1), last[1]!, last[2]!]
  steps = steps.map((words) => words.replace(/^\s*\d{1,2}[.)]\s+/u, '').trim())
  const said = m[1]?.toLowerCase()
  const count = said === undefined ? steps.length : COUNTS.includes(said) ? COUNTS.indexOf(said) + 2 : Number(said)
  if (steps.length < 2 || steps.length > LISTED_MOST || steps.length !== count || steps.some((words) => words === '' || words.length > GIVEN_MOST)) return undefined
  return ['flowchart TD', ...steps.map((words, i) => `  s${i}[${wordsText(words)}]`), ...steps.slice(1).map((_, i) => `  s${i} --> s${i + 1}`)].join('\n')
}

/** The words a request gives the step or the group chosen in place of its own, or undefined when it asks for no such thing. */
export function wordsAsked(instruction: string): string | undefined {
  const given = RENAME.exec(bare(instruction))?.[1]
  return given === undefined || HOW_NAMED.test(given) ? undefined : givenWords(given)
}

/** One way to read a new step a request asks for: where it goes, by the step it follows or comes before ("this" or its words), its shape and its words. */
interface StepAsked {
  at: 'after' | 'before' | 'here'
  place?: string
  shape?: NodeShape
  words?: string
}

/** The ways to read a new step a request asks for, the plainest first; undefined when it asks for none. */
export function stepAsked(instruction: string): StepAsked[] | undefined {
  const text = bare(instruction)
  const plainly = stepSaid(text)
  const given = GIVEN.exec(text)
  const step = given && stepSaid(given[1]!)
  if (!step) return plainly && [plainly]
  const said = given[2]!
  // "called Celebrate after Tell the readers": its words, then its place, each way the words may split.
  const placed = step.place !== undefined || step.at === 'here' ? [] : [...said.matchAll(PLACE)].flatMap((m): StepAsked[] => {
    const words = givenWords(said.slice(0, m.index))
    return words === undefined ? [] : [{ ...step, at: /^(?:before|above)$/iu.test(m[1]!) ? 'before' : 'after', place: said.slice(m.index + m[0].length).toLowerCase(), words }]
  })
  const words = givenWords(said)
  const ways = [...(plainly ? [plainly] : []), ...placed, ...(words === undefined ? [] : [{ ...step, words }])]
  return ways.length > 0 ? ways : undefined
}

/** A new step without its words: "add a decision after this". */
function stepSaid(text: string): StepAsked | undefined {
  const m = NEW_STEP.exec(text.toLowerCase())
  if (!m) return undefined
  const kind = m[1]!
  const shape = STEP_WORDS.has(kind) ? undefined : SHAPE_WORDS[kind]
  const at = m[2] ? 'here' : m[3] === undefined || !/^(?:before|above)$/u.test(m[3]) ? 'after' : 'before'
  return { at, ...(m[4] === undefined ? {} : { place: m[4] }), ...(shape === undefined ? {} : { shape }) }
}

const one = <T>(found: readonly T[]): T | undefined => (found.length === 1 ? found[0] : undefined)

/**
 * The two steps of a link, among `steps`, "this" being the step `chosen` holds (or with two chosen, the one the other
 * side does not name): each way the words split whose sides each name one step. Only one is a link code makes: with
 * more, that differ, it never guesses.
 */
function linkSides(doc: Doc, splits: readonly { from: string; to: string }[], steps: readonly LinkedBlock[], chosen: readonly LinkedBlock[]): { from: LinkedBlock; to: LinkedBlock }[] {
  const without = (all: readonly LinkedBlock[], step: LinkedBlock | undefined): LinkedBlock[] => all.filter((each) => each !== step)
  const lone = chosen.length === 1 ? chosen[0] : undefined
  const found: { from: LinkedBlock; to: LinkedBlock }[] = []
  for (const split of splits) {
    const thisFrom = POINTED.test(split.from)
    const thisTo = POINTED.test(split.to)
    if (thisFrom && thisTo) continue
    let from: LinkedBlock | undefined
    let to: LinkedBlock | undefined
    if (thisFrom) {
      to = one(namedOn(doc, without(steps, lone), split.to))
      from = lone ?? one(without(chosen, to))
    } else if (thisTo) {
      from = one(namedOn(doc, without(steps, lone), split.from))
      to = lone ?? one(without(chosen, from))
    } else {
      to = one(namedOn(doc, steps, split.to))
      from = one(namedOn(doc, without(steps, to), split.from))
    }
    if (from && to && from !== to && !found.some((each) => each.from === from && each.to === to)) found.push({ from, to })
  }
  return found
}

/** The steps among `ids`, in that order; on a canvas, the cards and groups. */
function stepsOf(doc: Doc, ids: Iterable<Id>): LinkedBlock[] {
  const out: LinkedBlock[] = []
  for (const id of ids) {
    const block = doc.block.get(id)
    if (isLinked(block, doc.canvas === true)) out.push(block)
  }
  return out
}

/** The steps among some that words name; on a canvas, the cards and groups. */
function namedOn(doc: Doc, among: readonly LinkedBlock[], written: string): LinkedBlock[] {
  return doc.canvas ? cardsNamed(doc, among, written) : stepsNamed(among as readonly NodeBlock[], written)
}

/**
 * On a board, the steps a request names in words, chosen with what is: as "all headings" chooses the headings
 * (select/kind.ts), only the person's request widens a selection this way. A request to link steps, or to add one
 * beside a step, says where by them; any other names them by their whole words ("take out the step Edit the text"), or
 * by a shape only one has ("make the decision red"). Each is found among what is chosen, the steps linked to it and the
 * steps in `view`; one that two steps fit is not chosen.
 *
 * `rest` is the request with the one step it names pointed at in place of its words ("take out this"), for code to read;
 * `near` are steps named only as a place, or beside "this" or "these": they are shown to the model, never changed.
 */
export function chooseNamed(doc: Doc, selection: Selection, instruction: string, view?: Box): { selection: Selection; rest?: string; near?: Id[] } {
  if (doc.kind !== 'board') return { selection }
  const link = linkAsked(instruction)
  const step = link === undefined ? stepAsked(instruction) : undefined
  if (doc.canvas && (link ?? step) !== undefined) selection = onCards(doc, selection)
  const ids = chosenInOrder(doc, selection)
  const page = doc.pages[0]
  const inView = view && page !== undefined ? placedNear(doc.block, page, view) : []
  // With nothing chosen, the steps near are steps in view.
  const around = (): LinkedBlock[] => stepsOf(doc, ids.length === 0 ? inView : new Set([...ids, ...boardNear(doc, ids, view), ...inView]))
  const chosenToo = (named: readonly (LinkedBlock | undefined)[]): Selection => {
    const more = named.flatMap((each) => (each && !ids.includes(each.id) ? [each.id] : []))
    return more.length === 0 ? selection : { ...selection, blocks: [...selection.blocks, ...more] }
  }
  if (link) {
    if (link.every((way) => way.sides === 'both')) return { selection }
    const [steps, chosen] = [around(), stepsOf(doc, ids)]
    for (const way of link) {
      const found = way.sides === 'both' ? [] : linkSides(doc, way.sides, steps, chosen).flatMap((each) => asLinked(each, way))
      if (found.length > 0) return { selection: found.length > 1 ? selection : chosenToo([found[0]!.from, found[0]!.to]) }
    }
    // Not a link code can read: the steps it names all the same, for the model.
  } else if (step) {
    if (step.every((way) => way.place === undefined || POINTED.test(way.place))) return { selection }
    const steps = around()
    for (const way of step) {
      const place = way.place === undefined || POINTED.test(way.place) ? undefined : one(namedOn(doc, steps, way.place))
      if (place) return { selection: chosenToo([place]) }
    }
    return { selection }
  }
  const steps = around()
  const { named, beside, rest } = namedWhole(doc, steps, instruction)
  if (ids.length === 0 || (rest !== undefined && !POINTS.test(instruction))) {
    // "make Publish red" is about Publish, whatever is chosen.
    if (named.length > 0) return { selection: ids.length === 0 ? chosenToo(named) : { blocks: idsOf(named) }, ...(beside.length > 0 ? { near: idsOf(beside) } : {}), ...(rest === undefined ? {} : { rest }) }
  } else if (named.length > 0 && !POINTS.test(instruction)) {
    return { selection: chosenToo(named), near: idsOf([...named, ...beside]) }
  }
  const near = [...named, ...beside]
  return { selection, ...(near.length > 0 ? { near: idsOf(near) } : {}) }
}

const idsOf = (steps: readonly LinkedBlock[]): Id[] => steps.map((step) => step.id)

/** The shapes "the ..." names a step by, when one step alone has it: never a word a request may use for anything else ("the start", "the end"). */
const THE_SHAPE = /\bthe\s+(decision|diamond|circle|hexagon|cylinder|database|pill|flag|trapezoid|parallelogram)\b/iu
/** Words written without spaces between them, where one word is told from the next by no mark. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u
/** The words that may stand before or after a step's own: "the step Review", "the Review step". */
const NAMING = '(?:step|box|node|shape|card|group|note)'
/** What stands between two steps named one after the other: "Test and the step Publish", "Test, Publish". */
const FOLLOWED = new RegExp(`^(?:,\\s*(?:and\\s+)?|\\s*&\\s*|\\s+and\\s+)(?:(?:the|my)\\s+)?(?:${NAMING}\\s+)?`, 'u')
/** What a request says just before a step it names only as a place, or as what to leave alone: "after Publish", "to Publish", "other than Publish". */
const PLACED = /\b(?:after|before|above|below|under|beneath|over|beside|behind|near|next|past|to|from|than|but|except|excluding|unlike|like|between|on|onto|in|into|at|with|without|by|through|until|towards?|as|not)(?:\s+(?:the|my|step|box|node|card|group|note))*\s*$/u
/** What makes a request more than a change of the step it names: all but it, not it, or an arrow. */
const MORE = /\b(?:not|dont|never|without|except|excluding|but|other|others|rest|all|every|everything|each|any|both|only|links?|arrows?|lines?|connections?|words?|letters?)\b/u
/** What code takes with one step named: a plain change of it, the words before its name and after. */
const PLAIN = [/^(?:delete|remove|erase|cut|take\s+out|get\s+rid\s+of|throw\s+(?:out|away)) this$/iu, /^(?:take|throw) this (?:out|away)$/iu, /^(?:make|colou?r|paint|turn|rename|call|name|retitle) this .+$/iu]

/**
 * The steps whose whole words a request gives, the longest first, so that "Write a draft" is not also "Write"; words
 * two steps have name neither. A step of one word is named only as it is written, with a capital inside the request, in
 * quotes, or beside a word for a step ("the step publish"): one-word steps are often everyday words ("Test").
 *
 * `named` are those a request is about, which it may change; `beside` those it names as a place, or to leave alone.
 */
function namedWhole(doc: Doc, steps: readonly LinkedBlock[], instruction: string): { named: LinkedBlock[]; beside: LinkedBlock[]; rest?: string } {
  const flat = instruction.normalize('NFKC').replace(/["“”'‘’]/gu, '').replace(/\s+/gu, ' ').trim()
  const low = flat.toLowerCase()
  const quoted = new Set([...instruction.matchAll(/["“]([^"“”]+)["”]/gu)].map((m) => plain(m[1]!)))
  const fits = steps.flatMap((step) => {
    const words = nameOf(doc, step)
    return words !== '' && low.includes(words) ? [{ step, words }] : []
  })
  fits.sort((a, b) => b.words.length - a.words.length)
  const found: { step: LinkedBlock; at: number }[] = []
  // A step of one word that begins the request, where any word has a capital: a step when another it names follows it.
  const first: { step: LinkedBlock; at: number; end: number }[] = []
  let left = low
  // The request with "this" for the one step it names; the quotes round other words stay, as they say these are only words.
  let rest = instruction.normalize('NFKC').replace(/\s+/gu, ' ').trim()
  for (const { step, words } of fits) {
    const twice = fits.some((other) => other.step !== step && other.words === words)
    const spaced = !UNSPACED.test(words)
    const edge = (side: '<=' | '<'): string => (spaced ? (side === '<=' ? '(?<![\\p{L}\\p{N}])' : '(?![\\p{L}\\p{N}])') : '')
    const whole = `${edge('<=')}${escaped(words)}${edge('<')}`
    const at = new RegExp(whole, 'u').exec(left)?.index
    if (at === undefined) continue
    const own = flat.slice(at, at + words.length)
    const clear =
      /\s/u.test(words) ||
      (!spaced && words.length > 1) ||
      quoted.has(words) ||
      new RegExp(`\\b${NAMING}\\s+${whole}|${whole}\\s+${NAMING}\\b`, 'u').test(low) ||
      (at > 0 && low.length === flat.length && /^\p{Lu}/u.test(own) && own === writtenName(doc, step))
    // Its words are taken either way, so that a shorter step's words are not found inside them.
    left = left.replace(new RegExp(whole, 'gu'), (found) => ' '.repeat(found.length))
    if (!twice && !clear && at === 0 && low.length === flat.length && own === writtenName(doc, step)) first.push({ step, at, end: words.length })
    if (twice || !clear) continue
    found.push({ step, at })
    rest = rest.replace(new RegExp(`(?:\\b(?:the|my)\\s+)?(?:\\b${NAMING}\\s+)?["“'‘]?${whole}["”'’]?(?:\\s+${NAMING}\\b)?`, 'iu'), 'this')
  }
  for (const { step, at, end } of first) {
    const next = end + (FOLLOWED.exec(low.slice(end))?.[0].length ?? 0)
    if (next > end && found.some((other) => other.at === next)) found.push({ step, at })
  }
  if (found.length === 0 && !doc.canvas) {
    const the = THE_SHAPE.exec(low)
    const only = the ? one(steps.filter((step) => step.type === 'node' && step.shape === SHAPE_WORDS[the[1]!])) : undefined
    if (the && only) {
      found.push({ step: only, at: the.index })
      rest = rest.replace(new RegExp(THE_SHAPE.source, 'iu'), 'this')
    }
  }
  const more = MORE.test([...quoted].reduce((text, words) => text.replace(words, ' '), left))
  const named: LinkedBlock[] = []
  const beside: LinkedBlock[] = []
  // In the order they are named: "after Draft and Review" is a place for both.
  let place = false
  for (const { step, at } of found.sort((a, b) => a.at - b.at)) {
    const before = left.slice(0, at).replace(/(?:\s+(?:the|my|step|box|node|card|group|note))*\s*$/u, '')
    if (!/(?:^|\s)and$|,$/u.test(before)) place = PLACED.test(before)
    ;(place || more ? beside : named).push(step)
  }
  return { named, beside, ...(named.length === 1 && beside.length === 0 && PLAIN.some((form) => form.test(rest)) ? { rest } : {}) }
}

const escaped = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/gu, '\\$&')
/** A step's or a card's name as it is written, without quotes; a step's words, a card's first. */
const writtenName = (doc: Doc, step: LinkedBlock): string => (step.type === 'node' ? stepWords(step) : cardCalled(doc, step)).normalize('NFKC').replace(/["“”'‘’]/gu, '').replace(/\s+/gu, ' ').trim()
/** The same as a reference reads it, worked out once for each version of a step. */
const names = new WeakMap<LinkedBlock, { by: Block | undefined; name: string }>()
function nameOf(doc: Doc, step: LinkedBlock): string {
  // A card's name is its first words', which change without the card: kept with the words it was read from.
  const by = step.type === 'frame' ? doc.block.get(step.kids[0] ?? '') : step
  const known = names.get(step)
  if (known && known.by === by) return known.name
  const name = plain(writtenName(doc, step))
  names.set(step, { by, name })
  return name
}

/** On a canvas, words chosen in a card as the card they are in: an arrow and a new card go to cards. */
function onCards(doc: Doc, selection: Selection): Selection {
  const words = (selection.words ?? (selection.range ? [selection.range] : [])).map((piece) => piece.block)
  const blocks = [...new Set([...selection.blocks, ...words].map((id) => cardHolding(doc, id)?.id ?? id))]
  return blocks.length === selection.blocks.length && blocks.every((id, i) => id === selection.blocks[i]) ? selection : { blocks }
}

/** The steps chosen whole, and with them the steps a request may name: those the model is shown (NEAR). */
function shownOf(doc: Doc, aliases: Aliases): { chosen: LinkedBlock[]; steps: LinkedBlock[] } {
  const chosen = stepsOf(doc, aliases.selected.filter((s) => s.words === undefined).map((s) => s.id))
  return { chosen, steps: [...chosen, ...stepsOf(doc, aliases.near.map((n) => n.id))] }
}

/**
 * A link a request asks for, in alias terms, when code can make it with no model: from a step chosen to a step the
 * request names, or between the two steps chosen ("link these"). Undefined to leave it to the model.
 */
export function linkOps(link: LinkAsked, doc: Doc, aliases: Aliases): AiOp[] | undefined {
  const { chosen, steps } = shownOf(doc, aliases)
  for (const { sides, label, off } of link) {
    const read = sides === 'both' ? (aliases.selected.length === 2 && chosen.length === 2 ? [{ from: chosen[0]!, to: chosen[1]! }] : []) : linkSides(doc, sides, steps, chosen)
    const found = one(read.flatMap((each) => asLinked(each, { off })))
    // The step a link leaves changes, so it must be chosen (ai/scope.ts).
    if (found && chosen.includes(found.from)) return [{ op: 'link', from: aliases.alias(found.from.id)!, to: aliases.alias(found.to.id)!, ...(off ? { on: false } : label === undefined ? {} : { label }) }]
  }
  return undefined
}

/** The two ends of a link read in a request: as they are for one to make; for one to take away, only as a link there runs. */
function asLinked(ends: { from: LinkedBlock; to: LinkedBlock }, { off }: { off?: LinkWay['off'] | undefined }): { from: LinkedBlock; to: LinkedBlock }[] {
  const runs = (from: LinkedBlock, to: LinkedBlock): boolean => linksOf(from).some((each) => each.node === to.id)
  if (!off || runs(ends.from, ends.to)) return [ends]
  return off.either && runs(ends.to, ends.from) ? [{ from: ends.to, to: ends.from }] : []
}

/**
 * A new step a request asks for, in alias terms, with the words the request gives it or ready for its words: after or
 * before the step chosen or the step it names, or with nothing chosen where the person is looking. Undefined to leave
 * it to the model.
 */
export function newStepOps(ways: readonly StepAsked[], doc: Doc, aliases: Aliases): AiOp[] | undefined {
  const { chosen, steps } = shownOf(doc, aliases)
  const kind = doc.canvas ? 'card' : 'step'
  for (const step of ways) {
    // A canvas's cards have one shape: "add a decision" there is for the model to read.
    if (doc.canvas && step.shape !== undefined) return undefined
    const fresh = { kind, content: step.words ?? '', ...(step.shape === undefined ? {} : { shape: step.shape }) } as const
    if (step.at === 'here' || (step.place === undefined && aliases.selected.length === 0)) return [{ op: 'insert', at: 'here', ...fresh }]
    const lone = aliases.selected.length === 1 ? one(chosen) : undefined
    const place = step.place === undefined || POINTED.test(step.place) ? lone : one(namedOn(doc, steps, step.place))
    if (place) return [{ op: 'insert', at: step.at, ref: aliases.alias(place.id)!, ...fresh }]
  }
  return undefined
}
