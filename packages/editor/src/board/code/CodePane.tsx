// The code of a board's flowchart: a plain text box over its coloured words, with line numbers, no wider than its
// half and never wrapped. Every key goes to the text box, so writing, choosing, copying and other languages' keys are
// the browser's own; what is drawn behind it is only for the eye. Only the lines in view are drawn.
import { lexFlowchart, lexOwn, type CodeLanguage, type Problem, type Token } from '@shellnote/core'
import { Check, Copy } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import type { EditorStore } from '../../store.js'
import { commands } from '../../commands/index.js'
import { codeOf, sameSpot } from './hold.js'
import { codeLanguage } from './view.js'

/** A line's height in pixels, the box's and the drawing's (theme.css says the same). */
const LINE = 21
/** Lines drawn past the view, above and below. */
const SPARE = 20
const INDENT = '  '
const LANGUAGES: readonly (readonly [CodeLanguage, string, string])[] = [
  ['mermaid', 'Mermaid', 'The flowchart in Mermaid, as other programs read it'],
  ['own', 'ShellNote', "The flowchart in ShellNote's own code: places, sizes, colours and areas too"],
]

const linesOf = (text: string): string[] => text.split(/\r\n?|\n/u)

/** The tokens of each line of a code. */
function tokensByLine(text: string, language: CodeLanguage): Token[][] {
  const lines: Token[][] = []
  for (const token of language === 'own' ? lexOwn(text) : lexFlowchart(text)) if (token.kind !== 'newline') (lines[token.line - 1] ??= []).push(token)
  return lines
}

/** A problem in a few words for the line under the code. */
const said = (problem: Problem): string => (problem.whole && problem.line === 0 ? problem.why : `Line ${problem.line}: ${problem.why}`)

export function CodePane({ store }: { store: EditorStore }) {
  const hold = codeOf(store, codeLanguage.value)
  const shown = useSyncExternalStore(hold.subscribe, hold.snapshot)
  const language = useSyncExternalStore(codeLanguage.subscribe, codeLanguage.snapshot)
  useEffect(() => hold.connect(), [hold])
  useEffect(() => hold.setLanguage(language), [hold, language])

  const { text, problems } = shown
  const box = useRef<HTMLTextAreaElement>(null)
  const drawn = useRef<HTMLPreElement>(null)
  const numbers = useRef<HTMLDivElement>(null)

  // Text put there by anything but typing: the caret stays at the words it was at.
  useLayoutEffect(() => {
    const el = box.current!
    if (el.value === text) return
    const [was, start, end] = [el.value, el.selectionStart, el.selectionEnd]
    el.value = text
    if (document.activeElement === el) el.setSelectionRange(sameSpot(was, text, start), sameSpot(was, text, end))
  }, [text])

  // ----- the lines in view ---------------------------------------------------------
  const [view, setView] = useState({ first: 0, last: 80 })
  const [caretLine, setCaretLine] = useState<number>()
  const slide = (): void => {
    const el = box.current!
    drawn.current!.style.transform = `translate(${-el.scrollLeft}px, ${-el.scrollTop}px)`
    numbers.current!.style.transform = `translateY(${-el.scrollTop}px)`
    const first = Math.floor(el.scrollTop / LINE)
    const last = Math.ceil((el.scrollTop + el.clientHeight) / LINE)
    setView((now) => (first >= now.first && last <= now.last ? now : { first: Math.max(0, first - SPARE), last: last + SPARE }))
  }
  useLayoutEffect(() => {
    const el = box.current!
    slide()
    const observer = new ResizeObserver(slide)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const caret = (): void => {
    const el = box.current!
    setCaretLine(document.activeElement === el && el.selectionStart === el.selectionEnd ? linesOf(el.value.slice(0, el.selectionStart)).length - 1 : undefined)
  }

  const tokens = useMemo(() => tokensByLine(text, language), [text, language])
  const count = useMemo(() => linesOf(text).length, [text])
  const marks = shown.current ? problems : []
  const wrong = new Set(marks.map((problem) => problem.line - 1))
  const rows: ReactNode[] = []
  const numbered: ReactNode[] = []
  for (let i = Math.min(view.first, count - 1); i < Math.min(view.last, count); i++) {
    const top = { top: i * LINE }
    rows.push(
      <div key={i} className="nw-code-line" data-caret={caretLine === i ? '' : undefined} style={top}>
        {(tokens[i] ?? []).map((token) => (
          <Fragments key={token.col} token={token} marks={wrong.has(i) ? marks : []} />
        ))}
      </div>,
    )
    numbered.push(
      <div key={i} data-wrong={wrong.has(i) ? '' : undefined} data-caret={caretLine === i ? '' : undefined} style={top}>
        {i + 1}
      </div>,
    )
  }

  // ----- keys ----------------------------------------------------------------------
  /** Words put at the caret, or for what is chosen, as typing does. */
  const put = (words: string, from: number, to: number, caretAt: number, until = caretAt): void => {
    const el = box.current!
    el.setRangeText(words, from, to, 'end')
    el.setSelectionRange(caretAt, until)
    hold.type(el.value)
    caret()
  }
  const onKey = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return
    const el = event.currentTarget
    const { value, selectionStart: from, selectionEnd: to } = el
    const key = event.key.toLowerCase()
    const command = event.ctrlKey || event.metaKey
    if (command && !event.altKey && (key === 'z' || key === 'y')) {
      event.preventDefault()
      if (key === 'y' || event.shiftKey) hold.redo()
      else hold.undo()
      return
    }
    if (event.key === 'Escape') {
      // Out of the code: the next Tab goes on to what comes after it, rather than into the code.
      event.preventDefault()
      box.current!.closest<HTMLElement>('.nw-code')?.focus()
      return
    }
    if (command || event.altKey) return
    if (event.key === 'Enter' && !event.shiftKey) {
      // The new line begins under the words of the one before it.
      const start = value.lastIndexOf('\n', from - 1) + 1
      const indent = /^[^\S\n]*/u.exec(value.slice(start, from))![0]
      if (indent === '') return
      event.preventDefault()
      put(`\n${indent}`, from, to, from + 1 + indent.length)
    } else if (event.key === 'Tab') {
      event.preventDefault()
      const start = value.lastIndexOf('\n', from - 1) + 1
      if (from === to && !event.shiftKey) return put(INDENT, from, to, from + INDENT.length)
      // The lines chosen, all along or back by two spaces.
      const end = value.indexOf('\n', Math.max(from, to - 1))
      const old = value.slice(start, end < 0 ? value.length : end)
      const next = old.split('\n').map((line) => (event.shiftKey ? line.replace(/^(?: {1,2}|\t)/u, '') : line === '' ? line : INDENT + line)).join('\n')
      if (next === old) return
      const moved = (event.shiftKey ? /^(?: {1,2}|\t)?/u.exec(old)![0].length * -1 : INDENT.length)
      put(next, start, start + old.length, from === to ? Math.max(start, from + moved) : start, from === to ? undefined : start + next.length)
    }
  }
  // The browser's own undo (its menu, a phone's gesture) is the code's too.
  useEffect(() => {
    const el = box.current!
    const onInput = (event: InputEvent): void => {
      if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return
      event.preventDefault()
      if (event.inputType === 'historyUndo') hold.undo()
      else hold.redo()
    }
    el.addEventListener('beforeinput', onInput)
    return () => el.removeEventListener('beforeinput', onInput)
  }, [hold])

  // ----- under the code --------------------------------------------------------------
  const [first] = problems
  const goTo = (problem: Problem): void => {
    const el = box.current!
    el.focus()
    el.setSelectionRange(problem.from, problem.to)
    el.scrollTop = Math.max(0, (problem.line - 1) * LINE - el.clientHeight / 2)
    slide()
    caret()
  }
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  const name = language === 'own' ? 'ShellNote code' : 'Mermaid code'
  return (
    <section className="nw-code" aria-label="The flowchart's code" tabIndex={-1}>
      <header className="nw-code-head">
        <div className="sh-seg" role="radiogroup" aria-label="The code's language">
          {LANGUAGES.map(([value, label, title]) => (
            <button key={value} type="button" role="radio" aria-checked={language === value} title={title} data-command="screen.chart" onClick={() => commands.press('screen.chart', { language: value === 'own' ? 'shellnote' : value })}>
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="sh-b"
          aria-label="Copy the code"
          title={copied ? 'Copied' : 'Copy the code'}
          onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => box.current?.select())}
        >
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        </button>
      </header>
      <div className="nw-code-body">
        <div className="nw-code-numbers" aria-hidden style={{ '--digits': String(count).length } as React.CSSProperties}>
          <div ref={numbers}>{numbered}</div>
        </div>
        <div className="nw-code-text">
          <pre ref={drawn} aria-hidden>
            {rows}
          </pre>
          <textarea
            ref={box}
            defaultValue={text}
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            aria-label={name}
            aria-invalid={first !== undefined}
            aria-describedby="nw-code-foot"
            title="Tab indents; Escape, then Tab, leaves the code"
            onChange={(event) => {
              hold.type(event.currentTarget.value)
              caret()
            }}
            onKeyDown={onKey}
            onSelect={caret}
            onBlur={() => {
              setCaretLine(undefined)
              hold.read()
            }}
            onScroll={slide}
          />
        </div>
      </div>
      <footer className="nw-code-foot" id="nw-code-foot" role="status" data-wrong={first ? '' : undefined}>
        {first ? (
          <button type="button" title="Go to it in the code" onClick={() => goTo(first)}>
            {said(first)}
            {problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}
          </button>
        ) : shown.left.length > 0 ? (
          <span>Not kept on the board: {shown.left.join('; ')}.</span>
        ) : (
          <span>
            {shown.steps} {shown.steps === 1 ? 'step' : 'steps'}, {shown.links} {shown.links === 1 ? 'link' : 'links'}
          </span>
        )}
      </footer>
    </section>
  )
}

/** A token drawn, the parts of it a mistake covers marked. */
function Fragments({ token, marks }: { token: Token; marks: readonly Problem[] }) {
  if (token.kind === 'space') return <>{token.text}</>
  const end = token.at + token.text.length
  const wrong = marks.some((problem) => problem.from < end && problem.to > token.at)
  return (
    <span data-kind={token.kind} data-wrong={wrong ? '' : undefined}>
      {token.text}
    </span>
  )
}
