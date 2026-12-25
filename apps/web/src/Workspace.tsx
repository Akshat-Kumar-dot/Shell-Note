// One note on screen, inside the shell, alone or beside another (Sides.tsx draws the screen round them): its pages, and
// while it has the keys its status line (how safe the note is, where it is kept, its pages and words, the zoom) and, at
// the tabs' end, its own menu; the tool bar and the panel beside the notes are drawn round it for it. It is kept in the library a
// moment after every change, through the storage interface, and a thumbnail of its first page is drawn once edits
// settle and when leaving. If another tab edits the same note, this tab shows it read-only and says so, with a
// button to edit it here instead. A sample note (?sample=…) is never kept. The AI works on what is chosen, through
// the ✨ button or Ctrl+K; its answers and its log show in a panel beside the pages, and the log is kept beside the
// note in the library, never in its file.
import { apply, boardSheets, docOf, joinAllParts, longPageOf, ValidationError, type Doc, type LogEntry, type PlainDoc, type Selection, type Layout, type NoteKind, type StartKind } from '@shellnote/core'
import { aiEdit, AiLayer, AskPanel, AssetStore, BarMenu, CHANGED_SINCE, checkDiagram, commands, EditorStore, Find, followCaret, MenuItem, oneSheet, openFind, undoEdit, type By, type NewNote, LogPanel, PageView, PrintView, useUndoKeys, programHost, showSideTab, tabWord, inDesktopApp, workspace, type AiHost, type AskAnswer, type LogItem, type SideParts } from '@shellnote/editor'
import { openAICompatible } from '@shellnote/providers'
import { Check, CircleAlert, CloudCheck, Ellipsis, FileDown, FileOutput, FilePlus2, FolderOpen, HardDrive, Maximize2, ScrollText, Search, TriangleAlert } from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { assistantLog, withAssistants } from './ai/assistants.js'
import { loadLog, saveLog } from './ai/log.js'
import { loadSettings, missing, modelFrom, savedKey } from './ai/settings.js'
import { countChange, countsOf } from './counts.js'
import { keepWhenClosing } from './desktop.js'
import { canvasFile, leftOut } from './library/canvasFile.js'
import { importNote } from './library/importing.js'
import { libraryPictures } from './library/pictures.js'
import { NoteMenu } from './shell/NoteMenu.js'
import { noteScreen, tabsEnd } from './shell/state.js'
import type { LibraryStore } from '@shellnote/library'
import type { Tabs } from './library/tabs.js'
import { drawCover, drawThumbnail } from './library/thumbnail.js'
import { kept as keptUnkept, leave as leaveUnkept } from './library/unkept.js'
import { unsaved } from '@shellnote/library/tree'
import { type FileState } from './storage/cache.js'
import { noteBytes, saveCopyAs, saveFile } from './storage/files.js'
import { updateHost } from './update.js'

declare global {
  interface Window {
    /** For the end-to-end tests: the store, the note as it is now, and the rev last kept in the library. Development builds only. */
    __shellnote?: {
      store: EditorStore
      /** The app's commands: the agent's door, for the browser tests (app control). */
      commands: typeof commands
      /** The program panel's host: a browser test gives a stand-in (the panel is the app's on Windows only). */
      programHost: typeof programHost
      /** The app's part in a new version: a browser test gives a stand-in (it is the desktop app's alone). */
      updateHost: typeof updateHost
      readonly doc: Doc
      readonly keptRev: number | undefined
      /**
       * One benchmark case through the app's own AI path, on a note of its own,
       * as the benchmark ran it: tier 0 off, and the model by its id at the
       * address the AI settings give, so its operation set is guessed alike.
       * With `mermaid` false, diagrams are not checked, as in the benchmark.
       */
      replay: (model: string, doc: PlainDoc, selection: Selection, instruction: string, recent?: string[], mermaid?: boolean) => Promise<Pick<LogEntry, 'ops' | 'result'>>
    }
  }
}

/** For the replay test: an edit as the app makes it. */
async function replay(model: string, doc: PlainDoc, selection: Selection, instruction: string, recent?: string[], mermaid = true): Promise<Pick<LogEntry, 'ops' | 'result'>> {
  const own = new EditorStore(docOf(doc))
  own.select(selection, 'objects')
  const chosen = openAICompatible({ baseUrl: loadSettings().baseUrl, model, label: 'lmstudio' })
  const edit = await aiEdit(own, { instruction, model: chosen, tier0: false, ...(recent ? { recent } : {}), ...(mermaid ? { checks: { mermaid: checkDiagram } } : {}) })
  return { ops: edit.entry.ops, result: edit.entry.result }
}

/** A note open on screen: its store, where it lives in the library (undefined for a sample), and the file it belongs to. */
export interface Session {
  key: number
  store: EditorStore
  note: string | undefined
  folder: string | null
  file: FileState | undefined
  /** Known already to be open in no other tab: it is edited from the first moment, and the other tabs are asked after. */
  free?: boolean
}

/** Each session's number: a new one makes the page view and the AI start afresh (their React `key`). */
let sessions = 0

/** A note's kind, and its paper, as the status line says them. */
const KIND_WORDS = { text: 'Text', sketch: 'Sketch', mixed: 'Mixed', board: 'Board' } as const
const PAPER_WORDS = { blank: 'Blank', ruled: 'Lines', grid: 'Squares', dots: 'Dots' } as const

/**
 * A session for a document, its pictures' bytes loaded into the editor's store. A text that older versions wrote in a
 * box on each page opens as the one text it is, which is no change to save.
 */
export async function sessionFor(given: Doc, assets: ReadonlyMap<string, Blob>, place: Omit<Session, 'key' | 'store'>): Promise<Session> {
  const joined = joinAllParts(given)
  const doc = joined.length > 0 ? apply(given, joined).doc : given
  const store = new AssetStore()
  for (const [hash, blob] of assets) {
    const asset = doc.asset[hash]
    if (asset) await store.put(hash, blob, asset.mime)
  }
  const editor = new EditorStore(doc, store)
  // A sketch is for the pen: it opens with the pen in hand, its row of tools shown first. A board opens with Select.
  if (doc.kind === 'sketch') editor.setTool('pen')
  if (doc.kind === 'board') editor.setTool('select')
  return { key: ++sessions, store: editor, ...place }
}

/** A hint a person can act on, from an error. */
function hintOf(error: unknown): string {
  return error instanceof ValidationError || error instanceof Error ? error.message : String(error)
}

/**
 * After two frames are drawn, when the layout has settled after the last
 * change: its own frame callback was asked for first, and text it pushed onto
 * a new page settles in the frame after. A hidden tab draws no frames, so 150
 * ms at most.
 */
function nextFrame(): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, 150)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer)
        done()
      }),
    )
  })
}

/** How long after the last change a note is kept, and how long after the first one not kept yet at most, in milliseconds: typing without a pause is kept too. */
const KEEP_AFTER = 400
const KEEP_WITHIN = 2000

/** What is typed in a box that puts it in the note only once it is left, such as a link's words, goes in. */
function endBox(): void {
  const box = document.activeElement
  if (box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement) box.blur()
}

/** How long after the last change the thumbnail is drawn again. */
const THUMB_AFTER = 2000

/** How a note open on screen is now: being checked against other tabs, edited here, or shown read-only. */
export type SideMode = 'checking' | 'edit' | 'view'

/** How a note is as it opens. */
export const openingMode = ({ note, free }: Session): SideMode => (note === undefined || free ? 'edit' : 'checking')

/** What a note on screen tells the screen round it, which draws the tool bar and the panel beside the notes for it. */
export interface SideState {
  mode: SideMode
  store: EditorStore
  /** Its session's number: the tool bar is drawn afresh for a new one. */
  key: number
  parts: SideParts
  title: string
  kind: NoteKind
}

/** Where a note's parts go on the screen round it, and whether it has the keys. */
export interface SidePlaces {
  /** Its own area, where its pages go. */
  area: HTMLElement | null
  /** Where it says why it is read-only, or a problem keeping it: under the tool bar, or atop its side of two. */
  notice: HTMLElement | null
  /** The status line's place, at the notes' foot: filled by the note that has the keys. */
  status: HTMLElement | null
  /** The note has the keys: alone, or the one of two last pressed on. Its status line, menu and commands are the ones shown. */
  active: boolean
}

export interface WorkspaceProps {
  library: LibraryStore
  tabs: Tabs
  session: Session
  /** Back to the library, in the folder the note is in; with two notes side by side, only this one's side closes. */
  onHome: (folder: string | null) => void
  /** Open another note of the library, in this note's place. */
  onOpen: (id: string) => void
  places: SidePlaces
  /** Told how the note is now, as it changes. */
  onState: (state: SideState) => void
}

export function Workspace({ library, tabs, session: first, onHome, onOpen, places, onState }: WorkspaceProps) {
  const { active } = places
  const [session, setSession] = useState(first)
  const { store, note, folder } = session
  const doc = useSyncExternalStore(store.subscribe, store.snapshot)
  const [zoom, setShownZoom] = useState(1)
  // Fit width: a note opens with its sheet as wide as the window (the endless and the seamless view; whole pages at their
  // actual size), and keeps it so as the window changes (PageView). A zoom chosen by hand stays, until Fit width again.
  const [fit, setFit] = useState(true)
  const setZoom = useCallback((next: number): void => {
    setFit(false)
    setShownZoom(next)
  }, [])
  const [file, setFile] = useState(session.file)
  const fileRef = useRef(file)
  fileRef.current = file
  const [keptRev, setKeptRev] = useState<number>()
  const kept = useRef<number | undefined>(undefined)
  // A library note is checked against other tabs before it can be edited, unless it is known to be free; a sample is
  // edited at once, and never kept.
  const [mode, setMode] = useState<SideMode>(openingMode(first))
  const modeRef = useRef(mode)
  modeRef.current = mode
  const [notice, setNotice] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const [now, setNow] = useState(Date.now)
  const [openedAt] = useState(Date.now)
  // The folder the note is in, by name, and when it was last edited: the title line of a text note.
  const [placeName, setPlaceName] = useState<string>()
  const editedAt = useRef(openedAt)
  useEffect(() => {
    let on = true
    library.list().then(
      (read) => {
        if (!on) return
        setPlaceName(read.folders.find((one) => one.id === folder)?.name)
        const entry = read.notes.find((one) => one.id === note)
        if (entry) editedAt.current = entry.edited
      },
      () => undefined,
    )
    return () => {
      on = false
    }
  }, [library, folder, note])
  useEffect(
    () =>
      store.subscribe((change) => {
        if (change.recorded) editedAt.current = Date.now()
      }),
    [store],
  )
  const editing = mode === 'edit'
  // The keys, the shell's tab and rail, the window's title and the commands are the note's that has the keys.
  useUndoKeys(store, editing && active)
  // The shell's rail: its buttons for the panel beside the note work while the note is edited here.
  useEffect(() => {
    if (active) noteScreen.set({ mode: editing ? 'edit' : 'read', id: note, folder, title: doc.title, kind: doc.kind ?? 'mixed' })
  }, [active, editing, note, folder, doc.title, doc.kind])
  useEffect(() => (active ? () => noteScreen.set(undefined) : undefined), [active])
  // The AI's answers and its log, shown in the side panel's Output, and Settings opened from the prompt box.
  const [answer, setAnswer] = useState<{ n: number; answer: AskAnswer }>()
  const [log, setLog] = useState<LogItem[]>([])
  const logRef = useRef(log)
  logRef.current = log
  const noteRef = useRef(note)
  noteRef.current = note
  const takeAssistants = useRef<() => void>(() => undefined)
  // The print window's pages, drawn while it is open (note.print).
  const [printing, setPrinting] = useState(false)
  const printed = useCallback(() => setPrinting(false), [])
  // A text note shown seamless or as one endless sheet has no paper: its words take the dark paper's colours in the
  // dark theme (theme.css), as the page view draws it (PageView's data-paperless).
  const paperless = doc.kind === 'text' && (doc.view === 'seamless' || longPageOf(doc) !== undefined)
  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    root.toggleAttribute('data-paperless', paperless)
    return () => root.removeAttribute('data-paperless')
  }, [paperless, active])

  useEffect(() => {
    if (!active) return
    document.title = `${doc.title} – ShellNote`
    return () => {
      document.title = 'ShellNote'
    }
  }, [doc.title, active])

  // Keeping the note in the library a moment after each change, at once when the page is hidden, and when leaving. What is
  // not kept yet as the page goes is left for the library to take in (library/unkept.ts).
  const keepNow = useRef<() => Promise<unknown>>(async () => {})
  const drawNow = useRef<() => Promise<void>>(async () => {})
  /** Set when this tab steps back because another tab saved the same note: then it must not save its own copy over that one. */
  const steppingBack = useRef(false)
  /** Each open note as this screen and the library last agreed on it: what a change from another device is merged over. */
  const agreed = useRef(new WeakMap<EditorStore, Doc>())
  if (!agreed.current.has(store)) agreed.current.set(store, store.doc)
  useEffect(() => {
    if (note === undefined || !editing) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let drawTimer: ReturnType<typeof setTimeout> | undefined
    let queue: Promise<unknown> = Promise.resolve()
    /** A write asked for that has not begun. */
    let next: Promise<boolean> | undefined
    /** The note as the write under way keeps it. */
    let writing: Doc | undefined
    /** When the first of the changes not kept yet was made. */
    let changedAt: number | undefined
    let drawn = store.doc.rev
    /** Whether the note, as it is now, is kept. */
    const write = (): Promise<boolean> => {
      clearTimeout(timer)
      changedAt = undefined
      // One write at a time, and a failed one, told here, does not stop the next. Each keeps the note as it is when the
      // write begins, with all that the one before it brought in from other devices.
      next ??= queue.then(() => {
        next = undefined
        return keep(store.doc, fileRef.current)
      })
      queue = next
      return next
    }
    const keep = (now: Doc, file: FileState | undefined): Promise<boolean> => {
      writing = now
      return Promise.resolve()
        .then(async () => {
          const blob = (hash: string): Blob | undefined => store.assets.blob(hash)
          if (!library.exchange) {
            await library.save({ doc: now, blob, file })
            return
          }
          // Where other devices write too, keeping hands back what arrived from them: it joins what is on screen,
          // the caret and the undo steps as they are (the editor's store, absorb).
          const kept = await library.exchange({ doc: now, since: agreed.current.get(store) ?? now, blob, file })
          if (kept.merged) {
            for (const [hash, bytes] of kept.merged.assets) {
              const asset = kept.merged.doc.asset[hash]
              if (asset && !store.assets.blob(hash)) await store.assets.put(hash, bytes, asset.mime)
            }
            store.absorb(now, kept.merged.doc)
            agreed.current.set(store, kept.merged.doc)
          } else agreed.current.set(store, now)
          // Kept in a folder, the note is a file already: the status line says so.
          if (library.place?.() !== undefined && kept.entry.file) {
            const next: FileState = { name: kept.entry.file.name, rev: now.rev, savedAt: Date.now() }
            fileRef.current = next
            setFile(next)
            setNow(Date.now())
          }
        })
        .then(
          () => {
            writing = undefined
            keptUnkept(note, now.rev)
            kept.current = now.rev
            setKeptRev(now.rev)
            setProblem(undefined)
            tabs.saved(note)
            return true
          },
          (error: unknown) => {
            writing = undefined
            setProblem(`${inDesktopApp() ? 'The app' : 'This browser'} could not keep the latest changes: ${hintOf(error)} Save the note to a file to keep them.`)
            return false
          },
        )
    }
    /** Leave what is not kept yet where the library finds it, as the page may go. Returns whether that is all of it. */
    const leaveIt = (): boolean => steppingBack.current || leaveUnkept([agreed.current.get(store)!, ...(writing ? [writing] : []), store.doc])
    // The thumbnail is a small picture of page 1, drawn from the note's blocks once edits have settled; or its cover.
    const draw = async (): Promise<void> => {
      clearTimeout(drawTimer)
      const now = store.doc
      if (now.rev === drawn) return
      drawn = now.rev
      try {
        const cover = now.cover === undefined ? undefined : store.assets.blob(now.cover)
        const picture = cover ? await drawCover(cover) : await drawThumbnail(now, (hash) => store.assets.blob(hash))
        if (picture) await library.setPreview(note, picture)
      } catch (error) {
        console.warn('shellnote: the thumbnail was not drawn', error)
      }
    }
    keepNow.current = write
    drawNow.current = draw
    // In the desktop app, the note is kept before its window goes (desktop.ts).
    const unkeep = keepWhenClosing(async () => {
      endBox()
      const safe = await write()
      await draw()
      return safe
    })
    const later = (): void => {
      clearTimeout(timer)
      changedAt ??= performance.now()
      timer = setTimeout(() => void write(), Math.max(0, Math.min(KEEP_AFTER, changedAt + KEEP_WITHIN - performance.now())))
      clearTimeout(drawTimer)
      drawTimer = setTimeout(() => void draw(), THUMB_AFTER)
    }
    const stop = store.subscribe(later)
    const hidden = (): void => {
      if (document.visibilityState === 'hidden') {
        leaveIt()
        void write()
        void draw()
      }
    }
    document.addEventListener('visibilitychange', hidden)
    // The page goes: closed, loaded again, or another address. It is asked about only where something would be lost: with
    // no room for what is left, or a picture put in a moment ago, whose bytes the library does not have yet.
    const going = (event: BeforeUnloadEvent): void => {
      if (leaveIt()) return
      void write()
      event.preventDefault()
    }
    const gone = (): void => {
      endBox()
      leaveIt()
    }
    window.addEventListener('beforeunload', going)
    window.addEventListener('pagehide', gone)
    void write()
    return () => {
      stop()
      clearTimeout(timer)
      clearTimeout(drawTimer)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('beforeunload', going)
      window.removeEventListener('pagehide', gone)
      unkeep()
      // Anything not kept yet is kept now, on the way out; not when stepping back for another tab's copy.
      if (steppingBack.current) return
      void write()
      void draw()
    }
  }, [store, note, editing, library, tabs])

  /** Keep the note and its thumbnail now, before leaving it or handing it to another tab. */
  const flush = useCallback(async (): Promise<void> => {
    if (modeRef.current !== 'edit') return
    if (kept.current !== store.doc.rev) await keepNow.current()
    await drawNow.current()
  }, [store])

  /** The note as the library has it now, in a fresh session: after another tab saved it. */
  const reload = useCallback(async (): Promise<void> => {
    if (note === undefined) return
    try {
      const opened = await library.open(note)
      const next = await sessionFor(opened.doc, opened.assets, { note, folder: opened.entry.folder, file: opened.file })
      setSession(next)
      setFile(opened.file)
    } catch (error) {
      setProblem(`The note could not be read again: ${hintOf(error)}`)
    }
  }, [library, note])

  // A change to this note from another device, arriving in the library's folder: taken in at once while it is edited
  // here (keeping the note hands it back), or shown as it now is while it is read-only.
  useEffect(() => {
    if (note === undefined || !library.watch) return
    return library.watch((change) => {
      if (!change.notes.has(note)) return
      const taken = modeRef.current === 'edit' ? keepNow.current() : modeRef.current === 'view' ? reload() : Promise.resolve()
      // The change may be an assistant's (docs/mcp.md): once it is in the note, what it wrote of it joins the note's
      // log. Looked for again a moment later, as the server writes its log just after the note.
      void taken.then(() => takeAssistants.current())
      setTimeout(() => takeAssistants.current(), 1500)
    })
  }, [library, note, reload])

  // Two tabs on one note: the second shows it read-only; "Edit here" asks the first to save and step back.
  const taking = useRef(false)
  useEffect(() => {
    if (note === undefined) return
    let live = true
    if (modeRef.current === 'edit') tabs.editing(note)
    // Asks the other tabs which notes they edit: until they answer (or do not), the note stays `checking`, unless they
    // had said already that none has it.
    void tabs.survey(150).then((others) => {
      if (!live) return
      if (others.has(note)) {
        if (modeRef.current === 'edit') {
          steppingBack.current = true
          tabs.editing(note, false)
        }
        setMode('view')
        setNotice(`This note is open in another ${tabWord()}, so it is read-only here and the ${tabWord()}s never overwrite each other.`)
      } else {
        tabs.editing(note)
        steppingBack.current = false
        // Read-only until the other tab closed: no longer, and no longer said to be.
        if (modeRef.current === 'view') setNotice(undefined)
        setMode('edit')
      }
    })
    // `take`: another tab wants the note: keep everything, then step back. `saved`: another tab wrote it. `released`:
    // the tab this one asked has stepped back, so this one takes over.
    const stop = tabs.subscribe((message) => {
      if (!('note' in message) || message.note !== note) return
      if (message.t === 'take' && modeRef.current === 'edit') {
        void flush().then(() => {
          // Everything is kept; from here on this tab must not save over the one taking the note.
          steppingBack.current = true
          tabs.released(note)
          setMode('view')
          setNotice(`This note is being edited in another ${tabWord()} now, so it is read-only here.`)
        })
      } else if (message.t === 'saved' && modeRef.current === 'view') {
        void reload()
      } else if (message.t === 'saved' && modeRef.current === 'edit') {
        // Both tabs were editing it: this one steps back and shows what the other kept.
        steppingBack.current = true
        setMode('view')
        setNotice(`This note was also changed in another ${tabWord()}. It is read-only here, showing what the other ${tabWord()} kept.`)
        void reload()
      } else if (message.t === 'released' && taking.current) {
        taking.current = false
        void reload().then(() => {
          tabs.editing(note)
          steppingBack.current = false
          setMode('edit')
          setNotice(undefined)
        })
      }
    })
    const bye = (): void => tabs.editing(note, false)
    window.addEventListener('pagehide', bye)
    return () => {
      live = false
      stop()
      window.removeEventListener('pagehide', bye)
      tabs.editing(note, false)
    }
  }, [note, tabs, flush, reload])

  const editHere = (): void => {
    if (note === undefined) return
    taking.current = true
    tabs.take(note)
    // A tab that has closed meanwhile never answers: edit here after a moment anyway.
    setTimeout(() => {
      if (!taking.current) return
      taking.current = false
      void reload().then(() => {
        tabs.editing(note)
        steppingBack.current = false
        setMode('edit')
        setNotice(undefined)
      })
    }, 1500)
  }

  // The note's AI log, read from the library; a sample's lasts while it is open.
  useEffect(() => {
    setLog([])
    if (note === undefined) return
    let live = true
    loadLog(note).then(
      (items) => {
        if (!live) return
        logRef.current = items
        setLog(items)
        takeAssistants.current()
      },
      (error: unknown) => console.warn('shellnote: the AI log could not be read', error),
    )
    return () => {
      live = false
    }
  }, [note])
  const keepLog = useCallback(
    (items: LogItem[]): void => {
      logRef.current = items
      setLog(items)
      if (note !== undefined) saveLog(note, items).catch((error: unknown) => console.warn('shellnote: the AI log could not be kept', error))
    },
    [note],
  )
  // What assistants did to this note through the MCP server, read from the server's own log on this computer: only
  // in the desktop app, with the library kept in a folder, where a server can be.
  takeAssistants.current = (): void => {
    if (note === undefined || !inDesktopApp() || library.place?.() === undefined) return
    const [of, on] = [note, store]
    void assistantLog(of).then((kept) => {
      // The person may have opened another note meanwhile.
      if (noteRef.current !== of) return
      const next = withAssistants(logRef.current, kept, on.doc)
      if (next) keepLog(next)
    })
  }
  const host = useMemo<AiHost>(
    () => ({
      model: () => {
        const chosen = loadSettings()
        const key = savedKey()
        return modelFrom(chosen, key) ?? missing(chosen, key)!
      },
      openSettings: () => commands.tap('settings.open', { section: 'ai' }),
      logged: (entry, undo) => keepLog([...logRef.current, { entry, ...(undo ? { undo } : {}) }]),
      answered: (asked) => {
        setAnswer((now) => ({ n: (now?.n ?? 0) + 1, answer: asked }))
        showSideTab('output')
      },
      // What an assistant outside the app did is shown to the person, never to the app's own model: its words are another program's.
      recent: () => logRef.current.map((item) => item.entry).filter((entry) => entry.source !== 'mcp'),
      paid: () => loadSettings().provider === 'openrouter',
    }),
    [keepLog],
  )

  // The open note, at the commands' disposal while it is open (app control): its buttons and the agent reach it alike.
  // With two side by side, the one that has the keys.
  useEffect(() => (active ? commands.provide('note', { store }) : undefined), [store, active])
  // The library's other notes' pictures, for the agent to place in this one (note control, step 3).
  useEffect(() => (active ? commands.provide('pictures', libraryPictures(library, note)) : undefined), [library, note, active])

  useEffect(() => {
    if (import.meta.env.DEV && active) {
      window.__shellnote = {
        store,
        commands,
        programHost,
        updateHost,
        get doc() {
          return store.doc
        },
        get keptRev() {
          return kept.current
        },
        replay,
      }
    }
  }, [store, active])

  // The status line says how long ago the file was saved.
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(tick)
  }, [])

  const leave = async (): Promise<void> => {
    await flush()
    onHome(folder)
  }

  /** Save (file.save, file.saveAs): says where it went; a failure is thrown, its words ready for an alert or the agent. */
  const save = async (saveAs: boolean): Promise<string> => {
    try {
      // The layout settles on the next frame after a change (a frame's height, text pushed onto a new
      // page): saved before it, the file would miss it, and opening the file again would make a copy
      // of the note (found in testing on a busy laptop).
      await nextFrame()
      const current = store.doc
      const saved = await saveFile(await noteBytes(current, store.assets), current.title, fileRef.current?.handle, saveAs)
      if (!saved) return 'not saved: the file picker was closed'
      const next: FileState = { name: saved.name, rev: current.rev, savedAt: Date.now(), ...(saved.handle ? { handle: saved.handle } : {}) }
      fileRef.current = next
      setFile(next)
      setNow(Date.now())
      if (editing) await keepNow.current()
      return `saved to ${saved.name}`
    } catch (error) {
      throw new Error(`The note could not be saved. ${hintOf(error)}`, { cause: error })
    }
  }

  /** Open a file into the library (file.open), and show it; what it could not keep told as an alert to a person, in words to the agent. */
  const openFile = async (by: By): Promise<string> => {
    await flush()
    try {
      const imported = await importNote(library, folder)
      if (!imported) return 'not opened: the file picker was closed'
      tabs.libraryChanged()
      if (imported.told && by === 'person') window.alert(imported.told)
      onOpen(imported.id)
      return `opened the file as note ${imported.id}${imported.told ? `. ${imported.told}` : ''}`
    } catch (error) {
      throw new Error(`This file could not be opened. ${hintOf(error)}`, { cause: error })
    }
  }

  /** A copy of the open canvas as a `.canvas` file (file.saveCanvas), with what its cards show: says where it went, and what it could not keep. */
  const saveCanvas = async (by: By): Promise<string> => {
    if (!store.doc.canvas) throw new Error('Only a canvas is saved as a .canvas file. Any note is kept as a .shellnote file (file: save).')
    try {
      await nextFrame()
      const { name, bytes, left } = await canvasFile(store.doc, store.assets, library)
      const saved = await saveCopyAs(bytes, name)
      if (saved === undefined) return 'not saved: the file picker was closed'
      const told = leftOut(left)
      if (told && by === 'person') window.alert(`Saved to ${saved}. ${told}`)
      return `saved to ${saved}${told ? `. ${told}` : ''}`
    } catch (error) {
      throw new Error(`The canvas could not be saved. ${hintOf(error)}`, { cause: error })
    }
  }

  /** A new note (note.new) in a folder, this one's for its button, and show it. */
  const newNote = async (into: string | null, kind?: StartKind, layout?: Layout): Promise<NewNote> => {
    await flush()
    try {
      const entry = await library.newNote(into, undefined, kind, layout)
      tabs.libraryChanged()
      onOpen(entry.id)
      return { id: entry.id, title: entry.title }
    } catch (error) {
      throw new Error(`A new note could not be made. ${hintOf(error)}`, { cause: error })
    }
  }

  // This screen at the commands' disposal while it is open (app control): its buttons and the agent reach it alike.
  const zoomNow = useRef(zoom)
  zoomNow.current = zoom
  const fitNow = useRef(false)
  fitNow.current = fit && oneSheet(doc)
  const editingNow = useRef(editing)
  editingNow.current = editing
  /** The AI's last change still in its log, undone (ai.undo), as the log's Undo does. */
  const undoAi = (): string => {
    const items = logRef.current
    const index = items.findLastIndex((item) => item.undo !== undefined && !item.undone)
    if (index < 0) throw new Error('The AI has made no change to undo in this note.')
    if (!editing) throw new Error('This note is read-only here: it is being edited in another window.')
    const item = items[index]!
    if (!undoEdit(store, item.undo!)) throw new Error(CHANGED_SINCE)
    keepLog(items.map((it, i) => (i === index ? { ...it, undone: true } : it)))
    return `undone: the AI's change "${item.entry.instruction}"`
  }
  /** Edit here instead (note.editHere): the other window keeps its work and steps back. */
  const takeOver = (): string => {
    if (note === undefined) return 'a sample note is edited here already'
    if (modeRef.current === 'edit') return 'this window edits the note already'
    if (modeRef.current === 'checking') throw new Error('The note is still asking the other windows whether one edits it: try again in a moment.')
    editHere()
    return 'taking over: the other window keeps its work and becomes read-only; the note is editable here in a moment (look)'
  }
  // A ref, given anew with each draw: the commands below are provided once, and reach this draw's functions through it.
  const own = useRef({ save, saveCanvas, openFile, newNote, leave, rename: (title: string): void => void title, undoAi, takeOver })
  own.current = { save, saveCanvas, openFile, newNote, leave, rename: (title: string) => rename(title), undoAi, takeOver }
  useEffect(
    () =>
      active
        ? commands.provide('workspace', {
            zoom: () => zoomNow.current,
            setZoom,
            // Drawn at once, so that the zoom it works out is there to be said.
            fit: () => flushSync(() => setFit(true)),
            fitting: () => fitNow.current,
            close: () => own.current.leave(),
            save: (as) => own.current.save(as),
            openFile: (by) => own.current.openFile(by),
            saveCanvas: (by) => own.current.saveCanvas(by),
            newNote: (into, kind, layout) => own.current.newNote(into, kind, layout),
            rename: (title) => own.current.rename(title),
            editing: () => editingNow.current,
            entry: () => note,
            ready: () => modeRef.current !== 'checking',
            undoAi: () => own.current.undoAi(),
            editHere: () => own.current.takeOver(),
            print: () => {
              setPrinting(true)
              if (store.doc.kind !== 'board') return 'the print window opens: print the note, or save it as a PDF'
              // A board prints by its areas, each on a page of its own: those chosen, else every one; with none, whole.
              const sheets = boardSheets(store.doc, store.selectionKind === 'objects' ? store.selection.blocks : [])
              const areas = sheets.filter((sheet) => sheet.area !== undefined).length
              return areas === 0 ? 'the print window opens: the whole board on one page, to print or save as a PDF' : `the print window opens: ${areas === 1 ? 'one area' : `${areas} areas`} of the board, each on a page of its own, to print or save as a PDF`
            },
          })
        : undefined,
    // Given again once the other windows have answered, so a command waiting for this screen hears it is ready.
    [mode === 'checking', active],
  )

  // Ctrl+S saves (with Shift: to a new file), Ctrl+O opens, Ctrl+F finds in the note and Ctrl+H replaces; ⌘ on a Mac,
  // where ⌘H is the system's, and ⌥⌘F replaces.
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent): void => {
      // A key the text or a Select box has already used is theirs.
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey)) return
      if (event.metaKey && event.altKey && event.code === 'KeyF') {
        event.preventDefault()
        openFind(store, { replace: true })
      }
      if (event.altKey) return
      const key = event.key.toLowerCase()
      if ((key === 'f' || (key === 'h' && event.ctrlKey)) && !event.shiftKey) {
        event.preventDefault()
        openFind(store, { replace: key === 'h' })
      } else if (key === 's') {
        event.preventDefault()
        commands.press(event.shiftKey ? 'file.saveAs' : 'file.save')
      } else if (key === 'o' && !event.shiftKey) {
        event.preventDefault()
        commands.press('file.open')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, store])

  // The side panel's Output: the latest answer over the AI log.
  // Made again only when an answer or the log changes, not with each key typed.
  const parts = useMemo(
    () => ({
      answers: (
        <>
          {answer ? <AskPanel key={answer.n} answer={answer.answer} store={store} onClose={() => setAnswer(undefined)} /> : null}
          <LogPanel items={log} store={store} onUndone={(index) => keepLog(log.map((item, i) => (i === index ? { ...item, undone: true } : item)))} />
        </>
      ),
      host,
    }),
    [answer, log, store, keepLog, host],
  )
  // The screen round the note draws the tool bar and the panel beside the notes for the note that has the keys: it is
  // told how this one is, as that changes (never with each key typed).
  const told = useRef(onState)
  told.current = onState
  const kind = doc.kind ?? 'mixed'
  useEffect(() => told.current({ mode, store, key: session.key, parts, title: doc.title, kind }), [mode, store, session.key, parts, doc.title, kind])
  // The note's pages, made once a note, zoom and look: the page view follows the note itself, key by key (with a store,
  // PageView shows the store's own note), so nothing round it is drawn again for each key.
  // A text note's title line, at the top of its first page: its folder, and when it was last edited.
  const heading = doc.kind === 'text' ? `${placeName ?? 'Library'} · edited ${ago(editedAt.current, now)}` : undefined
  const edited = useMemo(
    () => (editing ? <PageView key={session.key} doc={store.doc} zoom={zoom} onZoom={setZoom} fit={fit} onFit={setShownZoom} store={store} heading={heading} active={active} /> : null),
    [editing, session.key, store, zoom, setZoom, fit, heading, active],
  )
  const shownPages = (
    <>
      {edited ?? <PageView doc={doc} zoom={zoom} onZoom={setZoom} fit={fit} onFit={setShownZoom} assets={store.assets.snapshot()} heading={heading} />}
    </>
  )

  // Opened to be written in, once its pages are drawn: the caret goes back to where it was left.
  const drawn = editing && places.area !== null
  const hasKeys = useRef(active)
  hasKeys.current = active
  useEffect(() => (drawn && note !== undefined ? followCaret(store, hasKeys.current) : undefined), [drawn, note, store])

  const rename = (title: string): void => {
    // `key`: keys typed in quick succession make one undo step.
    if (editing && title !== store.doc.title) store.apply([{ op: 'update', id: store.doc.id, set: { title } }], { key: `title:${store.doc.id}` })
  }
  const status = statusOf(doc, file, note === undefined, now, openedAt)
  // Kept in a folder, the note is a file as it stands; Save then puts a copy elsewhere.
  const place = note === undefined ? undefined : library.place?.()
  const keptWords = place !== undefined ? IN_FOLDER : status.kept
  const keptWhere = note === undefined ? 'Not kept' : place !== undefined ? 'Kept in your folder' : inDesktopApp() ? 'Kept on this computer' : 'Kept in this browser'
  // The words of the note, shown a moment after the typing, never with each key; each change counted by the blocks it
  // changed (counts.ts), so that the status line does not walk every block of a big note again.
  useEffect(() => {
    let seen = store.doc
    return store.subscribe((change) => {
      countChange(seen, change.doc, change.changed)
      seen = change.doc
    })
  }, [store])
  const settled = useDeferredValue(doc)
  const { words, steps } = countsOf(settled)
  const pages = doc.pages.length
  // A note of one long page: one endless sheet.
  const long = longPageOf(doc)
  const end = useSyncExternalStore(tabsEnd.subscribe, tabsEnd.snapshot)
  const full = useSyncExternalStore(workspace.subscribe, workspace.snapshot).layout.full === 'notes'
  // Why the note is read-only here, or a problem keeping it: under the tabs and the tool bar.
  const noticeBar =
    notice || problem ? (
      <div className="notice" data-tone={problem ? 'error' : 'info'} role={problem ? 'alert' : 'status'}>
        <TriangleAlert size={16} aria-hidden />
        <span>{problem ?? notice}</span>
        {!editing && mode === 'view' ? (
          <button type="button" className="button" data-command="note.editHere" onClick={() => commands.tap('note.editHere')}>
            Edit here instead
          </button>
        ) : null}
      </div>
    ) : null
  const statusLine = (
    <footer className="sh-status">
      <span className={`file-status${status.changed ? '' : ' sh-good'}`} role="status" data-kept-rev={keptRev} data-unsaved={status.changed ? '' : undefined} data-late={status.late ? '' : undefined} title={keptWords}>
        {status.changed ? <CircleAlert size={13} aria-hidden /> : <Check size={13} aria-hidden />}
        {status.text}
      </span>
      <button type="button" aria-label={keptWhere} title={`${keptWhere}. ${keptWords}`} data-command="settings.open" onClick={() => commands.tap('settings.open')}>
        {place !== undefined ? <CloudCheck size={14} aria-hidden /> : <HardDrive size={14} aria-hidden />}
      </button>
      <span className="sh-grow" />
      <span className="sh-kind" title="Kind and pages">
        {doc.canvas ? 'Canvas' : KIND_WORDS[doc.kind ?? 'mixed']}
        {long ? (long.wide ? ' · endless every way' : ' · endless down') : doc.view === 'seamless' ? (doc.kind === 'sketch' ? ' · growing sheet' : ' · no page breaks') : ''}
      </span>
      {doc.kind === 'sketch' ? <span title="Paper">{PAPER_WORDS[doc.page[doc.pages[0]!]?.bg ?? 'blank']}</span> : null}
      {doc.kind === 'board' ? (
        <span>
          {steps} {doc.canvas ? (steps === 1 ? 'card' : 'cards') : steps === 1 ? 'step' : 'steps'}
        </span>
      ) : long ? null : (
        // An endless sheet has no pages to count until it is printed.
        <span>
          {pages} {pages === 1 ? 'page' : 'pages'}
        </span>
      )}
      <span>
        {words} {words === 1 ? 'word' : 'words'}
      </span>
      <BarMenu label="Zoom" title="Zoom (Ctrl and the wheel, too)" className="sh-zoom" button={`${Math.round(zoom * 100)}%`}>
        {(close) =>
          (
            [
              ['in', 'Zoom in', 'Zoom in'],
              ['out', 'Zoom out', 'Zoom out'],
              ['actual', 'Actual size', 'Actual size, 100%'],
              // A board: all of it in view. One sheet: as wide as the window, marked while it is so.
              ...(doc.kind === 'board' ? ([['fit', doc.canvas ? 'The whole canvas' : 'The whole board', doc.canvas ? 'The whole canvas' : 'The whole board']] as const) : oneSheet(doc) ? ([['fit', 'Fit width', 'Fit width']] as const) : []),
            ] as const
          ).map(([step, label, words]) => (
            <MenuItem
              key={step}
              label={label}
              {...(label === 'Fit width' ? { checked: fit, title: 'The sheet as wide as the window, as the window changes' } : {})}
              command="screen.zoom"
              onChoose={() => {
                close()
                commands.press('screen.zoom', { step })
              }}
            >
              {words}
            </MenuItem>
          ))
        }
      </BarMenu>
    </footer>
  )

  return (
    <>
      {places.area ? createPortal(shownPages, places.area) : null}
      {places.area ? createPortal(<Find store={store} editable={editing} />, places.area) : null}
      {places.notice && noticeBar ? createPortal(noticeBar, places.notice) : null}
      {active && places.status ? createPortal(statusLine, places.status) : null}
      {active && end
        ? createPortal(
            <>
              <BarMenu label="This note" title="This note" button={<Ellipsis size={18} aria-hidden />}>
                {(close) => (
                  <NoteMenu
                    store={store}
                    close={close}
                    editing={editing}
                    after={
                      editing ? (
                        <>
                          <MenuItem
                            label="AI log"
                            title="The AI log: every request on this note, with Undo"
                            command="output.answers"
                            onChoose={() => {
                              close()
                              commands.tap('output.answers')
                            }}
                          >
                            <ScrollText size={18} aria-hidden />
                            What the AI changed
                          </MenuItem>
                          <hr />
                          <MenuItem
                            label={full ? 'Leave full view' : 'Full view: the notes alone'}
                            title={full ? 'Leave full view (Esc)' : 'Full view: the notes alone, the panels beside them out of sight'}
                            checked={full}
                            kind="checkbox"
                            command="panel.full"
                            onChoose={() => {
                              close()
                              commands.tap('panel.full', full ? { on: false } : { pane: 'notes' })
                            }}
                          >
                            <Maximize2 size={18} aria-hidden />
                            The notes alone
                          </MenuItem>
                        </>
                      ) : null
                    }
                  >
                    <MenuItem
                      label="Find in this note"
                      command="note.find"
                      onChoose={() => {
                        close()
                        commands.tap('note.find')
                      }}
                    >
                      <Search size={18} aria-hidden />
                      Find in this note
                      <kbd>Ctrl+F</kbd>
                    </MenuItem>
                    <MenuItem
                      label="Save"
                      title={`${status.text}. Save the note to a .shellnote file, the copy that lasts. ${keptWords}`}
                      command="file.save"
                      onChoose={() => {
                        close()
                        commands.press('file.save')
                      }}
                    >
                      <FileDown size={18} aria-hidden />
                      Save a copy as a file
                      <kbd>Ctrl+S</kbd>
                    </MenuItem>
                    <MenuItem
                      label="Save as"
                      command="file.saveAs"
                      onChoose={() => {
                        close()
                        commands.press('file.saveAs')
                      }}
                    >
                      <FilePlus2 size={18} aria-hidden />
                      Save as a new file
                      <kbd>Ctrl+Shift+S</kbd>
                    </MenuItem>
                    {store.doc.canvas ? (
                      <MenuItem
                        label="Save as .canvas"
                        title="A copy in the open JSON Canvas format, which Obsidian and other programs open; with pictures, files or notes on it, a zip of them all"
                        command="file.saveCanvas"
                        onChoose={() => {
                          close()
                          commands.press('file.saveCanvas')
                        }}
                      >
                        <FileOutput size={18} aria-hidden />
                        Save as a .canvas file…
                      </MenuItem>
                    ) : null}
                    <MenuItem
                      label="Open file"
                      title="Open a .shellnote file into this folder, or a .canvas file with the files it shows"
                      command="file.open"
                      onChoose={() => {
                        close()
                        commands.press('file.open')
                      }}
                    >
                      <FolderOpen size={18} aria-hidden />
                      Open a file…
                      <kbd>Ctrl+O</kbd>
                    </MenuItem>
                  </NoteMenu>
                )}
              </BarMenu>
            </>,
            end,
          )
        : null}
      {editing && active ? <AiLayer key={session.key} store={store} host={host} enabled={editing} /> : null}
      {printing ? <PrintView doc={store.doc} assets={store.assets.snapshot()} onDone={printed} heading={heading} chosen={store.selectionKind === 'objects' ? store.selection.blocks : undefined} /> : null}
    </>
  )
}

/** After this long with changes not in a file, the status line asks for a save. */
const LATE = 10 * 60_000
const KEPT = inDesktopApp()
  ? 'Save puts a copy in a file.'
  : 'A browser can clear what it keeps: save a file for a copy that lasts.'
const NOT_KEPT = 'Save it to a file to keep it.'
const IN_FOLDER = 'Save puts a copy wherever you choose.'


/** How safe the note is: whether its changes are in a file, and since when. */
function statusOf(doc: Doc, file: FileState | undefined, sample: boolean, now: number, since: number): { text: string; changed: boolean; late: boolean; kept: string } {
  const changed = unsaved(doc, file)
  const text = file
    ? `${changed ? 'Changed since saved to' : 'Saved to'} ${file.name}, ${ago(file.savedAt, now)}`
    : sample
      ? 'Sample note, not kept'
      : changed
        ? 'Not saved to a file yet'
        : 'New note'
  return { text, changed, late: changed && now - (file?.savedAt ?? since) > LATE, kept: sample ? NOT_KEPT : KEPT }
}

/** How long ago, in words. */
function ago(time: number, now: number): string {
  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  return new Date(time).toLocaleDateString()
}
