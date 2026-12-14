// The question a new note starts with, when a person makes one (note.new): how its paper is laid out. A4 pages one
// below another, one endless sheet as wide as A4 that grows down, or one that grows every way, left, right and down.
// The way its kind starts is marked and has the focus, so Enter makes the note as it usually starts; a click on any
// makes it that way. Escape, the ✕ or a press outside makes no note. A board is never asked: it has the one way.
import { layoutOf, LAYOUTS, type Layout, type NoteKind } from '@shellnote/core'
import { useEffect, useRef, type ReactNode } from 'react'
import { Dialog } from '../library/Dialog.js'

const NAMES: Readonly<Record<Layout, string>> = { pages: 'A4 pages', 'endless down': 'A4, endless down', 'endless every way': 'Endless every way' }

const WORDS: Readonly<Record<Layout, string>> = {
  pages: 'Pages one below another, as they print',
  'endless down': 'One sheet as wide as A4 that grows down as you write',
  'endless every way': 'One sheet that grows left, right and down; it prints fitted to A4',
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

/** Ask how a new note of `kind` lays out its paper: `onChoose` with the way chosen, or with none when no note is wanted. */
export function PaperChoice({ kind, onChoose }: { kind: NoteKind | undefined; onChoose: (layout: Layout | undefined) => void }) {
  const marked = layoutOf(kind)
  const choices = useRef<HTMLDivElement>(null)
  // The marked way has the focus (the dialog gives it to the first), so Enter takes it.
  useEffect(() => {
    choices.current?.querySelector<HTMLElement>('[data-marked]')?.focus()
  }, [])
  return (
    <Dialog title={`${(kind && TITLES[kind]) ?? 'A new note'}: its paper`} onClose={() => onChoose(undefined)} wide>
      <div ref={choices} className="paper-choices" role="group" aria-label="Paper">
        {LAYOUTS.map((layout) => (
          <button key={layout} type="button" className="paper-choice" data-marked={layout === marked ? '' : undefined} onClick={() => onChoose(layout)}>
            <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              {PICTURES[layout]}
            </svg>
            <b>{NAMES[layout]}</b>
            <small>{WORDS[layout]}</small>
            {layout === marked ? <em className="paper-usual">Usual</em> : null}
          </button>
        ))}
      </div>
      <p className="paper-later">The note&apos;s menu, Page, changes it later.</p>
    </Dialog>
  )
}
