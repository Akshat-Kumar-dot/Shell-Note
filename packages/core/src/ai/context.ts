// What the model is told. Two parts:
//
// - a fixed prefix: the core rules, one line per operation, and a few
//   examples. It depends only on the operation set and reply shape, so it is
//   byte-identical on every call and a local runtime can reuse its cache;
// - a short part for this call: the page, the selected blocks, their
//   neighbours, the notebook rules, recent edits when the request refers back,
//   and the request itself.
//
// On a board (v1.2), the prefix adds the board's rules, its operations and
// examples, and the part for this call shows each step with the steps it links
// to (ai/board.ts). On a canvas, its cards, arrows and groups in their place.
import { parseInline, plainText } from '../markdown/inline.js'
import { pipeTable } from '../markdown/table.js'
import { heldBy } from '../board/canvas.js'
import { cardMarkdown } from '../board/cardText.js'
import { waysOut } from '../board/lines.js'
import { isLinked, linksOf, type Block, type Doc, type LinkedBlock } from '../schema/doc.js'
import { ALIGNS, FONTS, INTO, ACTIONS, KINDS, SIZES, type OpSet, type Scope, type Shape } from '../schema/protocol.js'
import { Color, NodeShape } from '../schema/doc.js'
import type { Selection, WordRange } from '../select/selection.js'
import { boxPlace, type Aliases } from './alias.js'
import { tieSaid } from '../tie/say.js'
import { stepLine, waysSaid } from './board.js'
import { RULEBOOK } from './rulebook.generated.js'

export interface Prompt {
  /** The fixed prefix. */
  system: string
  /** The part for this call. */
  user: string
}

export interface PrefixOptions {
  set: OpSet
  shape: Shape
  maxOps: number
  /** Include worked examples. Default true; the benchmark compares both. */
  examples?: boolean
  /** One formatting operation: style also takes the word changes of mark, and mark is not offered. */
  merged?: boolean
  /** One call: the model writes new content in "content" itself, instead of a second call writing it. */
  inline?: boolean
  /** On a board (v1.2): the board's rules, its operations and examples follow the others'. Left out, the prefix is as before, byte for byte. */
  board?: boolean
  /** That board is a canvas: its cards' rules, operations and examples in place of a flowchart's. */
  canvas?: boolean
}

const list = (values: readonly string[]): string => values.join(', ')

/** The fixed prefix: identical for every call with the same options. */
export function systemPrompt(options: PrefixOptions): string {
  const listShape = options.shape === 'list'
  const changes = (what: string): string => (listShape ? `"set" lists ${what}, each as its own item` : `give ${what} as fields`)
  const roles = 'p: paragraph, h1 h2 h3: headings, li: bullet, oli: numbered item, todo: to-do, quote'
  const colours = `${list(Color.options)}, or a colour code the request gives`
  const blockChanges = `size (${list(SIZES)}), color (${colours}), font (${list(FONTS)}), align (${list(ALIGNS)}), role (${roles}), indent (in: make it a sub-point, out), done (true or false: tick or untick a to-do)`
  const wordChanges = 'bold, italic, strike, code, highlight, underline, sub (subscript), sup (superscript) (each true or false), link (true: link the words to the address in the request; false: remove a link)'
  const next = options.inline ? 'put the new content in "content"' : 'the new content is written next'
  const lines = [RULEBOOK.topics.core, '', ...(options.canvas ? [RULEBOOK.topics.canvas, ''] : options.board ? [RULEBOOK.topics.board, ''] : []), 'Operations:']
  if (options.merged) {
    lines.push(
      `- style: change blocks, or words; ${changes('the changes')}: ${blockChanges}, ${wordChanges}. On words, only color and the word changes.`,
    )
  } else {
    lines.push(
      `- style: change whole blocks; ${changes('the changes')}: ${blockChanges}. On words, only color.`,
      `- mark: change words, or all the words of one block; ${changes('the changes')}: ${wordChanges}, color (${colours}).`,
    )
  }
  lines.push(
    `- rewrite: new content for one block or one item of words: new words (simpler, shorter, in another language), a changed formula, diagram or table. Choose it${options.inline ? '' : ' only'}; ${next}.`,
    `- insert: add a new block (${list(KINDS)}) after or before a block, or "here" when HERE is given. A change inside a block, even adding to it, is a rewrite. Choose where and what kind; ${options.inline ? next : 'the content is written next'}.`,
    '- delete: remove blocks or words.',
    '- move: put a block after or before another block.',
    '- none: do nothing when the request is unclear or is not an edit, and say why in a few words.',
  )
  if (options.set === 'full') {
    lines.push(
      options.inline
        ? `- convert: turn blocks into one of: ${list(INTO)}; ${next}, one list item or step per line. To change one block's role (heading, bullet, numbered item, quote), use style.`
        : `- convert: turn blocks into one of: ${list(INTO)}. The new content is written next. To change one block's role (heading, bullet, numbered item, quote), use style.`,
      `- calc: one formula: ${list(ACTIONS)} ("derive" means differentiate; "check" checks worked steps). Code does the math.`,
    )
  }
  if (options.canvas) {
    lines.push(
      options.inline
        ? '- insert on a canvas: kind "card" for new cards "after" or "before" a card, each joined to it by an arrow, or "here" on their own, their Markdown in "content", a line --- between two cards; kind "flowchart" for a whole new map of cards "here", its Mermaid in "content".'
        : '- insert on a canvas: kind "card" for new cards "after" or "before" a card, each joined to it by an arrow, or "here" on their own; kind "flowchart" for a whole new map of cards "here". Their words are written next.',
      '- link: draw an arrow from a SELECTED card ("from") to another card ("to"), with "label" for the words on it, "path" (straight, curved) and "line" (dotted, thick); "on": false takes the arrow away.',
      '- style a card: "color" colours the card; the other changes go to all its words. To change its words, rewrite it.',
    )
  } else if (options.board) {
    lines.push(
      options.inline
        ? '- insert on a board: kind "flowchart" for a whole new flowchart "here", its Mermaid in "content"; kind "step" for new steps "after" or "before" a step, one step per line of "content", the steps after it moving along, or "here" on their own. Give "shape" when a new step is not a box.'
        : '- insert on a board: kind "flowchart" for a whole new flowchart "here"; kind "step" for new steps "after" or "before" a step, the steps after it moving along, or "here" on their own. Give "shape" when a new step is not a box. Their words are written next.',
      '- link: point a SELECTED step ("from") to another step ("to"), with "label" for the words on it, "path" (straight, curved) and "line" (dotted, thick); "on": false takes the link away.',
      `- style a step: "shape" (${list(NodeShape.options)}; pill for a start or an end, diamond for a decision, cylinder for data) or "color". To change its words, rewrite it.`,
    )
  }
  lines.push(
    '',
    options.maxOps === 1
      ? 'Reply with JSON: {"ops":[ ... ]}, with one operation.'
      : `Reply with JSON: {"ops":[ ... ]}. Usually one operation; up to ${options.maxOps} only when the request asks for several different changes.`,
  )
  if (options.inline) {
    lines.push('', 'In "content", follow the rules for its kind.', '', 'Text:', RULEBOOK.topics.text, '', 'Formula:', RULEBOOK.topics.math, '', 'Diagram:', RULEBOOK.topics.diagram)
    if (options.canvas) lines.push('', 'Card:', RULEBOOK.topics.card, '', 'Flowchart:', RULEBOOK.topics.flowchart)
    else if (options.board) lines.push('', 'Flowchart:', RULEBOOK.topics.flowchart, '', 'Steps: the words of each new step, one step per line, a few words each.')
  }
  if (options.examples !== false) {
    lines.push('', 'Examples:', ...examples(listShape, options.merged === true, options.inline === true))
    if (options.canvas) lines.push(...canvasExamples(listShape, options.inline === true))
    else if (options.board) lines.push(...boardExamples(listShape, options.inline === true))
  }
  return lines.join('\n')
}

/** The examples of a board's requests (v1.2): written by hand and the same for every board, never a person's own charts. */
function boardExamples(listShape: boolean, inline: boolean): string[] {
  const decision = listShape ? '"set":[{"shape":"diamond"}]' : '"shape":"diamond"'
  return [
    inline
      ? 'ASK a flowchart of making tea → {"ops":[{"op":"insert","at":"here","kind":"flowchart","content":"flowchart TD\\n  A([Start]) --> B[Boil the water]\\n  B --> C{Milk?}\\n  C -->|yes| D[Add the milk]\\n  C -->|no| E([Pour])\\n  D --> E"}]}'
      : 'ASK a flowchart of making tea → {"ops":[{"op":"insert","at":"here","kind":"flowchart"}]}',
    inline
      ? 'ASK add review and publish after this → {"ops":[{"op":"insert","at":"after","ref":"a","kind":"step","content":"Review\\nPublish"}]}'
      : 'ASK add review and publish after this → {"ops":[{"op":"insert","at":"after","ref":"a","kind":"step"}]}',
    'ASK if it fails, go back to the draft → {"ops":[{"op":"link","from":"a","to":"c","label":"fails"}]}',
    `ASK make this a decision → {"ops":[{"op":"style","ids":["a"],${decision}}]}`,
  ]
}

/** The examples of a canvas's requests, the same for every canvas. */
function canvasExamples(listShape: boolean, inline: boolean): string[] {
  const green = listShape ? '"set":[{"color":"green"}]' : '"color":"green"'
  return [
    inline
      ? 'ASK a map of a trip to Japan → {"ops":[{"op":"insert","at":"here","kind":"flowchart","content":"flowchart LR\\n  A[Trip to Japan] --> B[Tokyo]\\n  A --> C[Kyoto]\\n  A -->|before| D[Rail pass]"}]}'
      : 'ASK a map of a trip to Japan → {"ops":[{"op":"insert","at":"here","kind":"flowchart"}]}',
    inline
      ? 'ASK two things to pack for this → {"ops":[{"op":"insert","at":"after","ref":"a","kind":"card","content":"**Passport**\\n---\\n**Umbrella**\\nIt rains in June."}]}'
      : 'ASK two things to pack for this → {"ops":[{"op":"insert","at":"after","ref":"a","kind":"card"}]}',
    'ASK this comes after the hotel is booked → {"ops":[{"op":"link","from":"a","to":"c","label":"once booked"}]}',
    `ASK make this card green → {"ops":[{"op":"style","ids":["a"],${green}}]}`,
  ]
}

function examples(listShape: boolean, merged: boolean, inline: boolean): string[] {
  const style = listShape ? '"set":[{"color":"red"},{"align":"center"}]' : '"color":"red","align":"center"'
  const bold = listShape ? '"set":[{"bold":true}]' : '"bold":true'
  return [
    `ASK make the title red and centred → {"ops":[{"op":"style","ids":["a"],${style}}]}`,
    merged ? `ASK bold the selected words → {"ops":[{"op":"style","ids":["b"],${bold}}]}` : `ASK bold the selected words → {"ops":[{"op":"mark","id":"b",${bold}}]}`,
    inline
      ? 'ASK say it more simply → {"ops":[{"op":"rewrite","id":"b","content":"A push or a pull changes how things move."}]}'
      : 'ASK say it more simply → {"ops":[{"op":"rewrite","id":"b"}]}',
    'ASK put this below the formula → {"ops":[{"op":"move","id":"a","at":"after","ref":"c"}]}',
    inline
      ? 'ASK add a diagram of these steps after it → {"ops":[{"op":"insert","at":"after","ref":"b","kind":"diagram","content":"flowchart LR\\n  A[Measure] --> B[Divide]"}]}'
      : 'ASK add a diagram of these steps after it → {"ops":[{"op":"insert","at":"after","ref":"b","kind":"diagram"}]}',
    inline
      ? 'ASK make a table of these results here → {"ops":[{"op":"insert","at":"here","kind":"table","content":"| Day | Rain |\\n| --- | --- |\\n| Mon | 3 |"}]}'
      : 'ASK make a table of these results here → {"ops":[{"op":"insert","at":"here","kind":"table"}]}',
    'ASK ok so → {"ops":[{"op":"none","why":"Unclear: what should change?"}]}',
  ]
}

export interface CallInput {
  doc: Doc
  selection: Selection
  aliases: Aliases
  instruction: string
  /** Recent AI edits as short lines, sent only when the request refers back ("same for this one"). */
  recent?: readonly string[]
  /**
   * The person sent a picture with the request. Only the step that writes the
   * content sees it, so this call is told it exists: without it, "make this
   * graph" points at nothing, and a model declines (found in testing).
   */
  picture?: boolean
}

/** The part for this call. */
export function userPrompt(input: CallInput): string {
  const { doc, selection, aliases } = input
  const board = doc.kind === 'board'
  const lines: string[] = []
  if (board) {
    // How much the board holds, never what: what is chosen and the steps around it follow.
    const held = doc.page[doc.pages[0] ?? '']?.free.length ?? 0
    const what = doc.canvas ? 'CANVAS' : 'BOARD'
    lines.push(held === 0 ? `${what} empty` : `${what} ${held} ${held === 1 ? 'block' : 'blocks'}`)
  } else {
    const firstPage = pageOf(doc, aliases.selected[0]?.id ?? hereAnchor(selection))
    if (firstPage !== undefined) lines.push(`PAGE ${doc.pages.indexOf(firstPage) + 1}/${doc.pages.length}`)
  }
  /** A block as the model reads it: on a board, a step with the steps it links to, by their aliases. */
  const line = (id: string, max: number): string => {
    const block = doc.block.get(id)!
    if (board && block.type === 'node') return stepLine(block, aliases.alias, max)
    if (doc.canvas && isLinked(block, true)) return cardLine(doc, block, max, aliases.alias)
    // What a picture or handwriting is fastened to, on an endless sheet: a circle, and the word in it.
    const tied = tieSaid(block)?.replace(/ it$/u, ' the text above it')
    return `${blockLine(block, max)}${tied === undefined ? '' : `, ${tied}`}`
  }

  if (aliases.selected.length > 0) {
    lines.push('SELECTED')
    for (const { alias, id, words } of aliases.selected) lines.push(`${alias} ${words ? wordsLine(doc, words) : line(id, 300)}`)
  }
  if (board) lines.push(`HERE: where the person is looking on the ${doc.canvas ? 'canvas' : 'board'}`)
  else if (selection.here) {
    const here = selection.here
    if ('parent' in here) {
      const before = aliases.near.find((n) => n.side === 'before')
      lines.push(`HERE: a place in the text${before ? `, after ${before.alias}` : ', at the start'}`)
    } else {
      // A Select box: new things go only into it (v1.1).
      const place = boxPlace(doc, aliases)
      lines.push(place === 'words' ? 'HERE: after the chosen words' : place === 'blocks' ? 'HERE: after the chosen blocks' : 'HERE: an empty area of the page')
    }
  }
  if (aliases.near.length > 0) {
    lines.push('NEAR')
    for (const near of aliases.near) lines.push(board ? `${near.alias} ${line(near.id, 80)}` : `${near.alias} ${near.side}: ${blockLine(doc.block.get(near.id)!, 80)}`)
  }
  if (doc.rules.length > 0) lines.push('NOTEBOOK RULES', ...doc.rules.map((rule) => `- ${rule}`))
  if (input.recent && input.recent.length > 0 && refersBack(input.instruction)) lines.push('EARLIER', ...input.recent.slice(-2))
  if (input.picture) lines.push('PICTURE: sent with the request; the step that writes the content sees it')
  lines.push('ASK', input.instruction.trim())
  return lines.join('\n')
}

/** True when a request points back at an earlier edit: "same", "again", "this one too". */
export function refersBack(instruction: string): boolean {
  return /\b(same|again|too|also|as well|likewise|like before|like that)\b/iu.test(instruction)
}

/** One line describing a block of a note, a card of a canvas with its words and arrows among them; `alias` names the cards arrows lead to. */
export function lineOf(doc: Doc, block: Block, max: number, alias: (id: string) => string | undefined): string {
  return doc.canvas && isLinked(block, true) ? cardLine(doc, block, max, alias) : blockLine(block, max)
}

/**
 * A card or a group of a canvas as the model reads it: what it is and its words, or the cards it holds, then the cards
 * its arrows lead to by their aliases: card # Hotel / Check in after 3 → b, c "if it rains", 1 not shown.
 */
function cardLine(doc: Doc, block: LinkedBlock, max: number, alias: (id: string) => string | undefined): string {
  const ways = waysSaid(linksOf(block), alias)
  if (block.type === 'frame') return `card ${short(cardMarkdown(doc, block), max) || '(empty)'}${ways}`
  if (block.type === 'area') {
    const held = heldBy(doc, block)
    const named = held.flatMap((id) => alias(id) ?? [])
    const rest = held.length - named.length
    return `group "${short(block.name, max)}" holds ${[...named, ...(rest > 0 ? [`${rest} not shown`] : [])].join(', ') || 'nothing'}${ways}`
  }
  // Without its arrows as the note keeps them, by its own ids.
  const bare = { ...block }
  delete bare.to
  return `${blockLine(bare, max)}${ways}`
}

/** Text on one line, a line's end shown as " / ", cut to `max` characters. */
function short(text: string, max: number): string {
  const one = text.replace(/\s*\n\s*/gu, ' / ').trim()
  return one.length > max ? `${one.slice(0, max)}…` : one
}

/** One line describing a block: its kind, then its content cut to `max` characters. */
export function blockLine(block: Block, max: number, canvas?: true): string {
  const cut = (text: string): string => short(text, max)
  switch (block.type) {
    case 'text': {
      const role = block.indent > 0 ? `${block.role}+${block.indent}` : block.role
      const tick = block.role === 'todo' ? (block.done ? ' [x]' : ' [ ]') : ''
      return `${role}${tick} ${cut(block.md) || '(empty)'}`
    }
    case 'math':
      return `math ${cut(block.tex) || '(empty)'}${block.value === undefined ? '' : ` = ${block.value}`}${waysOut(block)}`
    case 'image':
      return `image ${cut(block.alt ?? '') || '(no description)'}${waysOut(block)}`
    case 'diagram':
      return `diagram ${cut(block.src) || '(empty)'}${waysOut(block)}`
    case 'ink':
      return block.text === undefined ? `ink (${block.strokes.length} strokes)` : `ink "${cut(block.text)}"`
    case 'table':
      return `table ${cut(pipeTable(block.rows, block.head === true))}`
    case 'node':
      return `${block.shape} ${cut(block.md) || '(empty)'}${waysOut(block)}`
    case 'frame':
      return `${canvas ? 'card' : 'frame'}${waysOut(block)}`
    case 'area':
      return `${canvas ? 'group' : 'area'} "${cut(block.name)}"${waysOut(block)}`
    case 'embed':
      return `${block.note === undefined ? 'file' : 'note'} "${cut(block.name)}"${waysOut(block)}`
    case 'break':
      return 'page break'
  }
}

/**
 * Words chosen inside a block, as the model sees them (protocol v1.1): the
 * words, then the text around them, cut at word ends:
 * words "stays at rest" in: "An object at rest stays at rest unless a force…"
 */
export function wordsLine(doc: Doc, words: WordRange, around = 50): string {
  const text = textOf(doc.block.get(words.block))
  let from = Math.max(0, words.start - around)
  let to = Math.min(text.length, words.end + around)
  if (from > 0) from = text.lastIndexOf(' ', from) + 1
  if (to < text.length) to = Math.max(words.end, text.indexOf(' ', to) === -1 ? text.length : text.indexOf(' ', to))
  const one = (part: string): string => part.replace(/\s+/gu, ' ').trim()
  const excerpt = `${from > 0 ? '…' : ''}${one(text.slice(from, to))}${to < text.length ? '…' : ''}`
  return `words "${one(text.slice(words.start, words.end))}" in: "${excerpt}"`
}

/** The words of a text block, in the positions a selection range uses. */
export function textOf(block: Block | undefined): string {
  return block?.type === 'text' ? plainText(parseInline(block.md)) : ''
}

function hereAnchor(selection: Selection): string | undefined {
  const here = selection.here
  if (!here) return undefined
  return 'parent' in here ? here.parent : here.page
}

function pageOf(doc: Doc, id: string | undefined): string | undefined {
  if (id === undefined) return undefined
  const block = doc.block.get(id)
  if (!block) return doc.page[id] ? id : undefined
  if ('page' in block) return block.page
  const frame = doc.block.get(block.parent)
  return frame && 'page' in frame ? frame.page : undefined
}

/** Prefix options that match a request scope. */
export function prefixFor(scope: Scope, examples = true): PrefixOptions {
  return { set: scope.set, shape: scope.shape, maxOps: scope.maxOps, examples, ...(scope.merged ? { merged: true } : {}), ...(scope.inline ? { inline: true } : {}), ...(scope.board ? { board: true } : {}), ...(scope.canvas ? { canvas: true } : {}) }
}
