// What the shell round every screen knows of the screen inside it: the note on screen, the notes open in tabs, and
// the places a screen may put something of its own into the shell.
import { SETTINGS_SECTIONS, type NoteKind, type SettingsSection } from '@shellnote/core'
import { inDesktopApp, Shared } from '@shellnote/editor'

/** The note on screen: being edited here or shown read-only; its place in the library (none for a sample), its title and its kind as they are now. */
export interface NoteNow {
  mode: 'edit' | 'read'
  id: string | undefined
  folder: string | null
  title: string
  kind: NoteKind
}

/** The note on screen; none on the library's screens, or while a note is still opening. */
export const noteScreen = new Shared<NoteNow | undefined>(undefined)

/** The end of the tab row, where the note on screen puts its own menu. */
export const tabsEnd = new Shared<HTMLElement | null>(null)

/**
 * Where the tab row goes while a note is on screen: the top of the note's own column, so the panel beside the note
 * (the AI, or Beside) runs the window's whole height, its head level with the tabs, as the design has it. Elsewhere,
 * over the whole screen.
 */
export const tabsPlace = new Shared<HTMLElement | null>(null)

/** A place's ref: told once, when it is drawn, and again (empty) when it goes. */
export const tabsAt = (element: HTMLElement | null): void => {
  if (tabsPlace.value !== element) tabsPlace.set(element)
}

// ----- two notes side by side -----

/** Two notes side by side: their ids, left then right, the one that has the keys, and the ways to change that. */
export interface PairNow {
  ids: readonly [string, string]
  active: string
  /** The keys go to the side showing this note. */
  activate: (id: string) => void
  /** The side showing this note closes, the note kept; the other shows alone. */
  close: (id: string) => void
}

/** The two notes side by side; none while one note shows, or none. */
export const pairScreen = new Shared<PairNow | undefined>(undefined)

/** A note's tab being dragged: dropped on the right half of the notes, it opens there, beside the one shown. */
export const NOTE_DRAG = 'application/x-shellnote-note'

/** The address of the notes on screen: one, or two side by side (#/note/<left>/beside/<right>). */
export const notesHash = (ids: readonly string[]): string => (ids.length > 1 ? `#/note/${ids[0]}/beside/${ids[1]}` : `#/note/${ids[0]}`)

// ----- the notes open in tabs: each person's own, kept in their browser -----

/** A note open in a tab, with its title and its kind as last seen. */
export interface OpenNote {
  id: string
  title: string
  kind?: NoteKind
}

const KINDS: ReadonlySet<unknown> = new Set(['text', 'sketch', 'mixed', 'board'])

const OPEN = 'shellnote:open-notes'
const SHOWN = 'shellnote:shown-note'

function readOpen(): OpenNote[] {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN) ?? '[]') as unknown
    if (!Array.isArray(saved)) return []
    return saved
      .filter((one): one is OpenNote => typeof one === 'object' && one !== null && typeof (one as OpenNote).id === 'string' && typeof (one as OpenNote).title === 'string')
      .map((one) => ({ id: one.id, title: one.title, ...(KINDS.has(one.kind) ? { kind: one.kind! } : {}) }))
  } catch {
    return []
  }
}

export const openNotes = new Shared<OpenNote[]>(readOpen())

function keepOpen(next: OpenNote[]): void {
  try {
    localStorage.setItem(OPEN, JSON.stringify(next))
  } catch {
    // Storage is off: the tabs last until the page closes.
  }
  openNotes.set(next)
}

/** A note shown: it has its tab, with the title and the kind it has now. */
export function openTab(id: string, title: string, kind: NoteKind): void {
  const now = openNotes.value
  const at = now.findIndex((one) => one.id === id)
  if (at < 0) keepOpen([...now, { id, title, kind }])
  else if (now[at]!.title !== title || now[at]!.kind !== kind) keepOpen(now.map((one) => (one.id === id ? { id, title, kind } : one)))
}

/** A tab closed. Gives the note to show in its place, the one after it or else the one before; none, the library. */
export function closeTab(id: string): string | undefined {
  const now = openNotes.value
  const at = now.findIndex((one) => one.id === id)
  if (at < 0) return undefined
  keepOpen(now.filter((one) => one.id !== id))
  return (now[at + 1] ?? now[at - 1])?.id
}

/** The tabs of notes no longer in the library go, and the others take the titles and the kinds the library has. */
export function tabsFollow(notes: ReadonlyMap<string, { title: string; kind: NoteKind }>, onScreen: readonly (string | undefined)[] = []): void {
  const now = openNotes.value
  // The notes on screen (two side by side) keep their tabs, their titles and their kinds as they are now: the library
  // may not have heard of them yet.
  const shown = (id: string): boolean => onScreen.includes(id)
  const next = now.filter((one) => shown(one.id) || notes.has(one.id)).map((one) => (shown(one.id) ? one : { id: one.id, ...notes.get(one.id)! }))
  if (next.length !== now.length || next.some((one, i) => one.title !== now[i]!.title || one.kind !== now[i]!.kind)) keepOpen(next)
}

/** The screen last shown, a note's id (two side by side: `<left>/beside/<right>`) or none for the library: where the desktop app, which has no address to type, starts again. */
export function rememberShown(note: string | undefined): void {
  try {
    if (note === undefined) localStorage.removeItem(SHOWN)
    else localStorage.setItem(SHOWN, note)
  } catch {
    // Storage is off: the app starts at the library.
  }
}

/** The note the app was last on, when it starts with no address of its own to go by. */
export function shownLast(): string | undefined {
  if (!inDesktopApp()) return undefined
  try {
    const shown = localStorage.getItem(SHOWN)
    return shown !== null && shown.split('/beside/').every((id) => openNotes.value.some((one) => one.id === id)) ? shown : undefined
  } catch {
    return undefined
  }
}

// ----- the tree, the library's column: shown or hidden, on the left or the right; each person's own -----

const TREE_SHOWN = 'shellnote:library-side'
const TREE_AT = 'shellnote:library-side-at'
/** Narrower than this, the tree starts hidden: the note needs the room. */
const ROOMY = 1100

function saved(key: string): unknown {
  try {
    const value = localStorage.getItem(key)
    return value === null ? undefined : JSON.parse(value)
  } catch {
    return undefined
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage is off: it lasts until the page closes.
  }
}

const shownAtStart = saved(TREE_SHOWN)
export const treeShown = new Shared<boolean>(typeof shownAtStart === 'boolean' ? shownAtStart : typeof window !== 'undefined' && window.innerWidth >= ROOMY)
export const treeAt = new Shared<'left' | 'right'>(saved(TREE_AT) === 'right' ? 'right' : 'left')

export function showTree(shown: boolean): void {
  save(TREE_SHOWN, shown)
  treeShown.set(shown)
}

export function moveTree(at: 'left' | 'right'): void {
  save(TREE_AT, at)
  treeAt.set(at)
}

/** The library's column as it starts: on the left, shown where the window has room. */
export function resetTree(): void {
  for (const key of [TREE_SHOWN, TREE_AT]) {
    try {
      localStorage.removeItem(key)
    } catch {
      // Storage is off: nothing was kept.
    }
  }
  treeAt.set('left')
  treeShown.set(typeof window !== 'undefined' && window.innerWidth >= ROOMY)
}

// ----- Settings, as a tab: open or not, the section shown last, and the place it was opened from -----

const SETTINGS_OPEN = 'shellnote:settings-tab'
const SETTINGS_SECTION = 'shellnote:settings-section'

/** The Settings tab is in the tab row: from when Settings is opened until its tab is closed. */
export const settingsTab = new Shared<boolean>(saved(SETTINGS_OPEN) === true)

export function keepSettingsTab(open: boolean): void {
  save(SETTINGS_OPEN, open)
  settingsTab.set(open)
}

/** The section of Settings shown last, where Settings opens again; General the first time. */
export function lastSection(): SettingsSection {
  const kept = saved(SETTINGS_SECTION)
  return SETTINGS_SECTIONS.includes(kept as SettingsSection) ? (kept as SettingsSection) : 'general'
}

export function rememberSection(section: SettingsSection): void {
  save(SETTINGS_SECTION, section)
}

/** The address of the last screen that was not Settings: closing the Settings tab goes back there. */
let elsewhere = '#/'
export const rememberElsewhere = (hash: string): void => {
  elsewhere = hash === '' ? '#/' : hash
}
export const lastElsewhere = (): string => elsewhere

// ----- the command box (Ctrl+P), and search in every note in the left column (Ctrl+Shift+F) -----

/** The command box is open. */
export const commandBox = new Shared(false)

/** What the left column shows: the library's tree, or search in every note. */
export const columnMode = new Shared<'tree' | 'search'>('tree')

/** The words search in every note looks for, and a count that grows each time its box is to take the caret. */
export const searchAsked = new Shared<{ words: string; focus: number }>({ words: '', focus: 0 })

/**
 * Search in every note in the left column, the column shown if it was hidden; with `words`, those looked for. With
 * `focus`, the caret goes into its box (the key, the rail); a search asked from elsewhere (the terminal, the box's own
 * typing) leaves the caret where it is.
 */
export function openSearch(focus = true, words?: string): void {
  if (!treeShown.value) showTree(true)
  columnMode.set('search')
  const now = searchAsked.value
  if (words === undefined && !focus) return
  searchAsked.set({ words: words ?? now.words, focus: focus ? now.focus + 1 : now.focus })
}

/** Back to the library's tree in the left column. */
export function closeSearch(): void {
  columnMode.set('tree')
}
