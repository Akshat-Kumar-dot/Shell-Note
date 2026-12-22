// Two texts, one beginning a page where the other ended the page before, as a page put in between them or an endless
// sheet made pages leaves them: Backspace at the start of the second, or Delete at the end of the first, makes them one
// text that runs on, as it takes out a page break in a word processor. The next press joins the two paragraphs.
import { joinTexts, partsOf, sizedPage, textBefore, type Doc, type Frame, type Id } from '@shellnote/core'
import type { EditorView } from '@tiptap/pm/view'
import type { EditorStore } from '../store.js'

/** The text a text goes on in at the top of the page after its last, when there is one. */
function textAfter(doc: Doc, frame: Frame): Frame | undefined {
  const next = doc.pages[doc.pages.indexOf(partsOf(doc, frame).at(-1)!.page) + 1]
  for (const id of sizedPage(doc.page[next ?? ''])?.free ?? []) {
    const block = doc.block.get(id)
    if (block?.type === 'frame' && textBefore(doc, block)?.id === frame.id) return block
  }
  return undefined
}

/**
 * Join a text with the one before it (Backspace) or after it (Delete), in one undo step. Returns where the caret goes:
 * a text, a block in it and how far along that; undefined when there is nothing to join and the key does what it does.
 */
export function joinAtEdge(store: EditorStore, frameId: Id, view: EditorView, key: string): { frame: Id; block?: Id; offset?: number } | undefined {
  const { selection, doc: words } = view.state
  const frame = store.doc.block.get(frameId)
  if (!selection.empty || frame?.type !== 'frame' || frame.next !== undefined) return undefined
  const { $from } = selection
  if ($from.depth !== 1 || $from.parent.type.name !== 'textBlock') return undefined
  if (key === 'Backspace') {
    const { role, indent, above } = $from.parent.attrs as { role: string; indent: number; above?: number | null }
    // A heading becomes a paragraph first, and an indent goes, as anywhere else in a text.
    if ($from.index(0) !== 0 || $from.parentOffset !== 0 || role !== 'p' || indent > 0 || above) return undefined
    const before = textBefore(store.doc, frame)
    if (!before) return undefined
    store.apply(joinTexts(store.doc, before, frame), { origin: 'join' })
    return frame.kids[0] === undefined ? { frame: before.id } : { frame: before.id, block: frame.kids[0], offset: 0 }
  }
  if ($from.index(0) !== words.childCount - 1 || $from.parentOffset !== $from.parent.content.size) return undefined
  const after = textAfter(store.doc, frame)
  if (!after) return undefined
  const block = $from.parent.attrs.id as Id
  store.apply(joinTexts(store.doc, frame, after), { origin: 'join' })
  return { frame: frameId, block, offset: $from.parentOffset }
}
