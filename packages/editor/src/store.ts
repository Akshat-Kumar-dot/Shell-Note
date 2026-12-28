// The open document, its pictures' bytes, its undo history, and who is
// listening. Every change goes through core's apply, whether
// it comes from typing, the toolbar, undo, or later an AI edit, and each
// listener hears which blocks changed and who made the change, so the frame
// being typed in does not redraw what it already shows.
import { apply, become, emptyHistory, endRun, merge, rebase, record, redo, settle, settleMerged, undo, withPlaces, withTies, type Applied, type Doc, type History, type Id, type NodeShape, type Op, type PlacedSpot, type Selection } from '@shellnote/core'
import { AssetStore } from './assets.js'

export interface Change {
  doc: Doc
  /** Blocks, pages and the document id that changed. */
  changed: ReadonlySet<Id>
  /** Who made the change, such as the frame typed in; undefined for undo, redo and outside edits. */
  origin: string | undefined
  /** True for a new change, recorded in the history; false for undo and redo. */
  recorded: boolean
  /** Only where things fastened to words are drawn changed, as their words moved: the note is the same (place). */
  placed?: boolean
}

export interface StoreApplyOptions {
  origin?: string
  /** Changes with the same key in quick succession form one undo step, such as typing in one block. */
  key?: string
  /** Join the previous undo step: for a change that follows from it, such as text pushed onto the next page. */
  join?: boolean
  /**
   * For an AI edit: the rev of the note it was prepared from. When a block it
   * touches has changed since, as by typing while the model worked, it is
   * refused as `stale` and nothing changes.
   */
  baseRev?: number
}

/** Where a frame's editor puts the caret when it next takes the focus: in a block at an offset, or else at the end. */
export interface FocusRequest {
  frame: Id
  block?: Id
  offset?: number
}

const NOTHING: Selection = { blocks: [] }

/** The moves that settle what a change touched; none, with a warning, should settling ever fail, so the change still stands. */
function settledOps(applied: Applied): Op[] {
  try {
    return settle(applied.doc, applied.changed)
  } catch (error) {
    console.warn('shellnote: the pages could not be settled', error)
    return []
  }
}

/**
 * How a selection was made: by typing and moving the caret in text, or by
 * choosing blocks as objects (a click on a block on the page, Shift+click, the
 * Select tool's box). Delete removes blocks only when they were chosen as objects.
 */
export type SelectionKind = 'text' | 'objects'

/**
 * The tool in use, chosen in the bar: Type, the usual one; Select, a box that
 * takes only what is inside it; Free cursor, a click on
 * empty paper to start typing there; the ink tools (phase 3): Pen,
 * Highlighter and Eraser (ink/PenLayer.tsx); the Hand, in the pen's row, a
 * drag of which moves the sheet and writes nothing; and on a board the Step
 * tool, a drag of which draws a step, or from a step a link, and the Area tool, a drag of which draws an area that
 * prints as one page (board/BoardView.tsx).
 */
export type Tool = 'type' | 'select' | 'free' | 'pen' | 'highlighter' | 'eraser' | 'hand' | 'step' | 'area'

/** The tools that put ink on the page or take it off. */
export const INK_TOOLS: readonly Tool[] = ['pen', 'highlighter', 'eraser']
export const isInkTool = (tool: Tool): boolean => INK_TOOLS.includes(tool)

export class EditorStore {
  #doc: Doc
  #history: History = emptyHistory()
  #selection: Selection = NOTHING
  #kind: SelectionKind = 'text'
  #tool: Tool = 'type'
  #stepShape: NodeShape = 'box'
  readonly #listeners = new Set<(change: Change) => void>()
  readonly #selectionListeners = new Set<() => void>()
  readonly #toolListeners = new Set<() => void>()
  /** The bytes of the note's pictures. */
  readonly assets: AssetStore
  /** The page most on screen, kept up to date by the page view: where a picture goes when nothing is selected. */
  pageInView: Id | undefined
  /**
   * A frame whose editor takes the focus as soon as it is drawn: one just
   * made by typing on bare paper, or one that text with the caret in it was
   * pushed into.
   */
  focusRequest: FocusRequest | undefined
  /**
   * What a change does besides to things fastened to words on a note's long page: set by the view that draws the words, as
   * only it knows where they lie (fastened.ts). `before` is the note the change was made to, `origin` who made it.
   */
  fasten: ((before: Doc, after: Doc, changed: readonly Id[], origin: string | undefined) => Op[]) | undefined

  constructor(doc: Doc, assets: AssetStore = new AssetStore()) {
    this.#doc = doc
    this.assets = assets
  }

  get doc(): Doc {
    return this.#doc
  }

  get history(): History {
    return this.#history
  }

  get canUndo(): boolean {
    return this.#history.done.length > 0
  }

  get canRedo(): boolean {
    return this.#history.undone.length > 0
  }

  /** What the person has selected, in core's terms: blocks, and words inside one block. */
  get selection(): Selection {
    return this.#selection
  }

  /** The tool in use. */
  get tool(): Tool {
    return this.#tool
  }

  setTool(tool: Tool): void {
    if (tool === this.#tool) return
    this.#tool = tool
    for (const listener of [...this.#toolListeners]) listener()
  }

  /** The shape the Step tool draws its steps in: a box until another is chosen. Its listeners are the tool's. */
  get stepShape(): NodeShape {
    return this.#stepShape
  }

  setStepShape(shape: NodeShape): void {
    if (shape === this.#stepShape) return
    this.#stepShape = shape
    for (const listener of [...this.#toolListeners]) listener()
  }

  /** The Step tool's shape now, for React's useSyncExternalStore. */
  stepShapeSnapshot = (): NodeShape => this.#stepShape

  /** Listen for the tool changing. Returns the function that stops listening. */
  subscribeTool = (listener: () => void): (() => void) => {
    this.#toolListeners.add(listener)
    return () => this.#toolListeners.delete(listener)
  }

  /** The tool now, for React's useSyncExternalStore. */
  toolSnapshot = (): Tool => this.#tool

  /** How the selection was made. */
  get selectionKind(): SelectionKind {
    return this.#kind
  }

  /** Set by the frame being typed in whenever its selection moves, or with kind 'objects' when blocks are chosen as objects. */
  select(selection: Selection, kind: SelectionKind = 'text'): void {
    if (kind === this.#kind && JSON.stringify(selection) === JSON.stringify(this.#selection)) return
    this.#selection = selection
    this.#kind = kind
    for (const listener of [...this.#selectionListeners]) listener()
  }

  /** Listen for selection changes. Returns the function that stops listening. */
  subscribeSelection = (listener: () => void): (() => void) => {
    this.#selectionListeners.add(listener)
    return () => this.#selectionListeners.delete(listener)
  }

  /** The selection now, for React's useSyncExternalStore. */
  selectionSnapshot = (): Selection => this.#selection

  /**
   * Apply one transaction as one undoable step, and return what it did, with
   * the operations that undo it. Throws a ValidationError and changes nothing
   * when it is invalid.
   */
  apply(ops: Op[], options: StoreApplyOptions = {}): Applied {
    if (ops.length === 0) return { doc: this.#doc, inverse: [], changed: [] }
    let result = apply(this.#doc, ops, options.baseRev === undefined ? {} : { baseRev: options.baseRev })
    let done = ops
    const follow = (more: Op[]): void => {
      if (more.length === 0) return
      const next = apply(result.doc, more)
      result = { doc: next.doc, inverse: [...next.inverse, ...result.inverse], changed: [...new Set([...result.changed, ...next.changed])] }
      done = [...done, ...more]
    }
    const fasten = (origin: string | undefined): void => {
      if (options.origin === 'layout' || !this.fasten) return
      try {
        follow(this.fasten(this.#doc, result.doc, result.changed, origin))
      } catch (error) {
        // The change itself stands, whatever becomes of what it would do besides.
        console.warn('shellnote: what is fastened to words could not follow a change', error)
      }
    }
    // What the change put by words is fastened to them, and what else it put across a page's line goes to its place
    // (core's settle), where it may lie by other words: all in the same undo step.
    fasten(options.origin)
    const settled = settledOps(result)
    follow(settled)
    if (settled.length > 0) fasten('layout')
    this.#doc = result.doc
    this.#history = record(this.#history, done, result.inverse, {
      ...(options.key === undefined ? {} : { key: options.key }),
      ...(options.join ? { join: true } : {}),
    })
    this.#emit(result.changed, options.origin, true)
    return result
  }

  /** What is typed next is an undo step of its own, however soon it comes. A colour or a move being tried stays one step. */
  endTyping(): void {
    if (/^(?:type|title):/u.test(this.#history.done.at(-1)?.key ?? '')) this.#history = endRun(this.#history)
  }

  undo(): boolean {
    const moved = undo(this.#history, this.#doc)
    if (!moved) return false
    this.#doc = moved.doc
    this.#history = moved.history
    this.#emit(moved.changed, undefined, false)
    return true
  }

  redo(): boolean {
    const moved = redo(this.#history, this.#doc)
    if (!moved) return false
    this.#doc = moved.doc
    this.#history = moved.history
    this.#emit(moved.changed, undefined, false)
    return true
  }

  /**
   * Take in a version of the note that came from elsewhere, such as another
   * device: `since` is the note as this store and the library last agreed on
   * it, `theirs` the note the library holds now. What was typed here since
   * stays, merged with what came in (core's merge). It goes in through apply,
   * as one change that is no undo step; the steps there are fitted to the
   * note as it now is, so Undo still takes back what the person did and
   * leaves what came in. Returns whether the note changed. Throws, changing
   * nothing, when the two cannot be brought together.
   */
  absorb(since: Doc, theirs: Doc): boolean {
    const before = this.#doc
    // What the person just did here stands over the same small thing changed elsewhere.
    const result = become(before, settleMerged(before, merge(before, theirs, { base: since, first: 'mine' }).doc))
    if (result.changed.length === 0) return false
    this.#doc = result.doc
    this.#history = rebase(this.#history, before, result.doc)
    // What is selected may be gone now.
    const there = (id: Id): boolean => result.doc.block.has(id)
    const { blocks, range, words, here } = this.#selection
    const hereStays = here === undefined || ('parent' in here ? there(here.parent) : Object.hasOwn(result.doc.page, here.page))
    if (blocks.some((id) => !there(id)) || (range && !there(range.block)) || words?.some((word) => !there(word.block)) || !hereStays) {
      const kept = words?.filter((word) => there(word.block))
      this.select({ blocks: blocks.filter(there), ...(range && there(range.block) ? { range } : {}), ...(kept && kept.length > 0 ? { words: kept } : {}), ...(here && hereStays ? { here } : {}) }, this.#kind)
    }
    this.#emit(result.changed, undefined, false)
    return true
  }

  /**
   * Things fastened to words drawn where their words are now. The note is the same: no undo step, nothing to save, and
   * nothing another device hears of (core's withPlaces).
   */
  place(places: ReadonlyMap<Id, PlacedSpot>): void {
    if (places.size === 0) return
    this.#doc = withPlaces(this.#doc, places)
    this.#emit([...places.keys()], undefined, false, true)
  }

  /**
   * Things of a note as it was opened fastened to the words they lie at (`ops`, core's fastenOps), as an older app left
   * them fastened to nothing. Opening a note changes nothing in it: this is kept with the next change made.
   */
  hold(ops: readonly Op[]): void {
    if (ops.length === 0) return
    this.#doc = withTies(this.#doc, ops)
    this.#emit(ops.flatMap((op) => (op.op === 'update' ? [op.id] : [])), undefined, false, true)
  }

  /**
   * The note's text boxes and pages as its texts are drawn, where nobody has changed anything: the boxes of a text made
   * before joined into one, a height that was behind, the pages a text needs. As a note opened changes nothing in
   * itself, this is no undo step and nothing to save: it is kept with the next change made.
   */
  arrange(ops: Op[]): void {
    if (ops.length === 0) return
    const before = this.#doc
    const result = apply(before, ops)
    this.#doc = result.doc
    this.#history = rebase(this.#history, before, result.doc)
    this.#emit(result.changed, undefined, false, true)
  }

  /** Listen for changes. Returns the function that stops listening. */
  subscribe = (listener: (change: Change) => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** The document now, for React's useSyncExternalStore. */
  snapshot = (): Doc => this.#doc

  #emit(changed: readonly Id[], origin: string | undefined, recorded: boolean, placed = false): void {
    const change: Change = { doc: this.#doc, changed: new Set(changed), origin, recorded, ...(placed ? { placed } : {}) }
    for (const listener of [...this.#listeners]) listener(change)
  }
}
