// With the Type tool, a click on bare paper puts the caret on the nearest line
// of text, as Word does: beside a line, at its
// start or end; above the text, at its start; below it, at its end. The Free
// cursor still makes a new frame where it clicks. A click on words with another
// tool in hand (Select, or the pen's tap) puts the caret in them, and a key
// typed while nothing has the caret goes where the caret last was.
import { partsOf, type Doc, type Id } from '@shellnote/core'
import type { Editor } from '@tiptap/core'
import { GapCursor } from '@tiptap/pm/gapcursor'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { editorOf, frameEditors } from './frame/active.js'
import { sheetAt, textsDrawnOn } from './running.js'
import type { EditorStore } from './store.js'

/**
 * The text on a page nearest a point on the screen, with its editor and where it is drawn there: for one that runs on
 * through pages, its part on this one, and whether the text begins and ends on it.
 */
function nearestFrame(doc: Doc, pageId: Id, sheet: Element, x: number, y: number): { editor: Editor; rect: DOMRect; begins: boolean; ends: boolean } | undefined {
  let best: { editor: Editor; rect: DOMRect; begins: boolean; ends: boolean; distance: number } | undefined
  for (const { frame, rect } of textsDrawnOn(doc, pageId, sheet)) {
    const editor = frameEditors.get(frame.id)
    if (!editor || editor.isDestroyed) continue
    const distance = Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom))
    const parts = partsOf(doc, frame)
    if (!best || distance < best.distance) best = { editor, rect, distance, begins: parts[0]!.page === pageId, ends: parts.at(-1)!.page === pageId }
  }
  return best
}

/**
 * The caret at the start or the end of a frame's text: in its first or last
 * line, or, next to a table, picture or formula there, in the gap beside it,
 * where typing starts a new line. Every other kind of block in a frame is
 * closed to the caret, so that gap is always a valid place.
 */
function edge(doc: PMNode, end: boolean): Selection {
  const node = end ? doc.lastChild : doc.firstChild
  if (node?.type.name === 'textBlock') return end ? TextSelection.create(doc, doc.content.size - 1) : TextSelection.create(doc, 1)
  return node ? new GapCursor(doc.resolve(end ? doc.content.size : 0)) : end ? Selection.atEnd(doc) : Selection.atStart(doc)
}

/**
 * Put the caret in the text nearest a point on a page. True when the page has
 * text to put it in; then the frame's editor has the focus.
 */
export function caretNear(doc: Doc, pageId: Id, sheet: Element, x: number, y: number): boolean {
  const found = nearestFrame(doc, pageId, sheet, x, y)
  if (!found) return false
  const { editor, rect, begins, ends } = found
  const state = editor.state
  let selection: Selection
  if (y < rect.top && begins) selection = edge(state.doc, false)
  else if (y > rect.bottom && ends) selection = edge(state.doc, true)
  else {
    // Level with a line: its start when left of the text, its end when right of it. In the margin above or below a text
    // that runs on over the page, its first line there or its last.
    const top = Math.min(Math.max(y, rect.top + 2), rect.bottom - 2)
    const at = editor.view.posAtCoords({ left: Math.min(Math.max(x, rect.left + 1), rect.right - 1), top })
    selection = at ? Selection.near(state.doc.resolve(at.pos)) : edge(state.doc, true)
  }
  editor.view.dispatch(state.tr.setSelection(selection).scrollIntoView())
  editor.view.focus()
  return true
}

const said = (text: Element | null): boolean => text !== null && (text.textContent ?? '').trim() !== ''

/** Whether typed words lie under a point of the screen: a line of text, or a table's cell, with words in it. */
export const onWords = (x: number, y: number): boolean =>
  document.elementsFromPoint(x, y).some((el) => {
    if (said(el.closest('.ProseMirror .nw-text, .ProseMirror td, .ProseMirror th'))) return true
    // On a board only the box takes a press, never its words, so they are looked for by where they lie.
    if (!el.matches('div.nw-board .nw-frame')) return false
    return [...el.querySelectorAll('.nw-text, td, th')].some((text) => {
      const { left, right, top, bottom } = text.getBoundingClientRect()
      return x >= left && x <= right && y >= top && y <= bottom && said(text)
    })
  })

/**
 * The caret at a point of the screen, as a click puts it: in the typed words there, or on the nearest line of the page.
 * At once, so the next key typed lands there. True when it was put.
 */
export function caretAt(store: EditorStore, x: number, y: number): boolean {
  const under = document.elementsFromPoint(x, y)
  const frame = under.map((el) => el.closest<HTMLElement>('.nw-frame[data-id]')).find((el) => el !== null)
  const editor = frame?.dataset.id === undefined ? undefined : editorOf(store, frame.dataset.id)
  if (editor && !editor.isDestroyed) {
    // The words of a box on a board can be pointed at only once it has the caret.
    if (store.doc.kind === 'board') editor.view.focus()
    const found = editor.view.posAtCoords({ left: x, top: y })
    if (found) {
      const { state } = editor
      editor.view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(found.pos))).scrollIntoView())
      editor.view.focus()
      return true
    }
  }
  const sheet = under.map((el) => sheetAt(el, y)).find((el) => el !== null)
  const page = sheet?.dataset.page
  return sheet !== undefined && page !== undefined && store.doc.page[page] !== undefined && caretNear(store.doc, page, sheet, x, y)
}

/**
 * A key's words typed into an editor where its caret is, as if typed there: its typing rules apply ("# " at the start
 * of a line makes a heading), and so do the marks switched on for the next words. False when the editor has no caret
 * in words to take them (a picture chosen in it, or the caret beside a table), where nothing is typed. `ready` runs
 * just before, only when it will type.
 */
export function typeAt(editor: Editor, text: string, ready?: () => void): boolean {
  const { view } = editor
  const { selection } = view.state
  if (!(selection instanceof TextSelection) || !selection.$from.parent.inlineContent) return false
  ready?.()
  view.focus()
  const { from, to } = view.state.selection
  const insert = (): Transaction => view.state.tr.insertText(text, from, to)
  if (!view.someProp('handleTextInput', (f) => f(view, from, to, text, insert))) view.dispatch(insert().scrollIntoView())
  return true
}
