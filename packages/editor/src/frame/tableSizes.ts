// A table's rows and columns made even, or fitted to its words, as Word's layout tools do. What the words need is
// measured where the table is drawn, so it is right in any font and size; each is one change to the table.
import { columnShares, SHARE_TOTAL } from '@shellnote/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Command, EditorState, Transaction } from '@tiptap/pm/state'
import { isInTable, selectedRect, type TableRect } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { setHeights, tallestRow } from './tableRows.js'
import { MIN_WIDTH, sharesOf } from './tableView.js'

/** A CSS pixel, in 0.01 mm. */
const PX = 2540 / 96
/** Room over what a column's words need, in CSS pixels: its share is a whole thousandth, a little less than was measured. */
const SPARE = 2
/** The least a column is fitted to, in CSS pixels: one with no words can still be clicked. */
const LEAST = 24

/** The rows, or the columns, chosen when there are several; else all of them. */
function chosen({ top, bottom, left, right, map }: TableRect, of: 'rows' | 'columns'): [from: number, to: number] {
  const [from, to, all] = of === 'rows' ? [top, bottom, map.height] : [left, right, map.width]
  return to - from > 1 ? [from, to] : [0, all]
}

/** The table as it is drawn: its grid, and how many screen pixels a CSS pixel is, as the page is zoomed. */
function drawn(view: EditorView, rect: TableRect): { grid: HTMLElement; scale: number } | undefined {
  const grid = view.nodeDOM(rect.tableStart - 1)
  return grid instanceof HTMLElement && grid.offsetWidth > 0 ? { grid, scale: grid.getBoundingClientRect().width / grid.offsetWidth } : undefined
}

/** Give every cell its column's share (null: equal columns). */
export function setColumns(tr: Transaction, { table, map, tableStart }: Pick<TableRect, 'table' | 'map' | 'tableStart'>, shares: readonly number[] | null): Transaction {
  for (const pos of new Set(map.map)) {
    const cell: PMNode = table.nodeAt(pos)!
    const from = map.colCount(pos)
    tr.setNodeMarkup(tableStart + pos, undefined, { ...cell.attrs, colwidth: shares && shares.slice(from, from + (cell.attrs.colspan as number)) })
  }
  return tr
}

/** Rows as tall as each other: together as tall as they were, and no row less than its words. */
export const rowsEvenly: Command = (state, dispatch, view) => {
  if (!isInTable(state) || !view) return false
  const rect = selectedRect(state)
  const [from, to] = chosen(rect, 'rows')
  const table = drawn(view, rect)
  if (!table) return false
  const rows = [...table.grid.querySelectorAll<HTMLElement>(':scope > table > tbody > tr')].slice(from, to)
  const tall = (row: HTMLElement): number => row.getBoundingClientRect().height / table.scale
  const mean = rows.reduce((sum, row) => sum + tall(row), 0) / rows.length
  const own = rows.map((row) => row.style.height)
  for (const row of rows) row.style.height = ''
  const words = Math.max(...rows.map(tall))
  rows.forEach((row, i) => (row.style.height = own[i]!))
  const height = Math.min(tallestRow(table.grid), Math.max(Math.round(mean * PX), Math.ceil(words * PX)))
  dispatch?.(setHeights(state.tr, rect.tableStart, rect.table, new Map(rows.map((_, i) => [from + i, height]))))
  return true
}

/** Columns as wide as each other: together as wide as they were. */
export const columnsEvenly: Command = (state, dispatch) => {
  if (!isInTable(state)) return false
  const rect = selectedRect(state)
  const [from, to] = chosen(rect, 'columns')
  if (!dispatch) return true
  if (to - from === rect.map.width) dispatch(setColumns(state.tr, rect, null))
  else {
    const shares = sharesOf(rect.table)
    const mean = shares.slice(from, to).reduce((sum, share) => sum + share, 0) / (to - from)
    dispatch(setColumns(state.tr, rect, columnShares(shares.map((share, c) => (c >= from && c < to ? mean : share)))))
  }
  return true
}

const sized = (state: EditorState, rect: TableRect, width: number, left: number): Transaction =>
  state.tr.setNodeMarkup(rect.tableStart - 1, undefined, { ...rect.table.attrs, width: width === SHARE_TOTAL ? null : width, left: left === 0 ? null : left })

/**
 * Each column as wide as its words on one line, and each row as tall as its words. A table that would be wider than its
 * text is as wide as the text, its longer words on more lines.
 */
export const fitWords: Command = (state, dispatch, view) => {
  if (!isInTable(state) || !view) return false
  const rect = selectedRect(state)
  const table = drawn(view, rect)
  const across = table?.grid.parentElement?.getBoundingClientRect().width
  if (!table || !across) return false
  // The browser lays the table out by its words, as it does a table with no widths (theme.css), only while it is measured.
  table.grid.dataset.natural = ''
  const cells = [...table.grid.querySelectorAll(':scope > table > tbody > tr:first-child > *')]
  const widths = cells.flatMap((cell) => {
    const spans = (cell as HTMLTableCellElement).colSpan
    return Array<number>(spans).fill(Math.max(LEAST, cell.getBoundingClientRect().width / table.scale / spans + SPARE))
  })
  delete table.grid.dataset.natural
  const total = widths.reduce((sum, width) => sum + width, 0)
  const width = Math.min(SHARE_TOTAL, Math.max(MIN_WIDTH, Math.ceil((total / (across / table.scale)) * SHARE_TOTAL)))
  if (dispatch) {
    const left = Math.min((rect.table.attrs.left as number | null) ?? 0, SHARE_TOTAL - width)
    const tr = setColumns(sized(state, rect, width, left), rect, columnShares(widths))
    dispatch(setHeights(tr, rect.tableStart, rect.table, new Map(Array.from({ length: rect.map.height }, (_, row) => [row, null]))))
  }
  return true
}

/** As wide as its text, from edge to edge, the columns wider or narrower with it. */
export const fitText: Command = (state, dispatch) => {
  if (!isInTable(state)) return false
  dispatch?.(sized(state, selectedRect(state), SHARE_TOTAL, 0))
  return true
}
