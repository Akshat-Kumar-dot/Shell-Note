// Where one run of typing ends and the next begins, for Undo. Letters typed one after another are one step (core's
// history). A press anywhere ends the run, and so does the focus gone from the words to another note's, or to a field or
// a button: the person then goes on somewhere else, or comes back.
import { useEffect } from 'react'
import type { EditorStore } from './store.js'

export function useTypingRuns(store: EditorStore | undefined): void {
  useEffect(() => {
    if (!store) return
    const press = (): void => store.endTyping()
    const left = (event: FocusEvent): void => {
      const [from, to] = [event.target, event.relatedTarget]
      if (!(from instanceof Element) || !(to instanceof Element)) return
      // A text's own editor takes the focus from the one its first letter was typed in: still the same words.
      if (to.closest('.ProseMirror') === null || to.closest('.nw-desk') !== from.closest('.nw-desk')) store.endTyping()
    }
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('focusout', left, true)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('focusout', left, true)
    }
  }, [store])
}
