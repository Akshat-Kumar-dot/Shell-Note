// Find in a note: whether its bar is open, on which note, and what it was asked to find (Ctrl+F, or a command).
import type { EditorStore } from '../store.js'
import { Shared } from '../video/state.js'

export interface Finding {
  store: EditorStore
  /** Whether the line that replaces shows (Ctrl+H). */
  replace: boolean
  /** What to look for; none, the words selected in the note, or those looked for last. */
  words?: string
  /** Counted up each time it is asked for, so that asking again takes the caret back to its box. */
  n: number
}

/** One bar at a time: with two notes side by side, on the one that has the keys. */
export const finding = new Shared<Finding | undefined>(undefined)

export function openFind(store: EditorStore, { replace = false, words }: { replace?: boolean; words?: string } = {}): void {
  finding.set({ store, replace, n: (finding.value?.n ?? 0) + 1, ...(words === undefined ? {} : { words }) })
}
