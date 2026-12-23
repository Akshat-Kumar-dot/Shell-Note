// The editor last typed in, for the toolbar: with only a caret, Bold switches
// bold on for the next words typed there, as in any word processor. It is a
// frame's editor, or the caption editor of a picture placed on the page. The
// toolbar listens, since some buttons work only while an editor has the focus.
import type { Editor } from '@tiptap/core'
import { Selection } from '@tiptap/pm/state'
import { flushSync } from 'react-dom'
import type { EditorStore } from '../store.js'
import { Shared } from '../video/state.js'

/** Whose editor it is: a frame's id, `caption:` and a picture's id, or `step:` and a board's step's id. */
let active: { owner: string; editor: Editor } | undefined
/** The editor last typed in on each side of two notes side by side, kept while the other side has the keys. */
const kept = new WeakMap<Element, { owner: string; editor: Editor }>()
let version = 0
const listeners = new Set<() => void>()

function changed(): void {
  version++
  for (const listener of [...listeners]) listener()
}

export const activeEditor = {
  get: (): Editor | undefined => (active?.editor.isDestroyed ? undefined : active?.editor),
  /** The frame the active editor belongs to; undefined for a caption's editor, or a step's words. */
  frame: (): string | undefined => (active === undefined || active.editor.isDestroyed || active.owner.startsWith('caption:') || active.owner.startsWith('step:') ? undefined : active.owner),
  /** Called when an editor gets the focus. */
  set: (owner: string, editor: Editor): void => {
    active = { owner, editor }
    changed()
  },
  /** Called when an editor loses the focus. */
  blurred: (editor: Editor): void => {
    if (active?.editor === editor) changed()
  },
  clear: (editor: Editor): void => {
    if (active?.editor !== editor) return
    active = undefined
    changed()
  },
  /**
   * Two notes side by side: the keys go from the side drawn in `from` to the side drawn in `to`. The editor last typed
   * in on the side left is kept for it, and the one last typed in on the side taken comes back, so that keys typed with
   * no caret go where its grey caret is; with none there, none.
   */
  moveTo: (to: Element, from?: Element): void => {
    const now = active !== undefined && !active.editor.isDestroyed ? active : undefined
    if (now && from?.contains(now.editor.view.dom)) kept.set(from, now)
    if (now && to.contains(now.editor.view.dom)) return
    const back = kept.get(to)
    active = back && !back.editor.isDestroyed && to.contains(back.editor.view.dom) ? back : undefined
    changed()
  },
  /** Listen for the focus moving between editors, for React's useSyncExternalStore. */
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  snapshot: (): number => version,
}

/** Two notes side by side: the keys go to the side drawn in `to`, from the side drawn in `from` (activeEditor.moveTo). */
export const keysTo = (to: Element, from?: Element): void => activeEditor.moveTo(to, from)

/** Words typed outside a text block: a picture's caption, in a frame or under a picture on the page, and a table's cells and caption. */
const WORD_HOLDERS = new Set(['imageBlock', 'caption', 'tableCell', 'tableHeader', 'tableCaption'])

/** True when the caret or selection is in a caption or a table cell, where the toolbar's word marks act through the editor. */
export function inWords(editor: Editor): boolean {
  return WORD_HOLDERS.has(editor.state.selection.$from.parent.type.name)
}

/** Every frame's editor on screen, by frame id. */
export const frameEditors = new Map<string, Editor>()

const drawnListeners = new Set<(id: string) => void>()
/** Told of each frame whose editor is set up, once it is drawn. Returns the function that stops listening. */
export const onFrameDrawn = (listener: (id: string) => void): (() => void) => {
  drawnListeners.add(listener)
  return () => void drawnListeners.delete(listener)
}
/** A frame's editor is set up and drawn. */
export const frameDrawn = (id: string): void => {
  for (const listener of [...drawnListeners]) listener(id)
}

/**
 * Focus an editor with the caret in a block at an offset, or at the end when
 * the block is not in it. At once, not on the next frame as Tiptap's focus
 * does, so the next key typed lands here.
 */
export function focusAt(editor: Editor, block?: string, offset = 0): void {
  const { doc } = editor.state
  let at: number | undefined
  doc.forEach((node, pos) => {
    if (block !== undefined && node.attrs.id === block) at = pos + 1 + (node.isTextblock ? Math.min(offset, node.content.size) : 0)
  })
  const selection = at === undefined ? Selection.atEnd(doc) : Selection.near(doc.resolve(at))
  editor.view.dispatch(editor.state.tr.setSelection(selection).scrollIntoView())
  editor.view.focus()
}

/** The card of a canvas asked for its editor: a canvas draws its cards plainly, and gives an editor to the one typed in (board/BoardView.tsx). */
export const cardAsked = new Shared<string | undefined>(undefined)

/** A text box's editor, a canvas card's made now when it has none; none while the box is not drawn. */
export function editorOf(store: EditorStore, id: string): Editor | undefined {
  if (store.doc.canvas && !frameEditors.has(id) && store.doc.block.has(id)) {
    // The card typed in until now gives up its editor: its caret is let go of first, or it would ask for it back.
    if (active?.editor.isFocused) active.editor.view.dom.blur()
    flushSync(() => cardAsked.set(id))
  }
  return frameEditors.get(id)
}

/** The caret in a text box just made. It may be drawn already, or be drawn next: its editor takes the caret either way. */
export function typeInFrame(store: EditorStore, id: string): void {
  const editor = editorOf(store, id)
  if (editor) focusAt(editor)
  else store.focusRequest = { frame: id }
}
