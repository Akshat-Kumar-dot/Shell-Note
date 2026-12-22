// "/" typed on an empty line opens a list of what the line can become: a heading, a list, a table, a picture. What is
// typed after it narrows the list and stays in the line, so a word the list does not know hides it and nothing is lost;
// put right, it is back. The keys stay in the text all along: the list is drawn beside the line (SlashMenu.tsx) from what is kept here.
import { type Block, type Doc, type Id, type Op, idTaken, newId } from '@shellnote/core'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { STARTER_DIAGRAM } from '../diagram.js'
import { styleOps } from '../format.js'
import { newTable, tableOp } from '../tables.js'
import { OUTSIDE } from './schema.js'
import { sizeTyped, slashEntries, type SlashEntry, type SlashKind } from './slashList.js'

/**
 * The list while it is open: the line it is for, what is typed after its sign, what that leaves, and the one chosen. While
 * a word it does not know stands there, it is kept with no entries, and not shown.
 */
export interface SlashOpen {
  /** The line's block; null for the moment between its first letter and the id that is given to it then. */
  id: Id | null
  /** Where the line's block begins in the editor. */
  at: number
  query: string
  entries: readonly SlashEntry[]
  chosen: number
}

const SLASH = new PluginKey<SlashOpen | null>('shellnoteSlash')

/** The list as it shows: null while it is closed, or hidden by a word it does not know. */
const shown = (state: EditorState): SlashOpen | null => {
  const open = SLASH.getState(state)
  return open && open.entries.length > 0 ? open : null
}

/** The ids the list and its lines have on the page, for the text to name the chosen one to a screen reader. */
export const SLASH_LIST = 'nw-slash'
export const slashLine = (kind: SlashKind): string => `${SLASH_LIST}-${kind}`

/** The line with the caret in it, when all it holds is the sign and what is typed after it. */
function lineOf({ selection }: EditorState): Pick<SlashOpen, 'id' | 'at' | 'query'> | undefined {
  const { $from } = selection
  if (!(selection instanceof TextSelection) || !selection.empty || $from.depth !== 1 || $from.parentOffset === 0) return undefined
  const { parent } = $from
  const text = parent.textContent
  if (parent.type.name !== 'textBlock' || !text.startsWith('/') || text.length !== parent.content.size) return undefined
  return { id: parent.attrs.id as Id | null, at: $from.before(1), query: text.slice(1) }
}

/** Whether the line now at a place was empty before a change. Asked of the line, since the caret can be told of late. */
function wasEmpty(tr: Transaction, at: number): boolean {
  const node = tr.before.nodeAt(tr.mapping.invert().map(at))
  return node?.type.name === 'textBlock' && node.content.size === 0
}

/** Open the list for a line begun elsewhere: a text just made by "/" typed on bare paper (DraftFrame.tsx). */
export function openSlash(view: EditorView): void {
  view.dispatch(view.state.tr.setMeta(SLASH, 'open'))
}
export function closeSlash(view: EditorView): void {
  if (SLASH.getState(view.state)) view.dispatch(view.state.tr.setMeta(SLASH, 'close'))
}
/** Take the list's choice to one of its lines, as the pointer does. */
export function chooseSlash(view: EditorView, chosen: number): void {
  view.dispatch(view.state.tr.setMeta(SLASH, chosen))
}

export interface SlashOptions {
  /** The list as it now stands, to be drawn; null when it is closed. */
  show: (open: SlashOpen | null) => void
  /** An entry chosen for the line. */
  choose: (open: SlashOpen, entry: SlashEntry) => void
}

export const slashExtension = ({ show, choose }: SlashOptions) =>
  Extension.create({
    name: 'shellnoteSlash',
    // Before every other key of the text: Enter, Tab and the arrows are the list's while it is open.
    priority: 1000,
    addProseMirrorPlugins() {
      return [
        new Plugin<SlashOpen | null>({
          key: SLASH,
          state: {
            init: () => null,
            apply: (tr, was, _before, now) => {
              const asked = tr.getMeta(SLASH) as 'open' | 'close' | number | undefined
              if (asked === 'close') return null
              if (typeof asked === 'number') return was && { ...was, chosen: asked }
              if (was && !tr.docChanged && !tr.selectionSet) return was
              const line = lineOf(now)
              if (!line) return null
              const typed = tr.docChanged && line.query === '' && wasEmpty(tr, line.at) && tr.getMeta(OUTSIDE) !== true && tr.getMeta('paste') !== true
              const goesOn = was !== null && tr.mapping.map(was.at) === line.at
              if (!goesOn && !typed && asked !== 'open') return null
              return { ...line, entries: slashEntries(line.query), chosen: goesOn && was.query === line.query ? was.chosen : 0 }
            },
          },
          props: {
            attributes: (state): Record<string, string> => {
              const open = shown(state)
              return open ? { 'aria-controls': SLASH_LIST, 'aria-activedescendant': slashLine(open.entries[open.chosen]!.kind) } : {}
            },
            handleKeyDown: (view, event) => {
              const open = shown(view.state)
              if (!open || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
              const { length } = open.entries
              if (event.key === 'ArrowDown') chooseSlash(view, (open.chosen + 1) % length)
              else if (event.key === 'ArrowUp') chooseSlash(view, (open.chosen + length - 1) % length)
              else if (event.key === 'Enter' || event.key === 'Tab') choose(open, open.entries[open.chosen]!)
              else if (event.key === 'Escape') closeSlash(view)
              else return false
              return true
            },
            handleDOMEvents: { blur: (view) => (closeSlash(view), false) },
          },
          view: () => ({
            update: (view, before) => {
              const open = shown(view.state)
              if (open !== shown(before)) show(open)
            },
            destroy: () => show(null),
          }),
        }),
      ]
    },
  })

/**
 * What an entry makes of its line, as operations: what was typed goes, and the line becomes what was chosen, or has it
 * put before it, the line left empty to go on in. A picture is only made way for: its file is still to be chosen. With
 * them, the block that was made, or undefined when it is the line itself.
 */
export function slashOps(doc: Doc, id: Id, kind: SlashKind, typed: { query?: string; tex?: string } = {}): { ops: Op[]; made?: Id } {
  const line = doc.block.get(id)
  const frame = line && 'parent' in line ? doc.block.get(line.parent) : undefined
  if (line?.type !== 'text' || frame?.type !== 'frame') return { ops: [] }
  const emptied: Op[] = line.md === '' ? [] : [{ op: 'splice', id, field: 'md', at: 0, del: line.md.length, ins: '' }]
  const at = frame.kids.indexOf(id)
  const add = (block: Block): { ops: Op[]; made: Id } => ({ ops: [...emptied, { op: 'add', block, at }], made: block.id })
  const fresh = { id: newId((taken) => idTaken(doc, taken)), r: 0, parent: frame.id }
  switch (kind) {
    case 'table': {
      const { rows, columns } = sizeTyped(typed.query ?? '')
      const op = tableOp(doc, frame.id, at, newTable(rows, columns))
      return { ops: [...emptied, op], made: op.block.id }
    }
    case 'diagram':
      return add({ ...fresh, type: 'diagram', lang: 'mermaid', src: STARTER_DIAGRAM })
    case 'formula':
      return typed.tex === undefined ? { ops: [] } : add({ ...fresh, type: 'math', tex: typed.tex })
    case 'picture':
      return { ops: emptied }
    default:
      return { ops: [...emptied, ...(line.role === kind ? [] : styleOps(doc, { blocks: [id] }, { role: kind }))] }
  }
}
