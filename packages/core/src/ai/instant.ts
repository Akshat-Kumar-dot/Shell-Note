// Instant edits: what code does with no model and no tokens (tier 0). One entry
// point, used by runEdit and by the prompt box's ⚡ line, so that what the box
// says will happen is what happens.
//
// First the short commands the instant functions read as they stand: find
// and replace (ai/swap.ts), a table change spelled out (ai/tableEdit.ts), a
// change of look (ai/tier0.ts). Then the router (ai/intent.ts), which reads a
// longer request as such commands; each still runs through those functions.
import { apply, type Applied } from '../apply.js'
import { idTaken, newId as randomId } from '../ids.js'
import type { Box } from '../ink/geometry.js'
import { checkInline } from '../markdown/inline.js'
import type { Doc, Id, Role } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import type { AiOp } from '../schema/protocol.js'
import { selectByKind, type ByKind } from '../select/kind.js'
import type { Selection, WordRange } from '../select/selection.js'
import type { ContentValidators } from '../validate/content.js'
import { ValidationError } from '../validate/errors.js'
import { makeAliases, type Aliases } from './alias.js'
import { ARROW_WORDS, chooseNamed, middleOf } from './board.js'
import { compile } from './compile.js'
import { chosenTexts, occurrences, readRequest, type Band } from './intent.js'
import { outsideScope } from './scope.js'
import { swapOf, swapOps } from './swap.js'
import { tableEditOps } from './tableEdit.js'
import { tier0 } from './tier0.js'

export interface Instant {
  /** What was done, in alias terms, for the edit log. */
  ai: AiOp[]
  /** The internal operations. */
  ops: Op[]
  /** The note after them; missing when nothing needed to change. */
  result?: Applied
  /** exact: a short command as typed; sure or likely: read from a longer request (ai/intent.ts). */
  band: 'exact' | Band
  /** What it does, in a few words: "replace 2 × “Smith” with “Akshat”". */
  summary: string
}

export interface InstantInput {
  doc: Doc
  selection: Selection
  aliases: Aliases
  instruction: string
  validators?: ContentValidators
  newId?: () => Id
  /** On a board, what the person is looking at: a new step with nothing chosen goes in its middle. */
  view?: Box
  /** On a board, steps the request names besides those it changes (chooseByKind). */
  near?: readonly Id[]
}

/** New ids that clash neither with the document nor with each other. */
export function freshIds(doc: Doc): () => Id {
  const used = new Set<Id>()
  return () => {
    const id = randomId((candidate) => idTaken(doc, candidate) || used.has(candidate))
    used.add(id)
    return id
  }
}

/**
 * What a request acts on: "all headings" and the like become the selection,
 * and the request loses those words; on a board, the steps a link or a new
 * step is asked between are chosen too (ai/board.ts). Every request starts
 * here, the model's too.
 */
export function chooseByKind(doc: Doc, selection: Selection, instruction: string, view?: Box): { selection: Selection; instruction: string; byKind: ByKind | undefined; near?: Id[] } {
  const byKind = selectByKind(doc, selection, instruction)
  if (!byKind || byKind.selection.blocks.length === 0) {
    const named = chooseNamed(doc, selection, instruction, view)
    return { selection: named.selection, instruction: named.rest ?? instruction, byKind, ...(named.near ? { near: named.near } : {}) }
  }
  return { selection: byKind.selection, instruction: byKind.rest === '' ? instruction : byKind.rest, byKind }
}

/** The instant edit for a request, or undefined when it needs the model. Nothing is changed: the caller applies `result`. */
export function instantEdit(input: InstantInput): Instant | undefined {
  return run([input.instruction], input, 'exact') ?? (aboutOthers(input) ? undefined : read(input))
}

/** Whether a request on a board is about more than what is chosen, its arrows or other steps: no loose reading may take it for a change of what is chosen. */
const aboutOthers = ({ doc, instruction, near }: InstantInput): boolean => doc.kind === 'board' && ((near !== undefined && near.length > 0) || ARROW_WORDS.test(instruction))

function read(input: InstantInput): Instant | undefined {
  const reading = readRequest(input.instruction, input)
  // Several commands over chosen words would each move the others' places: one at a time, or the model.
  if (!reading || (reading.commands.length > 1 && input.aliases.pieces.length > 0)) return undefined
  return run(reading.commands, input, reading.band)
}

/** Run commands one after another, as one transaction; undefined when any is not instant after all. */
function run(commands: readonly string[], input: InstantInput, band: Instant['band']): Instant | undefined {
  const { doc, selection, aliases } = input
  const validators = input.validators ?? { md: checkInline }
  const newId = input.newId ?? freshIds(doc)
  const near = doc.kind === 'board' && input.view ? middleOf(input.view) : undefined
  const texts = chosenTexts(doc, aliases)
  const places = new Map<string, WordRange>(aliases.selected.flatMap((s) => (s.words ? [[s.alias, s.words] as const] : [])))
  let scratch = doc
  const ops: Op[] = []
  const ai: AiOp[] = []
  const said: string[] = []
  /** The note after these operations, when it is valid and keeps to what is chosen. */
  const tryOps = (more: Op[]): Doc | undefined => {
    try {
      const next = more.length === 0 ? scratch : apply(scratch, more, { validators }).doc
      return outsideScope(doc, next, selection, aliases) === null ? next : undefined
    } catch (error) {
      if (error instanceof ValidationError) return undefined
      throw error
    }
  }
  for (const command of commands) {
    // Find and replace, or a table change spelled out.
    const swap = swapOps(command, { doc: scratch, aliases }) ?? tableEditOps(command, { doc: scratch, aliases })
    const swapped = swap && tryOps(swap.ops)
    if (swap && swapped) {
      scratch = swapped
      ops.push(...swap.ops)
      ai.push(...swap.ai)
      said.push(swapSummary(command, texts))
      continue
    }
    // A change of look.
    const looks = tier0(command, { doc: scratch, selection, aliases })
    if (!looks) return undefined
    let compiled: Op[]
    try {
      compiled = looks.flatMap((op) => {
        // A step on a board comes with its words written: those the request gives, or none yet, ready for the person's.
        const content = wordsOf(op)
        const step = compile(op, { doc: scratch, aliases, selection, newId, places, ...(content === undefined ? {} : { content }), ...(near ? { near } : {}) })
        if (step.length > 0) scratch = apply(scratch, step).doc
        return step
      })
    } catch (error) {
      if (error instanceof ValidationError) return undefined
      throw error
    }
    if (outsideScope(doc, scratch, selection, aliases) !== null) return undefined
    ops.push(...compiled)
    ai.push(...looks)
    said.push(...looks.flatMap(describe))
  }
  let result: Applied | undefined
  try {
    result = ops.length === 0 ? undefined : apply(doc, ops, { baseRev: doc.rev, validators })
  } catch (error) {
    if (error instanceof ValidationError) return undefined
    throw error
  }
  return { ai, ops, ...(result ? { result } : {}), band, summary: [...new Set(said)].join(', ') }
}

/**
 * What the ⚡ line in the prompt box says a request will do, or undefined when it needs the model. Changes nothing.
 * On a board, `view` is what the person is looking at, as the edit itself is given it.
 */
export function instantPreview(request: { doc: Doc; selection: Selection; instruction: string; view?: Box }): { band: Instant['band']; summary: string } | undefined {
  const { selection, instruction, near } = chooseByKind(request.doc, request.selection, request.instruction, request.view)
  const aliases = makeAliases(request.doc, selection, request.view, near)
  const out = instantEdit({ doc: request.doc, selection, aliases, instruction, ...(near ? { near } : {}), ...(request.view ? { view: request.view } : {}) })
  return out && { band: out.band, summary: out.summary }
}

// ----- in words --------------------------------------------------------------------

function swapSummary(command: string, texts: readonly string[]): string {
  const asked = swapOf(command)
  // A table change spelled out says itself: "sort by Sales descending".
  if (!asked) return command.trim().replace(/^\p{Lu}/u, (ch) => ch.toLowerCase())
  const n = occurrences(texts, asked.find)
  return `replace ${n > 1 ? `${n} × ` : ''}“${asked.find}” with “${asked.put}”`
}

const ROLE_NAMES: Record<Role, string> = { p: 'paragraph', h1: 'heading 1', h2: 'heading 2', h3: 'heading 3', li: 'bullet', oli: 'numbered item', todo: 'to-do', quote: 'quote' }
const MARK_NAMES: Record<string, string> = { bold: 'bold', italic: 'italic', strike: 'strikethrough', code: 'code', highlight: 'highlight', underline: 'underline', sub: 'subscript', sup: 'superscript', link: 'link' }

/** The words a tier 0 operation comes with. */
const wordsOf = (op: AiOp): string | undefined => ('content' in op && typeof op.content === 'string' ? op.content : undefined)

/** A tier 0 operation in a few words: "blue", "size L", "heading 2", "bold", "diamond", "link", "new step". */
function describe(op: AiOp): string[] {
  if (op.op === 'delete') return ['delete']
  if (op.op === 'move') return [op.at === 'before' ? 'move up' : 'move down']
  if (op.op === 'link') return [op.on === false ? 'unlink' : 'link']
  if (op.op === 'insert') return [`new ${op.shape ?? op.kind}`]
  if (op.op === 'rewrite') return [`call it “${wordsOf(op) ?? ''}”`]
  if (op.op !== 'style' && op.op !== 'mark') return []
  const out: string[] = []
  const fields = op as Record<string, unknown>
  if (typeof fields.shape === 'string') out.push(fields.shape)
  if (typeof fields.color === 'string') out.push(fields.color === 'ink' ? 'default colour' : fields.color)
  if (typeof fields.size === 'string') out.push(`size ${fields.size.toUpperCase()}`)
  if (typeof fields.font === 'string') out.push(`${fields.font} font`)
  if (typeof fields.align === 'string') out.push(fields.align === 'center' ? 'centred' : `aligned ${fields.align}`)
  if (typeof fields.role === 'string') out.push(ROLE_NAMES[fields.role as Role])
  if (fields.indent !== undefined) out.push(fields.indent === 'in' ? 'indent' : 'outdent')
  if (fields.done !== undefined) out.push(fields.done ? 'ticked' : 'not ticked')
  for (const [key, name] of Object.entries(MARK_NAMES)) if (typeof fields[key] === 'boolean') out.push(fields[key] ? name : `not ${name}`)
  return out
}
