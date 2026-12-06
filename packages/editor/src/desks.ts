// Each open note's desk, the element its pages scroll in, found by the note's store: with two notes side by side there
// are two desks, and what works on one note (the AI's button, a video's place, a page to go to) looks in its own.
import type { EditorStore } from './store.js'

const desks = new WeakMap<EditorStore, HTMLElement>()

/** A note's desk is drawn: it is found by the store from now on. Returns the function that lets it go. */
export function keepDesk(store: EditorStore, desk: HTMLElement): () => void {
  desks.set(store, desk)
  return () => {
    if (desks.get(store) === desk) desks.delete(store)
  }
}

/** The desk a note is drawn in; with no store, or one not drawn, the first desk on screen. */
export function deskOf(store: EditorStore | undefined): HTMLElement | null {
  const own = store === undefined ? undefined : desks.get(store)
  if (own?.isConnected) return own
  return typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.nw-desk')
}
