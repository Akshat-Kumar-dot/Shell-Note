// Choosing a note of the library to put on a canvas: its name typed, the notes that hold every word typed under it, the
// last edited first; the arrows and Enter, or a press, choose one, and Escape or a press elsewhere leaves it.
import type { Id, NoteSource } from '@shellnote/core'
import { FileText } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { commands } from '../commands/index.js'
import { useDismiss } from '../dismiss.js'

/** The most notes listed at once: more are found by typing. */
const MOST = 60

export function NotePicker({ own, onPick, onClose }: { own: Id; onPick: (note: NoteSource) => void; onClose: () => void }) {
  const [notes, setNotes] = useState<readonly NoteSource[]>()
  const [typed, setTyped] = useState('')
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useDismiss(true, root, useCallback(() => onClose(), [onClose]))
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    let live = true
    const read = commands.places.notes?.list() ?? Promise.resolve([])
    read.then(
      (list) => live && setNotes(list.filter((note) => note.id !== own)),
      () => live && setNotes([]),
    )
    return () => {
      live = false
    }
  }, [own])
  const found = useMemo(() => {
    const words = typed.toLowerCase().split(/\s+/u).filter(Boolean)
    return (notes ?? []).filter((note) => words.every((word) => `${note.title} ${note.folder ?? ''}`.toLowerCase().includes(word))).slice(0, MOST)
  }, [notes, typed])
  const at = Math.min(active, Math.max(0, found.length - 1))
  useEffect(() => {
    root.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at, found])
  return (
    <div ref={root} className="nw-note-pick" role="dialog" aria-label="Put a note on the canvas" onPointerDown={(event) => event.stopPropagation()}>
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-expanded
        aria-controls="nw-note-pick-list"
        aria-activedescendant={found[at] ? `nw-note-pick-${found[at].id}` : undefined}
        aria-label="A note's name"
        placeholder="Which note? Type its name"
        spellCheck={false}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value)
          setActive(0)
        }}
        onKeyDown={(event) => {
          event.stopPropagation()
          const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
          if (step !== 0 && found.length > 0) {
            event.preventDefault()
            setActive((at + step + found.length) % found.length)
          } else if (event.key === 'Enter' && found[at]) {
            event.preventDefault()
            onPick(found[at])
          }
        }}
      />
      <div id="nw-note-pick-list" role="listbox" aria-label="Notes">
        {found.map((note, i) => (
          <button key={note.id} id={`nw-note-pick-${note.id}`} type="button" role="option" aria-selected={i === at} tabIndex={-1} data-command="board.note" onMouseDown={(event) => event.preventDefault()} onPointerMove={() => i !== at && setActive(i)} onClick={() => onPick(note)}>
            <FileText size={16} strokeWidth={1.75} aria-hidden />
            <span>{note.title || 'Untitled'}</span>
            {note.folder === undefined ? null : <small>{note.folder}</small>}
          </button>
        ))}
        {notes !== undefined && found.length === 0 ? <p>{notes.length === 0 ? 'The library has no other note yet.' : 'No note has those words in its name.'}</p> : null}
      </div>
    </div>
  )
}
