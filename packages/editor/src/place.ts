// The caret where it was left: where each note was last typed in is kept on this device, beside the notes and never in
// them, and when the note is opened again the caret is there, in sight, ready to type at. On a touch screen it is only
// shown, grey, so that no keyboard comes up unasked. Nothing is taken from whoever is already doing something: a box
// being typed in keeps the keys, and a press, a key or a scroll meanwhile stops it all.
import type { Doc, Id } from '@shellnote/core'
import type { Editor } from '@tiptap/core'
import { Selection } from '@tiptap/pm/state'
import { deskOf, toBlock } from './desks.js'
import { activeEditor, frameEditors } from './frame/active.js'
import { isInkTool, type EditorStore } from './store.js'

/** A caret's place: its block, and how far into it, in the editor's own count (a table's cells and a caption are in it). */
export interface CaretPlace {
  block: Id
  at: number
}

const KEY = 'shellnote:caret-places'
/** The notes kept, those typed in last. */
const MOST = 300
/** How long after the caret last moved it is written down. */
const SOON = 400
/** Between the caret and the desk's edge, at least, in pixels, for it to count as in sight. */
const CLEAR = 48
/** How long the page may still settle after opening (its width fitted, its fonts read), the caret kept in sight. */
const SETTLING = 800

/** What is written down: each note's id, with the caret's place in it, the last typed in at the end. */
type Kept = [note: Id, block: Id, at: number][]

/** What was written down, whatever is there now: only lines that make sense are taken. */
export function readPlaces(text: string | null): Kept {
  try {
    const value: unknown = JSON.parse(text ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((one): one is Kept[number] => Array.isArray(one) && one.length === 3 && typeof one[0] === 'string' && typeof one[1] === 'string' && Number.isSafeInteger(one[2]) && one[2] >= 0)
  } catch {
    return []
  }
}

/** The lines with some notes' places put in, each note once, no more than are kept. */
export function withPlaces(kept: Kept, moved: ReadonlyMap<Id, CaretPlace>): Kept {
  return [...kept.filter(([note]) => !moved.has(note)), ...[...moved].map(([note, { block, at }]): Kept[number] => [note, block, at])].slice(-MOST)
}

/** Moved since they were last written down. */
const moved = new Map<Id, CaretPlace>()
let timer: ReturnType<typeof setTimeout> | undefined

function write(): void {
  clearTimeout(timer)
  timer = undefined
  if (moved.size === 0) return
  try {
    // Read again first: another tab has notes of its own there.
    localStorage.setItem(KEY, JSON.stringify(withPlaces(readPlaces(localStorage.getItem(KEY)), moved)))
    moved.clear()
  } catch {
    // Storage is off: the places last until the page closes.
  }
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', write)

function placeIn(note: Id): CaretPlace | undefined {
  const now = moved.get(note)
  if (now) return now
  try {
    const found = readPlaces(localStorage.getItem(KEY)).find(([id]) => id === note)
    return found && { block: found[1], at: found[2] }
  } catch {
    return undefined
  }
}

/** The notes whose caret is followed: those of the library, once open. A sample is not. */
const followed = new WeakSet<EditorStore>()

/** The caret moved in a text of a note. */
export function caretMoved(store: EditorStore, editor: Editor): void {
  if (!followed.has(store)) return
  const { $head } = editor.state.selection
  const block = $head.depth === 0 ? null : ($head.node(1).attrs.id as Id | null)
  if (block === null) return
  moved.set(store.doc.id, { block, at: $head.pos - $head.before(1) })
  timer ??= setTimeout(write, SOON)
}

/** The text that holds a block now, wherever it has been moved to. */
function frameWith(doc: Doc, block: Id): Id | undefined {
  const found = doc.block.get(block)
  const parent = found && 'parent' in found ? doc.block.get(found.parent) : undefined
  return parent?.type === 'frame' ? parent.id : undefined
}

/** Whether the keys may go to the note: nobody is typing in a box or answering a question. */
const keysFree = (): boolean => !document.activeElement?.closest('input, textarea, select, [contenteditable="true"], [aria-modal="true"]') && !document.querySelector('[aria-modal="true"]')
/** Whether taking the focus would bring up a keyboard on the screen. */
const byTouch = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

/** The caret put at a place in the text that holds it; false while that text is not drawn. */
function put(place: CaretPlace, frame: Id, takeKeys: boolean): Editor | false {
  const editor = frameEditors.get(frame)
  if (!editor || editor.isDestroyed) return false
  let start: number | undefined
  let size = 0
  editor.state.doc.forEach((node, pos) => {
    if (node.attrs.id === place.block) [start, size] = [pos, node.nodeSize]
  })
  if (start === undefined) return false
  // Changed since on another device, a shorter block has its end for the caret.
  const at = start + Math.max(1, Math.min(place.at, size - 1))
  editor.view.dispatch(editor.state.tr.setSelection(Selection.near(editor.state.doc.resolve(at), -1)))
  if (takeKeys) editor.view.focus()
  else activeEditor.set(frame, editor)
  return editor
}

/** Move the desk so that the caret is in sight, when it is not. */
function inSight(store: EditorStore, editor: Editor): void {
  const desk = deskOf(store)
  if (!desk || editor.isDestroyed) return
  const view = desk.getBoundingClientRect()
  const at = editor.view.coordsAtPos(editor.state.selection.head)
  if (at.top >= view.top + CLEAR && at.bottom <= view.bottom - CLEAR) return
  desk.scrollTop += (at.top + at.bottom) / 2 - (view.top + view.bottom) / 2
}

/**
 * A note has opened: from now on its caret's place is kept, and the caret goes back to where it was left. Once for each
 * opening. `keys` says whether the note has the keys, as one of two side by side may not. Returns the function that lets
 * go of the note, when it closes.
 */
export function followCaret(store: EditorStore, keys: boolean): () => void {
  // A board has its own: the part of it last in view.
  if (store.doc.kind === 'board') return () => undefined
  followed.add(store)
  const letGo = (): void => void followed.delete(store)
  const place = placeIn(store.doc.id)
  const frame = place && frameWith(store.doc, place.block)
  // With the pen in hand, the page is where the pen is wanted.
  if (!place || frame === undefined || isInkTool(store.tool)) return letGo

  const until = performance.now() + SETTLING
  const stops = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
  let on = true
  const stop = (): void => {
    on = false
    for (const name of stops) window.removeEventListener(name, stop, true)
  }
  for (const name of stops) window.addEventListener(name, stop, { capture: true, passive: true })
  let editor: Editor | false = false
  const again = (): void => {
    if (!on) return
    if (!editor || editor.isDestroyed) {
      editor = put(place, frame, keys && keysFree() && !byTouch())
      // On a page far from the first, not drawn yet: it is once it is near.
      if (!editor) toBlock(store, place.block)
    }
    if (editor) inSight(store, editor)
    if (performance.now() < until) requestAnimationFrame(again)
    else stop()
  }
  again()
  return () => {
    stop()
    letGo()
  }
}
