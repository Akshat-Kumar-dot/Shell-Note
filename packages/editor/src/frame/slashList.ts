// What the list that opens at "/" on an empty line holds, and what of it the letters typed after the sign leave.
import type { Role } from '@shellnote/core'

export type SlashKind = Exclude<Role, 'p'> | 'table' | 'picture' | 'formula' | 'diagram'

export interface SlashEntry {
  kind: SlashKind
  label: string
  /** The words that find it, besides its label's. */
  also: string
  /** What typing at the start of a line does the same. */
  typed?: string
}

export const SLASH_ENTRIES: readonly SlashEntry[] = [
  { kind: 'h1', label: 'Heading 1', also: 'h1 title', typed: '#' },
  { kind: 'h2', label: 'Heading 2', also: 'h2 subtitle', typed: '##' },
  { kind: 'h3', label: 'Heading 3', also: 'h3', typed: '###' },
  { kind: 'li', label: 'Bullet list', also: 'bullets bulleted points unordered', typed: '-' },
  { kind: 'oli', label: 'Numbered list', also: 'numbers ordered', typed: '1.' },
  { kind: 'todo', label: 'To-do list', also: 'todo do task tasks checkbox checklist', typed: '[]' },
  { kind: 'quote', label: 'Quote', also: 'quotation blockquote', typed: '>' },
  { kind: 'table', label: 'Table', also: 'grid rows columns' },
  { kind: 'picture', label: 'Picture', also: 'image img photo' },
  { kind: 'formula', label: 'Formula', also: 'maths equation latex tex' },
  { kind: 'diagram', label: 'Diagram', also: 'flowchart chart mermaid' },
]

/** A table's size, columns first as the grid says it, and the most of each that is made at once. */
export interface TableSize {
  columns: number
  rows: number
}
const USUAL: TableSize = { columns: 3, rows: 3 }
const MOST: TableSize = { columns: 20, rows: 50 }
const SIZE = /\s*(\d{1,2})\s*[x×*]\s*(\d{1,2})$/iu

/** The size typed after the word ("/table 4x2"), or the usual one. */
export function sizeTyped(query: string): TableSize {
  const found = SIZE.exec(query)
  if (!found) return USUAL
  const within = (value: string, most: number): number => Math.min(most, Math.max(1, Number(value)))
  return { columns: within(found[1]!, MOST.columns), rows: within(found[2]!, MOST.rows) }
}

/** A size on its way: "/table 4", "/table 4x". */
const BEGUN = /\s+\d{1,2}(?:\s*[x×*]\s*\d{0,2})?$/iu

/** The entries that what is typed after the sign leaves: every word of it begins a word of the entry's. None: the list goes. */
export function slashEntries(query: string): SlashEntry[] {
  // A space, a number or another sign straight after it: words being written, a path or a sum.
  if (query !== '' && !/^\p{L}/u.test(query)) return []
  return SLASH_ENTRIES.filter((entry) => {
    const typed = (entry.kind === 'table' ? query.replace(BEGUN, '') : query).toLowerCase().split(/\s+/u).filter(Boolean)
    const words = `${entry.label} ${entry.also}`.toLowerCase().split(' ')
    return typed.every((part) => words.some((word) => word.startsWith(part)))
  })
}
