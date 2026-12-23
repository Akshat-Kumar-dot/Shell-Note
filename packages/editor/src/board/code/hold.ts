// The code of a board's flowchart while it is shown beside the chart, one for each open note: what stands in the box,
// what it last meant, and the two kept in step (core's board/code/session.ts). What is typed is read a moment after the
// last key, and makes one undo step; what the board does otherwise (a drag, an undo, another person's change) goes
// into the code. Undo takes back what was typed whether the chart changed by it or not. Comments last while the note
// is open. No part of React, so it is tested without a screen.
import { followBoard, idTaken, mendTyped, newId, openCode, typeCode, type CodeLanguage, type CodeState, type Id, type Op, type Problem, type Step } from '@shellnote/core'
import type { EditorStore } from '../../store.js'
import { boardScreen } from '../active.js'

/** How long after the last key the code is read. */
export const PAUSE = 300
/** The board may change many times a second, a letter typed in a step each: the code follows a moment after. */
const FOLLOW = 60

/** What the pane shows. */
export interface CodeShown {
  language: CodeLanguage
  /** What stands in the box, read or not yet. */
  text: string
  /** What the code last read as: with `current`, it is the text there now. */
  problems: readonly Problem[]
  left: readonly string[]
  current: boolean
  steps: number
  links: number
}

/** One of the note's undo steps, known again after it is undone and done; the code's own, with how it stood round it. */
interface Mark {
  before?: CodeState
  after?: CodeState
}

/** Typing that changed no chart (a comment, a space, a mistake): undone here, since the note never knew of it. */
interface Typed {
  before: string
  after: string
  /** The note's last undo step when it was typed. */
  at: Mark | undefined
}

export class CodeHold {
  readonly #store: EditorStore
  readonly #listeners = new Set<() => void>()
  readonly #states = new Map<CodeLanguage, CodeState>()
  #language: CodeLanguage
  #text = ''
  #shown: CodeShown | undefined
  #reading: ReturnType<typeof setTimeout> | undefined
  #following: ReturnType<typeof setTimeout> | undefined
  /** The board changed since the code last followed it. */
  #stale = true
  /** A change of the code's own is being made. */
  #own = false
  #done: Typed[] = []
  #undone: Typed[] = []
  /** The note's undo steps, by their operations: those that undo a step last while it is undone, the others while done. */
  readonly #marks = new WeakMap<readonly Op[], Mark>()
  /** How the code stood where an undo or a redo has just brought the note. */
  #back: CodeState | undefined
  /** How many undo steps the note had at its last change. */
  #depth: number

  constructor(store: EditorStore, language: CodeLanguage) {
    this.#store = store
    this.#language = language
    this.#depth = store.history.done.length
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  snapshot = (): CodeShown => {
    if (!this.#shown) {
      const state = this.#state()
      this.#shown = { language: this.#language, text: this.#text, problems: state.problems, left: state.left, current: state.text === this.#text, steps: state.chart.nodes.length, links: state.chart.links.length }
    }
    return this.#shown
  }

  /** Follow the board while the code is on the screen. Returns what stops it, with what was typed last read first. */
  connect = (): (() => void) => {
    this.follow()
    this.#depth = this.#store.history.done.length
    const stop = this.#store.subscribe((change) => {
      const depth = this.#depth
      this.#depth = this.#store.history.done.length
      if (this.#own) return
      if (change.recorded) this.#undone = []
      this.#back = change.recorded ? undefined : this.#wentTo(depth)
      this.#stale = true
      clearTimeout(this.#following)
      this.#following = setTimeout(this.follow, FOLLOW)
    })
    return () => {
      this.read()
      stop()
      clearTimeout(this.#following)
      // What the board does from here on is met when the code is shown again.
      this.#stale = true
    }
  }

  /** What stands in the box now. */
  type(text: string): void {
    if (text === this.#text) return
    this.#text = text
    this.#emit()
    clearTimeout(this.#reading)
    this.#reading = setTimeout(this.read, PAUSE)
  }

  /** Read what was typed, and make the board what it means. */
  read = (): void => {
    clearTimeout(this.#reading)
    this.#reading = undefined
    this.follow()
    const state = this.#state()
    if (state.text === this.#text) return
    const at = this.#last
    if (this.#mean(this.#text)) this.#done.push({ before: state.text, after: this.#text, at })
    this.#undone = []
  }

  /** The code made what the board is, when something else changed it. */
  follow = (): void => {
    clearTimeout(this.#following)
    if (!this.#stale) return
    this.#stale = false
    const was = this.#states.get(this.#language)
    if (!was) return void this.#state()
    const next = followBoard(was, this.#store.doc, this.#page, this.#back)
    this.#back = undefined
    this.#states.set(this.#language, next)
    // Typing not read yet is mended as well, and read at its own pause.
    this.#show(this.#text === was.text ? next.text : mendTyped(this.#text, was, next))
  }

  setLanguage(language: CodeLanguage): void {
    if (language === this.#language) return
    this.read()
    this.#language = language
    this.#done = []
    this.#undone = []
    const was = this.#states.get(language)
    if (was) this.#text = was.text
    this.#stale = true
    this.follow()
    this.#emit()
  }

  /** Undo, asked in the code: the typing the note never knew of first, then the note's own last step. */
  undo(): void {
    this.read()
    this.#take(this.#done, this.#undone, 'before', () => this.#store.undo())
  }

  redo(): void {
    this.read()
    this.#take(this.#undone, this.#done, 'after', () => this.#store.redo())
  }

  #take(from: Typed[], to: Typed[], back: 'before' | 'after', step: () => boolean): void {
    const now = this.#last
    const { done, undone } = this.#store.history
    /** The steps this goes over: typing beside one of them waits until it is reached. */
    const ahead = new Set<Mark | undefined>((back === 'before' ? done : undone).map((one) => this.#mark(one)))
    if (back === 'before') ahead.add(undefined)
    for (let last = from.at(-1); last; last = from.at(-1)) {
      const here = last.at === now
      if (!here && ahead.has(last.at)) break
      from.pop()
      if (!here || last[back === 'before' ? 'after' : 'before'] !== this.#text) continue
      to.push(last)
      this.#mean(last[back])
      this.#show(last[back])
      return
    }
    if (step()) this.follow()
  }

  /** How the code stood where an undo or a redo brought the note, when the step it went over was the code's own. */
  #wentTo(depth: number): CodeState | undefined {
    const { done, undone } = this.#store.history
    // An undone step keeps the operations that undo it, and one done again those that did it; the others are new.
    const step = done.length < depth ? undone.at(-1) : done.length > depth ? done.at(-1) : undefined
    return step && this.#mark(step)[done.length < depth ? 'before' : 'after']
  }

  #mark(step: Step): Mark {
    const mark = this.#marks.get(step.undo) ?? this.#marks.get(step.redo) ?? {}
    this.#marks.set(step.undo, mark)
    this.#marks.set(step.redo, mark)
    return mark
  }

  get #last(): Mark | undefined {
    const step = this.#store.history.done.at(-1)
    return step && this.#mark(step)
  }

  get #page(): Id {
    return this.#store.doc.pages[0]!
  }

  #state(): CodeState {
    let state = this.#states.get(this.#language)
    if (!state) {
      state = openCode(this.#store.doc, this.#page, this.#language)
      this.#states.set(this.#language, state)
      this.#text = state.text
      this.#stale = false
    }
    return state
  }

  /** The board made what a text means. True when it changed nothing there. */
  #mean(text: string): boolean {
    const made = new Set<Id>()
    const fresh = (): Id => {
      const id = newId((candidate) => made.has(candidate) || idTaken(this.#store.doc, candidate))
      made.add(id)
      return id
    }
    const screen = boardScreen()
    const before = this.#state()
    const { state, ops } = typeCode(before, this.#store.doc, this.#page, text, fresh, screen?.middle())
    if (ops.length === 0) {
      this.#states.set(this.#language, state)
      this.#emit()
      return true
    }
    const whole = screen?.whole() ?? false
    const refused = this.#apply(ops)
    this.#states.set(this.#language, refused === undefined ? state : { ...before, text, problems: [{ from: 0, to: 0, line: 0, why: refused, whole: true }] })
    if (refused === undefined) Object.assign(this.#last ?? {}, { before, after: state })
    this.#emit()
    // A chart that was all in view stays so as it grows.
    if (whole) screen?.keepWhole()
    return refused !== undefined
  }

  /** Make a change of the code's own; why not, when the note refuses it. */
  #apply(ops: Op[]): string | undefined {
    this.#own = true
    try {
      this.#store.apply(ops, { origin: 'code' })
      return undefined
    } catch (error) {
      console.warn('shellnote: the code could not change the board', error)
      return error instanceof Error ? error.message : 'The board could not be changed.'
    } finally {
      this.#own = false
    }
  }

  #show(text: string): void {
    this.#text = text
    this.#emit()
  }

  #emit(): void {
    this.#shown = undefined
    for (const listener of [...this.#listeners]) listener()
  }
}

const holds = new WeakMap<EditorStore, CodeHold>()

/** The code of an open note's board: kept while the note is open, shown or not. */
export function codeOf(store: EditorStore, language: CodeLanguage): CodeHold {
  let hold = holds.get(store)
  if (!hold) {
    hold = new CodeHold(store, language)
    holds.set(store, hold)
  }
  return hold
}

/** Where a place in one text is in another: the same place counted from the start before what changed, from the end after it. */
export function sameSpot(was: string, now: string, at: number): number {
  let from = 0
  while (from < was.length && from < now.length && was[from] === now[from]) from++
  if (at <= from) return at
  let end = 0
  while (end < was.length - from && end < now.length - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++
  return at >= was.length - end ? now.length - (was.length - at) : Math.min(at, now.length - end)
}
