// How a new note starts: its kind, and its paper laid out as A4 pages, one endless sheet that grows down, or one that
// grows every way (layout.ts). Each is A4 upright, a sketch's paper dotted, and each can be changed in the note's menu.
// Left unsaid, a text note is one endless sheet that grows down, a sketch one that grows every way, and a mixed note
// and a note of no kind are pages. A board starts as one endless page of dots, and stays a board; it is one of two: a
// flowchart, or a canvas of cards.
import { apply } from '../apply.js'
import { createDoc } from '../create.js'
import type { Doc, NoteKind } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import { joinPages } from './join.js'
import type { Layout } from './layout.js'

/** What a new note can be started as: a note of a kind, a board being a flowchart, or a canvas, the other board. */
export type StartKind = NoteKind | 'canvas'

/** How a note of each kind is laid out when nothing else is asked. */
export function layoutOf(kind: StartKind | undefined): Layout {
  return kind === 'text' ? 'endless down' : kind === 'sketch' ? 'endless every way' : 'pages'
}

/** A new note started as a note of this kind (none: kept as it is), its paper laid out as asked or as its kind's is. */
export function startAs(doc: Doc, kind: StartKind | undefined, layout: Layout = layoutOf(kind)): Doc {
  // A note never becomes a board: a new board is made as one, with the new note's id and title.
  if (kind === 'board' || kind === 'canvas') return { ...createDoc({ title: doc.title, ...(kind === 'canvas' ? { canvas: true } : { board: true }) }), id: doc.id }
  let out = kind === undefined ? doc : apply(doc, [{ op: 'update', id: doc.id, set: { kind } }]).doc
  if (kind === 'sketch') {
    const dots: Op[] = out.pages.map((id) => ({ op: 'update', id, set: { bg: 'dots' } }))
    out = apply(out, dots).doc
  }
  if (layout === 'pages') return out
  out = joinPages(out)
  if (layout === 'endless every way') out = apply(out, [{ op: 'update', id: out.pages[0]!, set: { wide: true } }]).doc
  return out
}
