// What a page left of a note as it went. A note is kept a moment after each change, and a page that closes or loads
// again can finish nothing that takes even a moment: the letters typed last would be lost. So as it goes it leaves the
// changes not kept yet in localStorage, which is written at once, and the library takes them in (core's unkept.ts) when
// it next starts, or before the note is next opened, whichever comes first. A page that was only hidden keeps the note
// itself a moment later, and takes away what it left.
import { Unkept, unkept, withUnkept, type Doc } from '@shellnote/core'
import type { LibraryStore } from '@shellnote/library'

const KEY = 'shellnote:unkept:'

/** This page's own name: what it left itself, it keeps itself. */
const PAGE = Math.random().toString(36).slice(2, 10)

/** What stands under a note's key now, if anything. */
function leftOf(note: string): string | null {
  try {
    return localStorage.getItem(KEY + note)
  } catch {
    return null
  }
}

/** Take what was left of a note away, unless it is no longer what it was. */
function clear(note: string, was: string | null): void {
  try {
    if (was !== null && localStorage.getItem(KEY + note) === was) localStorage.removeItem(KEY + note)
  } catch {
    // Storage is off: nothing was left.
  }
}

/** What this page left of each note and has not kept since. */
const mine = new Map<string, { rev: number; text: string }>()

/**
 * Leave what is not kept of a note: `versions` are the note as the library is known to have it, as a write under way
 * would keep it, and as it is now. Returns whether that is all of it: not when there is no room for it, nor when a new
 * picture is part of it, whose bytes only the library can hold.
 */
export function leave(versions: readonly Doc[]): boolean {
  const { id: note, rev } = versions.at(-1)!
  try {
    const left = unkept(versions)
    if (!left) return true
    const text = JSON.stringify({ by: PAGE, ...left })
    localStorage.setItem(KEY + note, text)
    mine.set(note, { rev, text })
    return !left.steps.some((step) => step.ops.some((op) => op.op === 'asset' && op.meta !== null))
  } catch {
    return false
  }
}

/** The library has a note as it was at `rev`: what this page left of it by then is not needed. */
export function kept(note: string, rev: number): void {
  const left = mine.get(note)
  if (!left || left.rev > rev) return
  mine.delete(note)
  clear(note, left.text)
}

/** One page at a time takes in what was left. */
const alone = <T>(work: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request('shellnote-unkept', work) as Promise<T>) : work())

/** Put what another page left of a note into the library. Returns whether the note changed. */
export async function takeIn(library: LibraryStore, note: string): Promise<boolean> {
  if (leftOf(note) === null) return false
  try {
    return await alone(async () => {
      const text = leftOf(note)
      if (text === null) return false
      let left: Unkept
      try {
        const { by, ...rest } = JSON.parse(text) as { by?: unknown }
        if (by === PAGE) return false
        left = Unkept.parse(rest)
      } catch {
        // Not anything a page left.
        clear(note, text)
        return false
      }
      const { notes } = await library.list()
      // Gone for good since, and its last words with it.
      if (!notes.some((entry) => entry.id === note)) {
        clear(note, text)
        return false
      }
      const { doc, assets, file } = await library.open(note)
      const next = withUnkept(doc, left)
      if (next) {
        // The page that left it was only hidden, and has kept it meanwhile.
        if (leftOf(note) !== text) return false
        await library.save({ doc: next, blob: (hash) => assets.get(hash), file })
      }
      clear(note, text)
      return next !== undefined
    })
  } catch (error) {
    // It stays where it was left, for the next time.
    console.warn('shellnote: what was typed last in a note could not be put into it', error)
    return false
  }
}

/** The notes something was left of. */
export function notesLeft(): string[] {
  try {
    return Object.keys(localStorage).flatMap((key) => (key.startsWith(KEY) ? [key.slice(KEY.length)] : []))
  } catch {
    return []
  }
}

/** Hear when another page leaves something of a note. */
export function whenLeft(listener: (note: string) => void): void {
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key?.startsWith(KEY) && newValue !== null) listener(key.slice(KEY.length))
  })
}
