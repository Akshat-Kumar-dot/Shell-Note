// A table in a frame, drawn as Word draws one (Stage 3a): its columns at the
// widths they were given, as wide as it was made, in its look; and the handles
// that change it: ⊕ at its top left corner to choose or move it, each border
// between two columns to drag, its left and right edges for the outer columns,
// each row's lower line for its height, and the bottom right corner for its
// width, every column with it; and a small + where a line between two rows or
// columns begins, for a new one there. A drag shows the new sizes at once and hands
// them to the editor on release, so each is one undo step. Widths are shares in thousandths (core's cols and
// width): a cell keeps its column's share as prosemirror-tables' colwidth, so
// columns added or taken away keep the others' widths.
import { columnShares, equalShares, SHARE_TOTAL } from '@shellnote/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { addColumn, addRow, TableMap } from '@tiptap/pm/tables'
import type { EditorView, NodeView, ViewMutationRecord } from '@tiptap/pm/view'
import { mm } from '../geometry.js'
import { rowStart, setHeights, tallestRow } from './tableRows.js'

/** The narrowest a column can be dragged to: 5% of the table. */
export const MIN_SHARE = 50
/** The narrowest a table can be made: a fifth of its frame. */
export const MIN_WIDTH = 200

/** Each column's share of the table's width, from its first row; undefined when no cell has one, as in a table never sized. */
export function columnWidths(table: PMNode): number[] | undefined {
  const map = TableMap.get(table)
  const widths: (number | null)[] = []
  for (let c = 0; c < map.width; c++) {
    const pos = map.map[c]!
    const colwidth = table.nodeAt(pos)!.attrs.colwidth as number[] | null
    widths.push(colwidth?.[c - map.colCount(pos)] ?? null)
  }
  return widths.some((width) => width !== null) ? columnShares(widths) : undefined
}

/** How far outside the table its + buttons lie, and how near a line's beginning the mouse is for one to show, in screen pixels (theme.css). */
const PLUS_OUT = 22
const PLUS_NEAR = 10

/** The narrowest an outer column can be dragged to by the table's edge, as a share of the frame's width. */
const MIN_OUTER = 40

/** A table's sizes: its columns' shares of its width, and its width and the room at its left as shares of the frame's. */
export interface TableSize {
  shares: readonly number[]
  width: number
  left: number
}

/**
 * A table whose left or right edge was dragged `by`, in thousandths of its frame's width (to the right when positive):
 * the outer column there gets wider or narrower, and the others stay as wide as they were, as does the other edge.
 */
export function edgeDragged({ shares, width, left }: TableSize, edge: 'left' | 'right', by: number): TableSize {
  const columns = shares.map((share) => (share * width) / SHARE_TOTAL)
  const outer = edge === 'left' ? 0 : columns.length - 1
  const least = Math.max(Math.min(columns[outer]!, MIN_OUTER) - columns[outer]!, MIN_WIDTH - width)
  const most = edge === 'left' ? left : SHARE_TOTAL - left - width
  const more = Math.round(Math.min(most, Math.max(least, edge === 'left' ? -by : by)))
  if (more === 0) return { shares, width, left }
  columns[outer]! += more
  return { shares: columnShares(columns), width: width + more, left: edge === 'left' ? left - more : left }
}

/** The shares a table is drawn with: its own, or equal ones. */
export function sharesOf(table: PMNode): number[] {
  return columnWidths(table) ?? equalShares(TableMap.get(table).width)
}

/** Each column's left edge, as a share of the table's width. */
function edges(shares: readonly number[]): number[] {
  let at = 0
  return shares.map((share) => (at += share) - share)
}

const percent = (share: number): string => `${share / (SHARE_TOTAL / 100)}%`

/** Lucide's "move" icon (ISC), as the handle Word shows. */
export const MOVE_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20"/><path d="m15 19-3 3-3-3"/><path d="m19 9 3 3-3 3"/><path d="M2 12h20"/><path d="m5 9-3 3 3 3"/><path d="m9 5 3-3 3 3"/></svg>'

function part(className: string, attributes: Record<string, string> = {}): HTMLElement {
  const element = document.createElement('span')
  element.className = className
  element.contentEditable = 'false'
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  return element
}

/** A CSS pixel, in 0.01 mm. */
const PX = 2540 / 96
/** How near a row's lower line a press is on it, in screen pixels (theme.css draws the strip as wide). */
const ON_LINE = 5

/**
 * A row, at least as tall as it was made. While its lower line is dragged its height is only drawn, which the editor is
 * not told of: it is a change once the line is let go.
 */
export class RowView implements NodeView {
  readonly dom: HTMLElement
  readonly contentDOM: HTMLElement
  #node: PMNode

  constructor(node: PMNode) {
    this.#node = node
    this.dom = this.contentDOM = document.createElement('tr')
    this.#draw()
  }

  update(node: PMNode): boolean {
    if (node.type !== this.#node.type) return false
    this.#node = node
    this.#draw()
    return true
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type === 'attributes' && mutation.target === this.dom
  }

  #draw(): void {
    const height = this.#node.attrs.height as number | null
    this.dom.style.height = height === null ? '' : mm(height)
  }
}

export class TableView implements NodeView {
  readonly dom: HTMLElement
  readonly contentDOM: HTMLElement
  #node: PMNode
  readonly #view: EditorView
  readonly #getPos: () => number | undefined
  readonly #colgroup: HTMLElement
  readonly #borders: HTMLElement
  /** The borders between columns; the two edges lie after them. */
  readonly #between: HTMLElement

  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined, onHandle?: (id: string, event: PointerEvent) => void) {
    this.#node = node
    this.#view = view
    this.#getPos = getPos
    this.dom = document.createElement('div')
    this.dom.className = 'nw-grid'
    const table = document.createElement('table')
    this.#colgroup = document.createElement('colgroup')
    this.contentDOM = document.createElement('tbody')
    table.append(this.#colgroup, this.contentDOM)
    const handle = part('nw-table-handle', { role: 'button', 'aria-label': 'Choose or move the table', title: 'Click to choose the table, drag to move it' })
    handle.innerHTML = MOVE_ICON
    this.#borders = part('nw-col-borders')
    this.#between = part('nw-col-between')
    this.#borders.append(this.#between, ...(['left', 'right'] as const).map((edge) => part('nw-col-border', { 'data-edge': edge, title: `Drag to change the ${edge === 'left' ? 'first' : 'last'} column’s width` })))
    const corner = part('nw-table-corner', { title: "Drag to change the table's width" })
    this.dom.append(table, handle, this.#borders, corner)
    handle.addEventListener('pointerdown', (event) => {
      const pos = this.#getPos()
      const id = pos === undefined ? undefined : (this.#view.state.doc.resolve(pos).parent.attrs.id as string | null)
      if (id && onHandle) onHandle(id, event)
    })
    this.#borders.addEventListener('pointerdown', (event) => this.#dragBorder(event))
    corner.addEventListener('pointerdown', (event) => this.#dragCorner(event, corner))
    this.contentDOM.addEventListener('pointerdown', (event) => this.#dragRow(event))
    this.dom.addEventListener('pointermove', (event) => this.#showPlus(event.buttons === 0 ? this.#plusAt(event) : undefined))
    this.dom.addEventListener('pointerleave', () => this.#showPlus(undefined))
    // Before any other press on the table: the + lies over its lines.
    this.dom.addEventListener('pointerdown', (event) => this.#pressPlus(event), true)
    this.contentDOM.addEventListener('dblclick', (event) => {
      const row = this.#lineAt(event)
      if (row !== undefined) this.#setHeight(row, null)
    })
    this.#draw()
  }

  update(node: PMNode): boolean {
    if (node.type !== this.#node.type) return false
    this.#node = node
    this.#draw()
    return true
  }

  /** The handles, the columns' widths and the table's own width are this view's: only the cells are the editor's. */
  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target)
  }

  /** A press on a handle is the handle's, not a place for the caret. */
  stopEvent(event: Event): boolean {
    if (event instanceof MouseEvent && this.#plusAt(event)?.on) return true
    if (event.target instanceof Element && event.target.closest('.nw-table-handle, .nw-col-border, .nw-table-corner') !== null) return true
    return event instanceof MouseEvent && /^(?:pointer|mouse|click|dblclick)/u.test(event.type) && this.#lineAt(event) !== undefined
  }

  /**
   * The + the mouse is near, or on: at the left end of a row's lower line, for a row below it, or at the top of a
   * column's right border, for a column after it. They are drawn by the row and the border themselves (theme.css), so
   * they lie right on any page.
   */
  #plusAt(event: MouseEvent): { of: 'row' | 'column'; index: number; at: HTMLElement; on: boolean } | undefined {
    if (!this.#view.editable || !(event.target instanceof Element) || (event instanceof PointerEvent && event.pointerType === 'touch')) return undefined
    const border = event.target.closest<HTMLElement>('.nw-col-border:not([data-edge="left"])')
    if (border) {
      const down = event.clientY - this.dom.getBoundingClientRect().top
      const index = border.dataset.edge === 'right' ? this.#between.childElementCount : Number(border.dataset.col)
      return down < PLUS_NEAR ? { of: 'column', index, at: border, on: down < -4 } : undefined
    }
    // Over the table's left edge, whose strip lies on the rows' ends, the row is the one there.
    const row = event.target.closest('.nw-col-border')
      ? [...this.contentDOM.children].find((one) => Math.abs(event.clientY - one.getBoundingClientRect().bottom) <= PLUS_NEAR)
      : event.target.closest('tr')
    if (!row || row.parentElement !== this.contentDOM) return undefined
    const { left, bottom } = row.getBoundingClientRect()
    const across = event.clientX - left
    if (across < -PLUS_OUT || across > PLUS_NEAR || Math.abs(event.clientY - bottom) > PLUS_NEAR) return undefined
    return { of: 'row', index: [...this.contentDOM.children].indexOf(row), at: row as HTMLElement, on: across < -4 }
  }

  #plus: HTMLElement | undefined
  #showPlus(plus: { at: HTMLElement } | undefined): void {
    if (this.#plus === plus?.at) return
    delete this.#plus?.dataset.plus
    this.#plus = plus?.at
    if (this.#plus) this.#plus.dataset.plus = ''
  }

  /** A press on a +: a row below the line, as tall as the one above it, or a column after it, as wide as the others are on the whole. */
  #pressPlus(down: PointerEvent): void {
    const plus = down.button === 0 ? this.#plusAt(down) : undefined
    const pos = this.#getPos()
    if (!plus?.on || pos === undefined) return
    down.preventDefault()
    down.stopPropagation()
    this.#showPlus(undefined)
    const table = this.#node
    const rect = { map: TableMap.get(table), tableStart: pos + 1, table, top: 0, left: 0, right: 0, bottom: 0 }
    const tr = this.#view.state.tr
    if (plus.of === 'row') {
      addRow(tr, rect, plus.index + 1)
      const made = tr.doc.nodeAt(pos)!
      setHeights(tr, pos + 1, made, new Map([[plus.index + 1, table.child(plus.index).attrs.height as number | null]]))
      // Into its first cell.
      tr.setSelection(TextSelection.create(tr.doc, pos + 1 + rowStart(made, plus.index + 1) + 2))
    } else {
      addColumn(tr, rect, plus.index + 1)
      const made = tr.doc.nodeAt(pos)!
      tr.setSelection(TextSelection.create(tr.doc, pos + 1 + TableMap.get(made).map[plus.index + 1]! + 1))
    }
    this.#view.dispatch(tr)
    this.#view.focus()
  }

  /** The row whose lower line the mouse or the pen is on. A finger is never: it scrolls there, or places the caret. */
  #lineAt(event: MouseEvent): number | undefined {
    if (event instanceof PointerEvent && event.pointerType === 'touch') return undefined
    const cell = event.target instanceof Element ? event.target.closest('td, th') : null
    const row = cell?.closest('tr')
    if (!row || row.parentElement !== this.contentDOM || Math.abs(event.clientY - row.getBoundingClientRect().bottom) > ON_LINE) return undefined
    return [...this.contentDOM.children].indexOf(row)
  }

  #size(): TableSize {
    const { width, left } = this.#node.attrs as { width: number | null; left: number | null }
    return { shares: sharesOf(this.#node), width: width ?? SHARE_TOTAL, left: left ?? 0 }
  }

  #showSize({ shares, width, left }: TableSize): void {
    this.#show(shares)
    this.dom.style.width = percent(width)
    this.dom.style.marginLeft = left === 0 ? '' : percent(left)
  }

  #draw(): void {
    this.#showSize(this.#size())
    this.dom.dataset.look = (this.#node.attrs.look as string | null) ?? 'grid'
  }

  /** Columns at these widths, and a border to drag between each two. */
  #show(shares: readonly number[]): void {
    const cols = this.#colgroup.children
    while (cols.length > shares.length) cols[cols.length - 1]!.remove()
    while (cols.length < shares.length) this.#colgroup.append(document.createElement('col'))
    shares.forEach((share, i) => ((cols[i] as HTMLElement).style.width = percent(share)))
    const lefts = edges(shares).slice(1)
    const borders = this.#between.children
    while (borders.length > lefts.length) borders[borders.length - 1]!.remove()
    while (borders.length < lefts.length) this.#between.append(part('nw-col-border', { title: 'Drag to change the columns’ widths' }))
    lefts.forEach((left, i) => {
      const border = borders[i] as HTMLElement
      border.dataset.col = String(i)
      border.style.left = percent(left)
    })
  }

  #dragBorder(down: PointerEvent): void {
    const border = down.target instanceof Element ? down.target.closest<HTMLElement>('.nw-col-border') : null
    if (!border || down.button !== 0) return
    down.preventDefault()
    if (border.dataset.edge !== undefined) return this.#dragEdge(down, border, border.dataset.edge as 'left' | 'right')
    const col = Number(border.dataset.col)
    const start = sharesOf(this.#node)
    const pair = start[col]! + start[col + 1]!
    if (pair < 2 * MIN_SHARE) return
    const across = this.dom.getBoundingClientRect().width
    let shares = start
    this.dom.dataset.resizing = ''
    this.#track(
      border,
      down,
      (event) => {
        const left = Math.min(pair - MIN_SHARE, Math.max(MIN_SHARE, start[col]! + Math.round(((event.clientX - down.clientX) / across) * SHARE_TOTAL)))
        shares = start.map((share, i) => (i === col ? left : i === col + 1 ? pair - left : share))
        this.#show(shares)
      },
      (done) => {
        delete this.dom.dataset.resizing
        if (done && shares !== start) this.#setShares(shares)
        else this.#draw()
      },
    )
  }

  #dragEdge(down: PointerEvent, handle: HTMLElement, edge: 'left' | 'right'): void {
    const across = this.dom.parentElement?.getBoundingClientRect().width
    if (!across) return
    const start = this.#size()
    let size = start
    this.dom.dataset.resizing = ''
    this.#track(
      handle,
      down,
      (event) => {
        size = edgeDragged(start, edge, ((event.clientX - down.clientX) / across) * SHARE_TOTAL)
        this.#showSize(size)
      },
      (done) => {
        delete this.dom.dataset.resizing
        if (done && size.width !== start.width) this.#setShares(size.shares, size)
        else this.#draw()
      },
    )
  }

  #dragRow(down: PointerEvent): void {
    const index = down.button === 0 ? this.#lineAt(down) : undefined
    if (index === undefined) return
    down.preventDefault()
    const row = this.contentDOM.children[index] as HTMLElement
    const start = row.getBoundingClientRect().height
    // Screen pixels to a CSS pixel, as the page is zoomed; and how tall its words make it.
    const scale = this.dom.getBoundingClientRect().width / this.dom.offsetWidth || 1
    const own = row.style.height
    row.style.height = ''
    const words = row.getBoundingClientRect().height
    row.style.height = own
    const most = tallestRow(this.dom)
    let height: number | null | undefined
    this.dom.dataset.resizing = 'row'
    this.#track(
      down.target as HTMLElement,
      down,
      (event) => {
        const tall = start + event.clientY - down.clientY
        height = tall <= words ? null : Math.min(most, Math.round((tall / scale) * PX))
        row.style.height = height === null ? '' : mm(height)
      },
      (done) => {
        delete this.dom.dataset.resizing
        if (done && height !== undefined) this.#setHeight(index, height)
        else row.style.height = own
      },
    )
  }

  #setHeight(row: number, height: number | null): void {
    const pos = this.#getPos()
    if (pos === undefined || row >= this.#node.childCount) return
    const tr = setHeights(this.#view.state.tr, pos + 1, this.#node, new Map([[row, height]]))
    if (tr.docChanged) this.#view.dispatch(tr)
  }

  #dragCorner(down: PointerEvent, corner: HTMLElement): void {
    if (down.button !== 0) return
    down.preventDefault()
    const frame = this.dom.parentElement?.getBoundingClientRect()
    if (!frame) return
    const left = this.dom.getBoundingClientRect().left
    const { width: before, left: room } = this.#size()
    let width = before
    this.dom.dataset.resizing = ''
    this.#track(
      corner,
      down,
      (event) => {
        width = Math.min(SHARE_TOTAL - room, Math.max(MIN_WIDTH, Math.round(((event.clientX - left) / frame.width) * SHARE_TOTAL)))
        this.dom.style.width = percent(width)
      },
      (done) => {
        delete this.dom.dataset.resizing
        const pos = this.#getPos()
        if (!done || width === before || pos === undefined) return this.#draw()
        this.#view.dispatch(this.#view.state.tr.setNodeMarkup(pos, undefined, { ...this.#node.attrs, width: width === SHARE_TOTAL ? null : width }))
      },
    )
  }

  /** Follow a pointer pressed on a handle until it is let go (done) or the press is taken away (not done). */
  #track(handle: HTMLElement, down: PointerEvent, move: (event: PointerEvent) => void, end: (done: boolean) => void): void {
    handle.setPointerCapture(down.pointerId)
    const onMove = (event: PointerEvent): void => move(event)
    const finish = (event: PointerEvent): void => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', finish)
      handle.removeEventListener('pointercancel', finish)
      end(event.type === 'pointerup')
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', finish)
    handle.addEventListener('pointercancel', finish)
  }

  /** Give every cell its column's new share, and the table its new width and place, in one transaction: one undo step. */
  #setShares(shares: readonly number[], size?: TableSize): void {
    const pos = this.#getPos()
    if (pos === undefined) return
    const table = this.#node
    const map = TableMap.get(table)
    const tr = this.#view.state.tr
    if (size) tr.setNodeMarkup(pos, undefined, { ...table.attrs, width: size.width === SHARE_TOTAL ? null : size.width, left: size.left === 0 ? null : size.left })
    for (const cellPos of new Set(map.map)) {
      const cell = table.nodeAt(cellPos)!
      const from = map.colCount(cellPos)
      tr.setNodeMarkup(pos + 1 + cellPos, undefined, { ...cell.attrs, colwidth: shares.slice(from, from + (cell.attrs.colspan as number)) })
    }
    this.#view.dispatch(tr)
  }
}
