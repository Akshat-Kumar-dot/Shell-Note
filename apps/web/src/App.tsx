// The app: the rail of its places on every screen (shell/Rail.tsx), and beside it
// the library's home page first, then a note. The address says where:
// #/ is the top level, #/folder/<id> a folder, #/deleted Recently deleted,
// #/note/<id> a note (#/note/<id>/beside/<other>, two side by side), #/new a new note at the top level (#/new/<folder> in
// a folder), and #/settings/<section> Settings, as a tab of its own. ?sample=mixed, physics, long, parts or endless opens a sample note, which is never
// kept; ?record=strokes the stroke recorder (record/Recorder.tsx); ?endless and
// ?endless=off turn the endless sheet's switch on and off (library/endless.ts). On start,
// the note storage version 1 kept moves into the library once, safely, what a page left of a note as it went goes into it
// (library/unkept.ts), items
// past their 30 days in Recently deleted go, and the pen profile is read
// (library/penProfile.ts). In the desktop app the library may be a folder the
// person chose (library/chosen.ts): then what another device writes into it
// shows on the screens as it arrives.
import { SETTINGS_SECTIONS, type SettingsSection, type StartKind } from '@shellnote/core'
import { appLook, commands, type Start } from '@shellnote/editor'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Home } from './library/Home.js'
import { library } from './library/chosen.js'
import { libraryNotes } from './library/notes.js'
import { loadPenProfile } from './library/penProfile.js'
import { Tabs } from './library/tabs.js'
import { whenLeft } from './library/unkept.js'
import { Recorder } from './record/Recorder.js'
import { SettingsNav } from './settings/SettingsNav.js'
import { SettingsScreen } from './settings/SettingsScreen.js'
import { sampleDoc } from './samples.js'
import { Rail } from './shell/Rail.js'
import { CommandBox } from './shell/CommandBox.js'
import { BoardChoice, PaperChoice } from './shell/PaperChoice.js'
import { SearchColumn } from './shell/SearchColumn.js'
import { columnMode, commandBox, keepSettingsTab, lastSection, notesHash, openSearch, rememberElsewhere, rememberSection, rememberShown, shownLast, tabsPlace } from './shell/state.js'
import { Tabs as TabRow } from './shell/Tabs.js'
import { Tree } from './shell/Tree.js'
import { UpdateNotice } from './shell/UpdateNotice.js'
import { askToKeep } from './storage/cache.js'
import { Sides, type SideOpen } from './Sides.js'
import { sessionFor, type Session } from './Workspace.js'

export { library }
const tabs = new Tabs()

type Route = { to: 'home'; folder: string | null } | { to: 'bin' } | { to: 'note'; id: string; beside?: string } | { to: 'new'; folder: string | null } | { to: 'settings'; section: SettingsSection }

/** Where the address points. */
function route(hash = location.hash): Route {
  const [kind, id, word, other] = hash.replace(/^#\/?/u, '').split('/')
  if (kind === 'note' && id) return word === 'beside' && other && other !== id ? { to: 'note', id, beside: other } : { to: 'note', id }
  if (kind === 'folder' && id) return { to: 'home', folder: id }
  if (kind === 'deleted') return { to: 'bin' }
  if (kind === 'new') return { to: 'new', folder: id || null }
  if (kind === 'settings') return { to: 'settings', section: SETTINGS_SECTIONS.includes(id as SettingsSection) ? (id as SettingsSection) : lastSection() }
  return { to: 'home', folder: null }
}

/** Where the app is, as the app-state map says it. */
function whereLine(at: Route, sample: boolean, recording: boolean): string {
  if (recording) return 'screen: the stroke recorder'
  if (sample) return 'screen: a sample note, not kept'
  if (at.to === 'note') return at.beside === undefined ? `screen: note ${at.id}` : `screen: notes ${at.id} and ${at.beside}, side by side`
  if (at.to === 'bin') return 'screen: Recently deleted'
  if (at.to === 'new') return 'screen: a new note'
  if (at.to === 'settings') return `screen: Settings, ${at.section}`
  return at.folder === null ? 'screen: the library, at the top' : `screen: the library, folder ${at.folder}`
}

/** Go to a place in the app, leaving a sample's address behind. */
function go(hash: string): void {
  if (location.search) location.assign(`${location.pathname}${hash}`)
  else location.hash = hash
}

let starting: Promise<string | undefined> | undefined

/** Once per page load: move the old note into the library, let go of items past their time, and ask the browser to keep what it stores. Resolves to a problem to show, if any. */
function startOnce(): Promise<string | undefined> {
  starting ??= (async () => {
    let problem: string | undefined
    // Where the library is kept, before anything is read from it.
    await library.start()
    // What changes in the library's folder from outside the app reaches the screens as another tab's changes do.
    library.watch((change) => {
      if (change.library) tabs.told({ t: 'library', from: 'folder' })
      for (const note of change.notes) tabs.kept(note)
    })
    try {
      await library.app.migrate(Date.now())
    } catch (error) {
      problem = (error as Error).message
    }
    await library.takeInAll()
    // Another tab that closes while this one is open: what it left goes into its note too, and shows wherever the note
    // does. One that was only hidden keeps it itself, well within this wait.
    whenLeft((note) => {
      setTimeout(() => {
        if (tabs.editedElsewhere().has(note)) return
        void library.takeIn(note).then((changed) => {
          if (!changed) return
          tabs.saved(note)
          tabs.told({ t: 'saved', from: 'left', note })
        })
      }, 1000)
    })
    try {
      await library.purgeExpired(Date.now())
    } catch (error) {
      console.warn('shellnote: Recently deleted could not be tidied', error)
    }
    await loadPenProfile(library)
    void askToKeep()
    return problem ?? library.problem()
  })()
  return starting
}

export function App() {
  const sample = useMemo(() => sampleDoc(location.search), [])
  const recording = useMemo(() => new URLSearchParams(location.search).get('record') === 'strokes', [])
  const [where, setWhere] = useState(route)
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState<string>()
  // A new note's paper, or which board it is, asked as a person makes one (note.new): the kind asked about while the question shows, and
  // where its answer goes. A question still open when another comes is answered with no note.
  const [startFor, setStartFor] = useState<{ kind: StartKind | undefined }>()
  const startAnswer = useRef<((start: Start | undefined) => void) | undefined>(undefined)
  const askStart = useCallback(
    (kind: StartKind | undefined): Promise<Start | undefined> =>
      new Promise((answer) => {
        startAnswer.current?.(undefined)
        startAnswer.current = answer
        setStartFor({ kind })
      }),
    [],
  )
  const startChosen = (start: Start | undefined): void => {
    const answer = startAnswer.current
    startAnswer.current = undefined
    setStartFor(undefined)
    answer?.(start)
  }
  // The screen shown: the one the address names, but a note is first made ready, the screen before it staying as it is
  // until then, so that nothing is taken down only to be drawn again; a slow one, after a moment, says it is opening.
  const ids = useMemo(() => (where.to === 'note' && ready && !sample ? idsOf(where) : []), [where, ready, sample])
  const [screen, setScreen] = useState(where)
  const onScreen = useMemo(() => (screen.to === 'note' ? idsOf(screen) : []), [screen])
  const opened = useOpenNotes(ids, onScreen)
  const waiting = where.to === 'note' && ready && !ids.some((id) => opened.has(id))
  if (screen !== where && !waiting) setScreen(where)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setScreen(where), SLOW)
    return () => clearTimeout(timer)
  }, [waiting, where])

  useEffect(() => {
    const onHash = (): void => setWhere(route())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  // The desktop app has no address to type: it starts again on the note it was last on, its tab still open.
  useEffect(() => {
    const last = location.hash === '' && location.search === '' ? shownLast() : undefined
    if (last !== undefined) location.replace(`#/note/${last}`)
  }, [])
  useEffect(() => {
    if (where.to === 'note') rememberShown(where.beside === undefined ? where.id : `${where.id}/beside/${where.beside}`)
    else if (where.to !== 'new' && where.to !== 'settings') rememberShown(undefined)
    // Settings has its tab while it shows, and keeps it until it is closed; its close goes back to the screen before.
    if (where.to === 'settings') {
      keepSettingsTab(true)
      rememberSection(where.section)
    } else rememberElsewhere(location.hash)
  }, [where])
  const look = useSyncExternalStore(appLook.subscribe, appLook.snapshot)
  const boxOpen = useSyncExternalStore(commandBox.subscribe, commandBox.snapshot)
  const column = useSyncExternalStore(columnMode.subscribe, columnMode.snapshot)
  // Ctrl+P, the command box (the browser's printing key: a note prints from its menu); Ctrl+Shift+F, search in every
  // note. ⌘ on a Mac.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 'p' && !event.shiftKey) {
        event.preventDefault()
        commandBox.set(!commandBox.value)
      } else if (key === 'f' && event.shiftKey) {
        event.preventDefault()
        openSearch()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The library's notes, for a canvas's cards that show them, and for a line that names one.
  useEffect(() => commands.provide('notes', libraryNotes(library, tabs)), [])

  // The app at the commands' disposal on every screen (app control): where it is, and the way elsewhere.
  useEffect(() => commands.provide('app', { where: () => whereLine(route(), sample !== undefined, recording), go, askStart, reloads: () => location.search !== '' }), [sample, recording, askStart])

  useEffect(() => {
    let live = true
    void startOnce().then((found) => {
      if (!live) return
      setProblem(found)
      setReady(true)
    })
    return () => {
      live = false
    }
  }, [])

  // The stroke recorder is a page of its own, outside the shell.
  if (recording) return <Recorder />
  const shown = (): ReactNode => {
    if (sample) return <SampleNote key="sample" doc={sample} />
    // Settings needs no library: it shows at once.
    if (screen.to === 'settings') return <SettingsScreen section={screen.section} />
    if (!ready) return <div className="opening">Opening your library…</div>
    switch (screen.to) {
      case 'home':
        return <Home key={`folder:${screen.folder}`} store={library} tabs={tabs} place={{ folder: screen.folder }} {...(problem ? { problem } : {})} onOpen={(id) => go(`#/note/${id}`)} />
      case 'bin':
        return <Home key="bin" store={library} tabs={tabs} place="bin" {...(problem ? { problem } : {})} onOpen={(id) => go(`#/note/${id}`)} />
      case 'new':
        return <NewNote folder={screen.folder} />
      case 'note':
        return <NotesScreen ids={onScreen} opened={opened} />
      default:
        return null
    }
  }
  // Where the tab row goes: over the note alone while one is on screen (its column's top), else over the whole screen.
  const place = useSyncExternalStore(tabsPlace.subscribe, tabsPlace.snapshot)
  // The shell: the rail of the app's places, the library's tree, then the tabs over the screen the address names.
  const at = sample ? 'other' : screen.to === 'settings' ? 'settings' : !ready ? 'other' : screen.to === 'home' ? 'library' : screen.to === 'bin' ? 'bin' : 'other'
  // The row is drawn once, in an element of its own that moves from one place to the other: its tabs are never made anew.
  const [rowHost] = useState(() => Object.assign(document.createElement('div'), { className: 'sh-tabs-host' }))
  const rowOver = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const to = place ?? rowOver.current
    if (to && rowHost.parentElement !== to) to.append(rowHost)
  })
  return (
    <div className="shell" data-look={look}>
      <Rail store={library} screen={at} />
      {/* Drawn from the start, so nothing beside it moves when the library has started (a sample note shows first). In Settings, its sections take the column's place. */}
      {at === 'settings' && screen.to === 'settings' ? <SettingsNav section={screen.section} /> : column === 'search' ? <SearchColumn /> : <Tree store={library} tabs={tabs} bin={at === 'bin'} ready={ready} />}
      <section className="shell-main">
        <div className="sh-tabs-over" ref={rowOver} />
        {createPortal(<TabRow library={at === 'library' || at === 'bin'} settings={at === 'settings'} />, rowHost)}
        <div className="shell-screen">{shown()}</div>
      </section>
      {boxOpen ? <CommandBox store={library} /> : null}
      {startFor?.kind === 'board' ? <BoardChoice onChoose={startChosen} /> : startFor ? <PaperChoice kind={startFor.kind} onChoose={(layout) => startChosen(layout && { kind: startFor.kind, layout })} /> : null}
      <UpdateNotice />
    </div>
  )
}

/** Make a new note, then open it in place of this address, so Back does not make another. */
function NewNote({ folder }: { folder: string | null }) {
  const started = useRef(false)
  const [problem, setProblem] = useState<string>()
  useEffect(() => {
    // React may run this twice while developing; one note is made.
    if (started.current) return
    started.current = true
    library.newNote(folder).then(
      (entry) => {
        tabs.libraryChanged()
        location.replace(`#/note/${entry.id}`)
      },
      (error: unknown) => setProblem((error as Error).message),
    )
  }, [folder])
  return <div className="opening">{problem ? `A new note could not be made: ${problem}` : 'Making a new note…'}</div>
}

/** How long a note may take to open before the screen says so, in milliseconds. */
const SLOW = 600

/** The notes an address names, left then right. */
const idsOf = (at: Extract<Route, { to: 'note' }>): readonly string[] => (at.beside === undefined ? [at.id] : [at.id, at.beside])

/** The notes wanted on screen, each opened once, as it comes; those still on screen are kept until they leave it. */
function useOpenNotes(ids: readonly string[], onScreen: readonly string[]): ReadonlyMap<string, Session | string> {
  const [opened, setOpened] = useState<ReadonlyMap<string, Session | string>>(() => new Map())
  const asked = useRef(new Set<string>())
  useEffect(() => {
    // A note no longer on screen is let go: opened again later, it is read afresh.
    for (const id of [...asked.current]) {
      if (ids.includes(id) || onScreen.includes(id)) continue
      asked.current.delete(id)
      setOpened((now) => {
        const next = new Map(now)
        next.delete(id)
        return next
      })
    }
    for (const id of ids) {
      if (asked.current.has(id)) continue
      asked.current.add(id)
      library
        .open(id)
        .then((found) => sessionFor(found.doc, found.assets, { note: id, folder: found.entry.folder, file: found.file, free: tabs.free(id) }))
        .then(
          (made) => asked.current.has(id) && setOpened((now) => new Map(now).set(id, made)),
          (error: unknown) => asked.current.has(id) && setOpened((now) => new Map(now).set(id, (error as Error).message)),
        )
    }
  }, [ids, onScreen])
  return opened
}

/** The notes on screen, one or two side by side. */
function NotesScreen({ ids, opened }: { ids: readonly string[]; opened: ReadonlyMap<string, Session | string> }) {
  const first = opened.get(ids[0]!)
  if (typeof first === 'string' && ids.length === 1) {
    return (
      <div className="opening">
        <p>
          This note could not be opened: {first} <a href="#/">Back to Notes</a>
        </p>
      </div>
    )
  }
  // Until the notes first asked for are open, the screen waits; a note opened beside later opens in its own side.
  if (!ids.some((id) => opened.has(id))) return <div className="opening">Opening the note…</div>
  const sides = ids.map((id): SideOpen => {
    const one = opened.get(id)
    return typeof one === 'string' ? { id, problem: one } : { id, session: one }
  })
  return <Sides library={library} tabs={tabs} sides={sides} onHome={(folder) => go(folder === null ? '#/' : `#/folder/${folder}`)} show={(next) => go(notesHash(next))} />
}

/** A sample note, opened from the address and never kept. */
function SampleNote({ doc }: { doc: Parameters<typeof sessionFor>[0] }) {
  const [session, setSession] = useState<Session>()
  useEffect(() => {
    let live = true
    void sessionFor(doc, new Map(), { note: undefined, folder: null, file: undefined }).then((made) => live && setSession(made))
    return () => {
      live = false
    }
  }, [doc])
  if (!session) return <div className="opening">Opening the sample…</div>
  return <Sides library={library} tabs={tabs} sides={[{ id: 'sample', session }]} onHome={() => go('#/')} show={(next) => go(notesHash(next))} />
}
