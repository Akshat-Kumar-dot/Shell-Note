// What typing does by itself, as in Word and the Markdown editors: `**bold**` becomes bold as its last sign is typed,
// straight quotes, double hyphens and three dots become the printed signs, and a line break in dictated words begins a
// line. What was typed is kept first, just as typed, and changed in a step of its own: Backspace at once gives it back,
// and so does Undo.
import { Extension, type AnyExtension, type Editor } from '@tiptap/core'
import type { Mark, Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type Command, type EditorState, type Transaction } from '@tiptap/pm/state'
import { canSplit, type Transform } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { smartPunctuation } from './punctuation.js'
import { quotesFor, typedChange, type TypedChange } from './typed.js'

/** What the last letter typed was made into, while Backspace can still give back the letters themselves. */
const MADE = new PluginKey<Transform | null>('shellnoteMade')

const MADE_OF_TYPED = 'shellnoteMadeOfTyped'

/** Whether a change was made of what was typed, or gave it back: a step of its own in the history. */
export const isMadeOfTyped = (tr: Transaction): boolean => tr.getMeta(MADE_OF_TYPED) === true

/** A formula stands as one sign in the text before the caret, as it is one place in the editor. */
const UNIT = '\ufffc'
/** How far back a sign is looked for. */
const BACK = 600

/**
 * Take in where the browser has the caret before a key acts. The browser says so only a moment after the click or the
 * key that moved it, and on a page busy just then the next key comes first: Home and Enter would part the line at the
 * old place. While a word is being composed, the caret is the keyboard's own.
 */
function readCaret(view: EditorView, event: KeyboardEvent): void {
  if (view.composing || event.isComposing || event.keyCode === 229) return
  hearCaret(view)
  movedByHand(view)
}

/** What the view keeps of the focus and the caret, which has no public name. */
interface Inner {
  focused: boolean
  input: { lastFocus: number }
  domObserver: { start(): void; stop(): void; onSelectionChange(): void; currentSelection: { eq(range: unknown): boolean } }
  domSelectionRange(): unknown
}
const inner = (view: EditorView): Inner => view as unknown as Inner

/** The view's own hearing of a moved caret. */
const hearCaret = (view: EditorView): void => inner(view).domObserver.onSelectionChange()

/**
 * A browser may put the caret at the start of a text as it takes the focus, so for a moment the view takes a caret come
 * there for that, and puts it back. From a key or a press on, it is the person who puts it there: Home on the first
 * line, or a click at its start.
 */
const movedByHand = (view: EditorView): void => void (inner(view).input.lastFocus = 0)

/** The editors pressed just now that had no focus: the press gives it to them. */
const pressed = new WeakSet<EditorView>()

function pressedIn(view: EditorView): void {
  actedOn(view)
  if (view.hasFocus()) return
  pressed.add(view)
  setTimeout(() => pressed.delete(view))
}

/** The editors given the focus a moment ago, and whether a key or a press has come since. */
const focused = new WeakMap<EditorView, boolean>()
const actedOn = (view: EditorView): void => void (focused.has(view) && focused.set(view, true))

/**
 * A moment after it is given the focus, the view puts the caret where it last knew it to be. On a page busy just then a
 * key has moved it in the meantime, and would be undone: a click, Home and a letter would put the letter where the click
 * was. So the view's own part is done here, and what a key or a press did since is taken in instead. Both in one turn: a
 * key can come between any two.
 */
function takeFocus(view: EditorView): void {
  const own = inner(view)
  // Once the view has noted the time of the focus itself.
  if (pressed.has(view)) queueMicrotask(() => movedByHand(view))
  if (own.focused) return
  own.domObserver.stop()
  view.dom.classList.add('ProseMirror-focused')
  own.domObserver.start()
  own.focused = true
  focused.set(view, false)
  setTimeout(() => {
    const acted = focused.get(view)
    focused.delete(view)
    if (view.isDestroyed || !view.hasFocus()) return
    if (acted && !view.composing) hearCaret(view)
    else if (!own.domObserver.currentSelection.eq(own.domSelectionRange())) view.focus()
  }, FOCUS_WAIT)
}
/** How long the view waits before it puts the caret back, in milliseconds (prosemirror-view's). */
const FOCUS_WAIT = 20

/** The text before a place in a line, as the signs are looked for in it, and where it begins in the line. */
function textBefore($at: ResolvedPos): { text: string; cut: number } {
  const cut = Math.max(0, $at.parentOffset - BACK)
  return { text: $at.parent.textBetween(cut, $at.parentOffset, undefined, UNIT), cut }
}

const changeIn = (text: string): TypedChange | undefined => typedChange(text, { smart: smartPunctuation.value, quotes: quotesFor(typeof navigator === 'undefined' ? 'en' : navigator.language) })

/** The change that what stands before the caret asks for, or none. */
function madeOf(state: EditorState): Transaction | undefined {
  const { $from, empty } = state.selection
  if (!empty || !$from.parent.inlineContent || !(state.selection instanceof TextSelection)) return undefined
  const code = state.schema.marks.code
  const tr = state.tr
  // One change can make another: a quote after two hyphens becomes a curly one, and the hyphens a dash.
  for (let turn = 0; turn < 3; turn++) {
    const $at = tr.doc.resolve(tr.mapping.map($from.pos))
    const { text, cut } = textBefore($at)
    const change = changeIn(text)
    if (!change) break
    const place = (offset: number): number => $at.start() + cut + offset
    const [from, to] = [place(change.from), place(change.to)]
    const inCode = (start: number, end: number): boolean => code !== undefined && tr.doc.rangeHasMark(start, end, code)
    if ('marks' in change) {
      const signs = change.sign
      if (inCode(from, from + signs) || inCode(to - signs, to)) break
      const marks = change.marks.flatMap((name) => state.schema.marks[name] ?? [])
      if (marks.length !== change.marks.length) break
      tr.delete(to - signs, to).delete(from, from + signs)
      for (const mark of marks) tr.addMark(from, to - 2 * signs, mark.create())
      // The words typed next are plain again.
      for (const mark of marks) tr.removeStoredMark(mark)
      break
    }
    if (inCode(from, to)) break
    tr.replaceWith(from, to, state.schema.text(change.text, tr.doc.resolve(to).marks()))
  }
  return tr.docChanged ? tr.setMeta(MADE, tr).setMeta(MADE_OF_TYPED, true).scrollIntoView() : undefined
}

/** What was typed last, given back as it was typed, right after it was made into something. */
const giveBack: Command = (state, dispatch) => {
  const made = MADE.getState(state)
  if (!made) return false
  if (dispatch) {
    const tr = state.tr
    for (let i = made.steps.length - 1; i >= 0; i--) tr.step(made.steps[i]!.invert(made.docs[i]!))
    dispatch(tr.setMeta(MADE_OF_TYPED, true))
  }
  return true
}

/** What the line begun by Enter in this one is: after a heading or a quote a paragraph, else the same, as a list carries on. */
export const nextRole = (role: string, atEnd: boolean): string => (atEnd && (/^h[1-6]$/u.test(role) || role === 'quote') ? 'p' : role)

const nextLine = (node: PMNode, atEnd: boolean): Record<string, unknown> => ({ ...node.attrs, id: null, role: nextRole(node.attrs.role as string, atEnd), done: false, above: null })

/**
 * Words with line breaks put where the caret is, in one step: each line a paragraph of its own, as if Enter had been
 * pressed between them, or on one line where there is room for one only (a caption, a table's cell).
 */
export function typeLines(state: EditorState, lines: readonly string[]): Transaction {
  const tr = state.tr
  // The marks of the words around, or those switched on for the next words.
  const marks: readonly Mark[] = state.storedMarks ?? (state.selection.empty ? state.selection.$from.marks() : (state.selection.$from.marksAcross(state.selection.$to) ?? []))
  if (!state.selection.empty) tr.deleteSelection()
  lines.forEach((line, i) => {
    const $at = tr.selection.$from
    let words = line
    if (i > 0) {
      const after = $at.parent.type.name === 'textBlock' ? [{ type: $at.parent.type, attrs: nextLine($at.parent, $at.parentOffset === $at.parent.content.size) }] : undefined
      if (after && canSplit(tr.doc, $at.pos, 1, after)) tr.split($at.pos, 1, after)
      else if (line !== '') words = ` ${line}`
    }
    if (words !== '') tr.insert(tr.selection.from, state.schema.text(words, marks))
  })
  return tr.scrollIntoView()
}

const linesOf = (text: string): string[] => text.split(/\r\n?|\n/u)

/** The editor whose last key was Ctrl+Shift+V: what it is given next is pasted as words alone. */
let plain: EditorView | undefined

/** Whether a paste being made was asked for as words alone, by Ctrl+Shift+V. */
export const pastesPlain = (view: EditorView): boolean => plain === view

/** The paragraph with the caret, or every one the selection touches, moved past the one above or below it. */
export function moveParagraphs(by: -1 | 1): Command {
  return (state, dispatch) => {
    const { $from, $to } = state.selection
    // A caption or a step's words are one line.
    if (state.doc.inlineContent) return false
    const first = $from.index(0)
    // A picture chosen ends between the blocks.
    const last = $to.depth === 0 ? Math.max(first, $to.index(0) - 1) : $to.index(0)
    const beside = by < 0 ? first - 1 : last + 1
    // At the text's first or last paragraph there is nowhere to go; the key is taken all the same.
    if (beside < 0 || beside >= state.doc.childCount || !dispatch) return true
    let at = 0
    for (let i = 0; i < beside; i++) at += state.doc.child(i).nodeSize
    const other = state.doc.child(beside)
    let to = 0
    for (let i = 0; i < (by < 0 ? last + 1 : first); i++) to += state.doc.child(i).nodeSize
    // The one beside goes past them, so that they, the caret and the selection stay as they are.
    const tr = state.tr.delete(at, at + other.nodeSize)
    dispatch(tr.insert(tr.mapping.map(to), other).scrollIntoView())
    return true
  }
}

const Typed = Extension.create({
  name: 'shellnoteTyped',
  // Before the editor's own Backspace.
  priority: 110,

  addKeyboardShortcuts() {
    const run = (command: Command) => (): boolean => command(this.editor.state, this.editor.view.dispatch)
    return { Backspace: run(giveBack), 'Alt-Shift-ArrowUp': run(moveParagraphs(-1)), 'Alt-Shift-ArrowDown': run(moveParagraphs(1)) }
  },

  addProseMirrorPlugins() {
    const { editor } = this
    return [typedPlugin(editor)]
  },
})

function typedPlugin(editor: Editor): Plugin {
  const make = (): void => {
    if (editor.isDestroyed || editor.view.composing) return
    const made = madeOf(editor.state)
    if (made) editor.view.dispatch(made)
  }
  return new Plugin<Transform | null>({
    key: MADE,
    state: {
      init: () => null,
      apply: (tr, now) => (tr.getMeta(MADE) as Transform | undefined) ?? (tr.docChanged || tr.selectionSet ? null : now),
    },
    props: {
      handleTextInput(view, from, to, text, insert) {
        if (/[\r\n]/u.test(text)) {
          if (from !== view.state.selection.from || to !== view.state.selection.to) return false
          view.dispatch(typeLines(view.state, linesOf(text)))
          return true
        }
        if (from !== to || view.composing || !changeIn(textBefore(view.state.doc.resolve(from)).text + text)) return false
        // As typed first, so that Undo and Backspace give back exactly that.
        view.dispatch(insert().scrollIntoView())
        make()
        return true
      },
      // Words alone take the look of the words around them; blank lines go, as in any other paste here.
      handlePaste(view, event) {
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (!pastesPlain(view) || text === '') return false
        view.dispatch(typeLines(view.state, text.split(/(?:\r\n?|\n)+/u)).setMeta('paste', true))
        return true
      },
      handleDOMEvents: {
        focus(view) {
          takeFocus(view)
          return false
        },
        mousedown(view) {
          pressedIn(view)
          return false
        },
        keydown(view, event) {
          actedOn(view)
          readCaret(view, event)
          plain = (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v' ? view : undefined
          return false
        },
        // Voice typing and some keyboards send words with a line break in them as one piece of typed text, which the
        // browser would put in as it is, the caret left on the line before.
        beforeinput(view, event) {
          if (event.isComposing || !/^insert(?:Text|FromDictation|ReplacementText)$/u.test(event.inputType)) return false
          const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? ''
          if (!/[\r\n]/u.test(text)) return false
          event.preventDefault()
          view.dispatch(typeLines(view.state, linesOf(text)))
          return true
        },
        // Words that come composed (a phone's keyboard) are looked at when they are done.
        compositionend() {
          setTimeout(make)
          return false
        },
      },
    },
  })
}

/** What typing does by itself, for every editor of a note's words. */
export const typingExtensions = (): AnyExtension[] => [Typed]
