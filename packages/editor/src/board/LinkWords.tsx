// The chosen link's words, typed in a field of a row or a bar: Enter or a click elsewhere keeps them, Escape puts them
// back. Enter on the chosen link, or a double-click on it, brings the caret here.
import { useEffect, useRef, useState } from 'react'
import { linkWordsAsked } from './active.js'

export function LinkWords({ of, words: given, onKeep, children }: { /** The link they are on. */ of: string; words: string; onKeep: (words: string) => void; children?: string }) {
  const [words, setWords] = useState(given)
  const field = useRef<HTMLInputElement>(null)
  // Escape puts the words back as they were: the blur that follows keeps nothing.
  const dropped = useRef(false)
  // The words as they are, once the link or its words change elsewhere (undo, the terminal).
  useEffect(() => setWords(given), [of, given])
  // Enter or a double-click on the chosen link: the caret in its words.
  useEffect(
    () =>
      linkWordsAsked.subscribe(() => {
        field.current?.focus({ preventScroll: true })
        field.current?.select()
      }),
    [],
  )
  /** The words typed, kept once they are done: one line, at most 200 letters; none takes the words away. */
  const keep = (): void => {
    if (dropped.current) {
      dropped.current = false
      return
    }
    const next = words.replace(/\s+/gu, ' ').trim()
    if (next !== given) onKeep(next)
  }
  return (
    <label className="nw-describe nw-link-words-field">
      {children === undefined ? null : <span>{children}</span>}
      <input
        ref={field}
        type="text"
        aria-label="Words"
        placeholder={children === undefined ? 'Words on the arrow' : 'On the link (Enter keeps them)'}
        maxLength={200}
        value={words}
        data-command="board.link"
        onChange={(event) => setWords(event.target.value)}
        onBlur={keep}
        onKeyDown={(event) => {
          // Enter keeps the words (as the blur does); Escape puts them back as they were.
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            dropped.current = true
            setWords(given)
            event.currentTarget.blur()
          }
        }}
      />
    </label>
  )
}
