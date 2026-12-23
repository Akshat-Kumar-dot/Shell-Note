// The question a new note starts with, when a person makes one (note.new): how its paper is laid out. A4 pages one
// below another, one endless sheet as wide as A4 that grows down, or one that grows every way, left, right and down.
// The way its kind starts is marked and has the focus, so Enter makes the note as it usually starts; a click on any
// makes it that way. Escape, the ✕ or a press outside makes no note. A board has the one way, and is asked which board it
// is: a flowchart, or a canvas.
import { layoutOf, LAYOUTS, type Layout, type StartKind } from '@shellnote/core'
import type { Start } from '@shellnote/editor'
import { useEffect, useRef, type ReactNode } from 'react'
import { Dialog } from '../library/Dialog.js'

const NAMES: Readonly<Record<Layout, string>> = { pages: 'A4 pages', 'endless down': 'A4, endless down', 'endless every way': 'Endless every way' }

const WORDS: Readonly<Record<Layout, string>> = {
  pages: 'As they print',
  'endless down': 'Grows down as you write',
  'endless every way': 'Grows left, right and down',
}

const TITLES: Readonly<Record<string, string>> = { text: 'A new text note', sketch: 'A new sketch', mixed: 'A new mixed note' }

/** Each way drawn small: two pages; one sheet going on down; one sheet going on left, right and down. */
const PICTURES: Readonly<Record<Layout, ReactNode>> = {
  pages: (
    <>
      <rect x="15" y="3" width="18" height="19" rx="1.5" />
      <rect x="15" y="26" width="18" height="19" rx="1.5" />
    </>
  ),
  'endless down': (
    <>
      <path d="M15 33V4.5A1.5 1.5 0 0 1 16.5 3h15A1.5 1.5 0 0 1 33 4.5V33" />
      <path d="M24 30v15m-4-4 4 4 4-4" />
    </>
  ),
  'endless every way': (
    <>
      <path d="M17 30V8.5A1.5 1.5 0 0 1 18.5 7h11A1.5 1.5 0 0 1 31 8.5V30" />
      <path d="M13 17H3m3-3-3 3 3 3M35 17h10m-3-3 3 3-3 3M24 33v12m-3-3 3 3 3-3" />
    </>
  ),
}

interface Choice<T> {
  value: T
  name: string
  words: string
  picture: ReactNode
}

/** Some ways to start, side by side, the usual one marked and with the focus (the dialog gives it to the first), so Enter takes it. */
function Choices<T extends string>({ title, label, choices, usual, onChoose }: { title: string; label: string; choices: readonly Choice<T>[]; usual: T; onChoose: (value: T | undefined) => void }) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[data-marked]')?.focus()
  }, [])
  return (
    <Dialog title={title} onClose={() => onChoose(undefined)} wide>
      <div ref={list} className="paper-choices" role="group" aria-label={label}>
        {choices.map(({ value, name, words, picture }) => (
          <button key={value} type="button" className="paper-choice" data-marked={value === usual ? '' : undefined} onClick={() => onChoose(value)}>
            <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              {picture}
            </svg>
            <b>{name}</b>
            <small>{words}</small>
            {value === usual ? <em className="paper-usual">Usual</em> : null}
          </button>
        ))}
      </div>
    </Dialog>
  )
}

/** Ask how a new note of `kind` lays out its paper: `onChoose` with the way chosen, or with none when no note is wanted. */
export function PaperChoice({ kind, onChoose }: { kind: StartKind | undefined; onChoose: (layout: Layout | undefined) => void }) {
  const choices = LAYOUTS.map((layout) => ({ value: layout, name: NAMES[layout], words: WORDS[layout], picture: PICTURES[layout] }))
  return <Choices title={`${(kind && TITLES[kind]) ?? 'A new note'}: its paper`} label="Paper" choices={choices} usual={layoutOf(kind)} onChoose={onChoose} />
}

const BOARDS: readonly Choice<'board' | 'canvas'>[] = [
  {
    value: 'board',
    name: 'Flowchart',
    words: 'Steps joined by arrows, drawn or written as code',
    picture: (
      <>
        <rect x="15" y="4" width="18" height="10" rx="1.5" />
        <path d="M24 22l9 7-9 7-9-7z" />
        <path d="M24 14v8m0 14v8m-3-3 3 3 3-3M33 29h9" />
      </>
    ),
  },
  {
    value: 'canvas',
    name: 'Canvas',
    words: 'Cards, pictures, notes and files, laid out freely',
    picture: (
      <>
        <rect x="4" y="25" width="17" height="14" rx="2.5" />
        <rect x="26" y="8" width="18" height="11" rx="2.5" />
        <path d="M12 25c0-9 4-12 14-12m-4-3 4 3-4 3M8 30h9m-9 4h6" />
      </>
    ),
  },
]

/** Ask which board a new board is. */
export function BoardChoice({ onChoose }: { onChoose: (start: Start | undefined) => void }) {
  return <Choices title="A new board" label="Board" choices={BOARDS} usual="board" onChoose={(kind) => onChoose(kind && { kind })} />
}
