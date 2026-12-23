// A note's kind, how its pages are shown and their size, as commands: each does what its line in the note's menu
// does, and the menu calls them. Each is one change of the note, which Undo takes back. A note made pages from one
// endless sheet is cut as it prints: its texts are measured as they print first (printed.tsx).
import { difference, joinPages, longPageOf, resizeOps, runningTexts, sheetOf, sheetSize, splitLong, type Doc, type Sheet, type Turn, sized, sizedPage } from '@shellnote/core'
import { measurePrinted } from '../printed.js'
import { layPages } from '../PrintPages.js'
import type { EditorStore } from '../store.js'
import type { Commands } from './run.js'
import { chooseTool } from './tools.js'

/** How many times a note changed while it was measured is measured again before it is cut as it now stands. */
const MEASURES = 3

/**
 * The open note, one endless sheet, made pages as it prints, shown as pages or (seamless) as one sheet with no page
 * breaks: one change. Returns how many pages it has.
 */
async function madePages(store: EditorStore, seamless: boolean): Promise<number> {
  for (let tries = 1; ; tries++) {
    const doc = store.doc
    const long = longPageOf(doc)
    if (!long) return doc.pages.length
    const texts = await measurePrinted(doc, long, store.assets.snapshot())
    // Changed while it was measured (typing goes on): measured again, or cut as it now stands.
    if (store.doc !== doc && tries < MEASURES) continue
    const now = store.doc
    const pages = splitLong(now, (frame) => texts.get(frame.id)?.lines ?? [])
    if (pages === now) throw new Error('This note cannot be made pages: as pages it would hold more than a note may. It stays one endless sheet.')
    const shown: Doc = seamless ? { ...pages, view: 'seamless' } : pages
    store.apply(difference(now, shown), { origin: 'toolbar' })
    return shown.pages.length
  }
}

/** A note's pages joined into one endless sheet: a text that runs on through them, and what lies beside it, as drawn on them. */
async function joinedPages(store: EditorStore): Promise<{ doc: Doc; joined: Doc }> {
  for (let tries = 1; ; tries++) {
    const doc = store.doc
    if (runningTexts(doc).length === 0) return { doc, joined: joinPages(doc) }
    const laid = await layPages(doc, store.assets.snapshot())
    if (store.doc === doc) return { doc, joined: joinPages(laid.doc, (text) => laid.feet.get(text.id) ?? []) }
    if (tries >= MEASURES) return { doc: store.doc, joined: joinPages(store.doc) }
  }
}

/** The open note made one endless sheet if it is pages, endless every way or as wide as its paper as `across` says: one change. */
async function madeEndless(store: EditorStore, across: boolean | undefined): Promise<void> {
  const { doc, joined } = longPageOf(store.doc) ? { doc: store.doc, joined: store.doc } : await joinedPages(store)
  const long = longPageOf(joined)
  if (!long) throw new Error('This note cannot be made one endless sheet: as one sheet it would hold more than a note may. It stays pages.')
  let target = joined
  if (across !== undefined && (long.wide === true) !== across) {
    const page: Record<string, unknown> = { ...long }
    if (across) page.wide = true
    else delete page.wide
    target = { ...joined, page: { ...joined.page, [long.id]: page as typeof long } }
  }
  const ops = difference(doc, target)
  if (ops.length > 0) store.apply(ops, { origin: 'toolbar' })
}

/** The command's words for the sizes, and the sizes' own names. */
const SHEET_NAMES: Record<string, Sheet> = { a4: 'A4', a5: 'A5', a6: 'A6', letter: 'Letter' }

/** The note's pages as its first page has them: its sheet (none for a size of its own) and which way up. */
export function pagesOf(doc: Doc): { sheet: Sheet | undefined; turn: Turn } {
  const first = sizedPage(doc.page[doc.pages[0]!])
  return first ? sheetOf(first) : { sheet: 'A4', turn: 'upright' }
}

/** A line for the agent's view of the app: the note's kind, its pages and how they are shown. */
export function pagesLine(store: EditorStore | undefined): string | undefined {
  if (!store) return undefined
  const doc = store.doc
  const { sheet, turn } = pagesOf(doc)
  const long = longPageOf(doc)
  if (long) return `a ${doc.kind ?? 'mixed'} note, one endless sheet of ${sheet ?? 'paper of its own size'} ${turn}, ${long.wide ? 'endless every way' : 'as wide as its paper'}`
  return `a ${doc.kind ?? 'mixed'} note, ${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'} ${sheet ?? 'of their own size'} ${turn}, ${doc.view === 'seamless' ? 'seamless' : 'shown as pages'}`
}

export function defineSheets(commands: Commands): void {
  commands.define('note.kind', ['note'], ({ type }, { note }) => {
    const doc = note.store.doc
    // A board's page is endless and a note's pages have a size: a board is made as one and stays one.
    if (doc.kind === 'board') throw new Error('This note is a board, and a board stays a board: note.new type=text, sketch or mixed makes a note of pages.')
    if (type === 'board' || type === 'canvas') throw new Error(`A note does not become a ${type}: note.new type=${type} makes a new one.`)
    if ((doc.kind ?? 'mixed') !== type) note.store.apply([{ op: 'update', id: doc.id, set: { kind: type } }], { origin: 'toolbar' })
    // The kind's own tools come first: the pen for a sketch, typing for a text note; a mixed note keeps the one in hand.
    if (type === 'sketch') chooseTool(note.store, 'pen')
    else if (type === 'text') chooseTool(note.store, 'type')
    return `a ${String(type)} note`
  })
  commands.define('note.seamless', ['note'], async ({ on }, { note }) => {
    const doc = note.store.doc
    const seamless = on !== false
    if (doc.kind === 'board') throw new Error('A board is one endless sheet, and stays one: it has no pages to show.')
    // One endless sheet is made pages first, cut as it prints, shown as asked in the same change.
    if (longPageOf(doc)) {
      const count = await madePages(note.store, seamless)
      return `${count} ${count === 1 ? 'page' : 'pages'}, as it prints, ${seamless ? 'shown as one sheet with no page breaks' : 'one below another'}`
    }
    // Pages is what a note without a view is shown as, so it is written as none.
    if ((doc.view === 'seamless') !== seamless) note.store.apply([{ op: 'update', id: doc.id, set: { view: seamless ? 'seamless' : null } }], { origin: 'toolbar' })
    return seamless ? 'seamless: one sheet, no page breaks' : 'pages, one below another'
  })
  commands.define('note.endless', ['note'], async ({ on }, { note }) => {
    const doc = note.store.doc
    if (doc.kind === 'board') throw new Error('A board is one endless sheet already, and stays one.')
    if (on !== false) {
      await madeEndless(note.store, undefined)
      const long = longPageOf(note.store.doc)
      return `one endless sheet, ${long?.wide ? 'growing every way' : 'as wide as its paper'}`
    }
    if (!longPageOf(doc)) return `pages already: ${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'}`
    const count = await madePages(note.store, false)
    return `${count} ${count === 1 ? 'page' : 'pages'}, cut as it prints`
  })
  commands.define('note.across', ['note'], async ({ on }, { note }) => {
    const doc = note.store.doc
    if (doc.kind === 'board') throw new Error('A board is endless every way already.')
    const across = on !== false
    // A note of pages is made one endless sheet that grows every way, in one change; never one as wide as its paper.
    if (!longPageOf(doc) && !across) throw new Error('This note is pages of its paper: note.endless on=true makes it one endless sheet as wide as its paper.')
    await madeEndless(note.store, across)
    return across ? 'endless every way: the sheet grows left, right and down as things are put near its edges' : 'as wide as its paper'
  })
  commands.define('page.size', ['note'], ({ sheet }, { note }) => {
    const doc = note.store.doc
    const first = sized(doc.page[doc.pages[0]!]!)
    const named = sheet === undefined ? sheetOf(first).sheet : SHEET_NAMES[sheet as string]
    // Pages are upright. Pages made before that lie across are turned upright by any size chosen, or by none, keeping
    // their size; a size of their own keeps it too.
    const size = named ? sheetSize(named, 'upright') : { w: Math.min(first.w, first.h), h: Math.max(first.w, first.h) }
    const ops = resizeOps(doc, size)
    if (ops.length > 0) note.store.apply(ops, { origin: 'toolbar' })
    return `pages ${named ?? 'of their own size'}, upright`
  })
}
