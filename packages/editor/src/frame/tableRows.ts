// A table's rows as the person changes them: a row put in is as tall as the one it is put beside, as in Word, and each
// row's height is the row's own (core's `heights`, version 10).
import { MAX_ROW_HEIGHT } from '@shellnote/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Command, Transaction } from '@tiptap/pm/state'
import { addRowAfter, addRowBefore, isInTable, selectedRect } from '@tiptap/pm/tables'

/** The tallest a row of a table drawn in `element` may be made, in 0.01 mm: a row is never cut, so on A4 pages a page's writing area. */
export function tallestRow(element: Element): number {
  const text = element.closest<HTMLElement>('.nw-frame[data-run]')
  const page = text ? Number.parseFloat(text.style.getPropertyValue('--nw-run-tall')) * 100 : MAX_ROW_HEIGHT
  return Math.min(MAX_ROW_HEIGHT, page || MAX_ROW_HEIGHT)
}

/** Where row `row` of a table begins, from where the table's rows begin. */
export function rowStart(table: PMNode, row: number): number {
  let at = 0
  for (let r = 0; r < row; r++) at += table.child(r).nodeSize
  return at
}

/** Set some of a table's rows' heights, in 0.01 mm (null: as tall as its words). `start`: where the table's rows begin. */
export function setHeights(tr: Transaction, start: number, table: PMNode, heights: ReadonlyMap<number, number | null>): Transaction {
  for (const [row, height] of heights) {
    const node = table.child(row)
    if (node.attrs.height !== height) tr.setNodeMarkup(start + rowStart(table, row), undefined, { ...node.attrs, height })
  }
  return tr
}

const rowBeside =
  (below: boolean): Command =>
  (state, dispatch) => {
    if (!isInTable(state)) return false
    const { table, tableStart, top, bottom } = selectedRect(state)
    const [beside, at] = below ? [bottom - 1, bottom] : [top, top]
    const height = table.child(beside).attrs.height as number | null
    const as = (tr: Transaction): void => dispatch!(height === null ? tr : tr.setNodeMarkup(tableStart + rowStart(table, at), undefined, { height }))
    return (below ? addRowAfter : addRowBefore)(state, dispatch && as)
  }

/** A new row above the one the caret is in, and one below it. */
export const rowAbove = rowBeside(false)
export const rowBelow = rowBeside(true)
