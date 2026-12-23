// The notes on screen, one or two side by side, and the screen round them: the tab row's place, the tool bar where its
// person keeps it, the panel beside the notes, and the status line at their foot. Each note is a whole note of its own
// (Workspace.tsx), with its own scroll and zoom, kept in the library as it changes. The tool bar, the status line, the
// note's menu, the panel beside the notes and the keys work on the note that has the keys: the side last pressed on,
// whose header has a coloured line. Between two sides, a bar a drag moves (a double click puts it back in the middle,
// and the arrow keys move it too). In a narrow window one side shows at a time, its header holding a switch to the other.
// A note's tab, or its line in the library's column, dropped on the right half of the notes opens there.
import { BarStrip, commands, EditorArea, keysTo, MovableBar, NoteBar, workspace } from '@shellnote/editor'
import type { LibraryStore } from '@shellnote/library'
import { ArrowLeftRight, X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react'
import { KIND_ICON } from './library/kinds.js'
import type { Tabs } from './library/tabs.js'
import { NOTE_DRAG, pairScreen, tabsAt } from './shell/state.js'
import { openingMode, Workspace, type Session, type SidePlaces, type SideState } from './Workspace.js'

/** A note asked for on screen: its session once it is open, or why it could not be opened. */
export interface SideOpen {
  id: string
  session?: Session | undefined
  problem?: string | undefined
}

export interface SidesProps {
  library: LibraryStore
  tabs: Tabs
  /** One note, or two side by side, left then right. */
  sides: readonly SideOpen[]
  /** Back to the library, in a folder. */
  onHome: (folder: string | null) => void
  /** Show these notes: one, or two side by side. */
  show: (ids: readonly string[]) => void
}

/** Narrower than this, the notes' row shows one side at a time. */
const NARROW = 900
/** The least share of the row a side keeps as the bar between the two moves. */
const LEAST = 0.2
/** How far an arrow key moves the bar. */
const STEP = 0.05

/** A side's own elements: the whole side, pressed to take the keys; the place of its notice; its pages' area. */
interface SideElements {
  side: HTMLElement
  notice: HTMLElement
  area: HTMLElement
}

/** A note on screen, drawn again only when what it is given changes: not as the bar between two sides moves. */
const Side = memo(Workspace)

export function Sides({ library, tabs, sides, onHome, show }: SidesProps) {
  const ids = sides.map((side) => side.id)
  const paired = ids.length === 2
  const shownNow = ids.join(' ')
  const [active, setActive] = useState(ids[0]!)
  const [shown, setShown] = useState(shownNow)
  if (shown !== shownNow) {
    // A note new on screen has the keys; a side closed leaves them to the one that stays.
    const before = shown.split(' ')
    setShown(shownNow)
    setActive(ids.find((id) => !before.includes(id)) ?? (ids.includes(active) ? active : ids[0]!))
  }
  const [states, setStates] = useState<Readonly<Record<string, SideState>>>({})
  const [elements, setElements] = useState<Readonly<Record<string, SideElements | undefined>>>({})
  const [statusPlace, setStatusPlace] = useState<HTMLElement | null>(null)
  const [noticePlace, setNoticePlace] = useState<HTMLElement | null>(null)
  const [row, setRow] = useState<HTMLElement | null>(null)
  const [narrow, setNarrow] = useState(false)
  const [split, setSplit] = useState(0.5)
  // Where a note dragged over the notes would open: the right half, while it is over it.
  const [drop, setDrop] = useState<{ left: number; top: number; width: number; height: number }>()

  // Each side's own callbacks, made once for each note, so that a side is not drawn again for new ones.
  const now = useRef({ ids, active, elements, show, onHome })
  now.current = { ids, active, elements, show, onHome }
  const made = useRef(new Map<string, unknown>())
  const once = <T,>(key: string, make: () => T): T => {
    if (!made.current.has(key)) made.current.set(key, make())
    return made.current.get(key) as T
  }
  const reportFor = (id: string): ((state: SideState) => void) => once(`state:${id}`, () => (state: SideState) => setStates((all) => ({ ...all, [id]: state })))
  const elementsFor = (id: string): ((element: HTMLElement | null) => void) =>
    once(`ref:${id}`, () => (element: HTMLElement | null) => {
      const found = element ? { side: element, notice: element.querySelector<HTMLElement>(':scope > .sh-side-notice')!, area: element.querySelector<HTMLElement>(':scope > .pages-area')! } : undefined
      setElements((all) => (all[id]?.side === found?.side ? all : { ...all, [id]: found }))
    })
  /** The side showing this note closes; alone, the note closes and the library shows, in its folder. */
  const leaveFor = (id: string): ((folder: string | null) => void) =>
    once(`leave:${id}`, () => (folder: string | null) => {
      const { ids: on, show: showing, onHome: home } = now.current
      if (on.length === 2) showing(on.filter((one) => one !== id))
      else home(folder)
    })
  /** Another note opens in this note's place. */
  const openFor = (id: string): ((next: string) => void) =>
    once(`open:${id}`, () => (next: string) => {
      const { ids: on, show: showing } = now.current
      showing(on.length === 2 ? on.map((one) => (one === id ? next : one)) : [next])
    })
  const placesCache = useRef(new Map<string, SidePlaces>())
  const placesFor = (id: string, next: SidePlaces): SidePlaces => {
    const was = placesCache.current.get(id)
    if (was && was.area === next.area && was.notice === next.notice && was.status === next.status && was.active === next.active) return was
    placesCache.current.set(id, next)
    return next
  }

  /** The keys go to the side showing this note. */
  const activate = useCallback((id: string): void => {
    if (now.current.active === id || !now.current.ids.includes(id)) return
    now.current.active = id
    setActive(id)
  }, [])
  const close = useCallback((id: string): void => {
    const { ids: on, show: showing } = now.current
    if (on.includes(id) && on.length === 2) showing(on.filter((one) => one !== id))
  }, [])
  // A press anywhere on a side, or the focus coming into it, gives it the keys.
  useEffect(() => {
    if (!paired) return
    const stops = Object.entries(elements).flatMap(([id, found]) => {
      if (!found) return []
      const take = (): void => activate(id)
      found.side.addEventListener('pointerdown', take, true)
      found.side.addEventListener('focusin', take)
      return [
        () => {
          found.side.removeEventListener('pointerdown', take, true)
          found.side.removeEventListener('focusin', take)
        },
      ]
    })
    return () => {
      for (const stop of stops) stop()
    }
  }, [paired, elements, activate])
  // The editor last typed in on the side that takes the keys comes back, so that keys typed with no caret go there.
  const keysAt = useRef<string | undefined>(undefined)
  useEffect(() => {
    const to = elements[active]?.side
    if (!to || keysAt.current === active) return
    keysTo(to, keysAt.current === undefined ? undefined : elements[keysAt.current]?.side)
    keysAt.current = active
  }, [active, elements])
  // The pair, for the tab row and the commands.
  useEffect(() => {
    if (!paired) return
    pairScreen.set({ ids: [ids[0]!, ids[1]!], active, activate, close })
    return () => pairScreen.set(undefined)
    // `ids` is read through `shownNow`, its words.
  }, [paired, shownNow, active, activate, close])
  // A note's tab or line dropped on the right half of the notes opens there: beside the one shown, or in the place of the
  // note on the right.
  useEffect(() => {
    if (!row) return
    const carries = (event: DragEvent): boolean => event.dataTransfer?.types.includes(NOTE_DRAG) === true
    const half = (event: DragEvent): DOMRect | undefined => {
      const box = row.getBoundingClientRect()
      return event.clientX >= box.left + box.width / 2 ? box : undefined
    }
    const over = (event: DragEvent): void => {
      if (!carries(event)) return
      // A canvas takes the note as a card of its own (the editor's BoardView.tsx), all but at its right.
      if (event.defaultPrevented) return setDrop(undefined)
      const box = half(event)
      if (box) {
        event.preventDefault()
        event.dataTransfer!.dropEffect = 'link'
      }
      setDrop((was) => (!box ? undefined : was?.left === box.left + box.width / 2 && was.height === box.height ? was : { left: box.left + box.width / 2, top: box.top, width: box.width / 2, height: box.height }))
    }
    const gone = (event: DragEvent): void => {
      if (!(event.relatedTarget instanceof Node && row.contains(event.relatedTarget))) setDrop(undefined)
    }
    const dropped = (event: DragEvent): void => {
      setDrop(undefined)
      if (!carries(event) || event.defaultPrevented || !half(event)) return
      event.preventDefault()
      const id = event.dataTransfer!.getData(NOTE_DRAG)
      const { ids: on, show: showing } = now.current
      if (!id || on.includes(id)) return
      if (on.length === 2) showing([on[0]!, id])
      else commands.press('note.beside', { note: id })
    }
    const ended = (): void => setDrop(undefined)
    row.addEventListener('dragover', over)
    row.addEventListener('dragleave', gone)
    row.addEventListener('drop', dropped)
    window.addEventListener('dragend', ended)
    return () => {
      row.removeEventListener('dragover', over)
      row.removeEventListener('dragleave', gone)
      row.removeEventListener('drop', dropped)
      window.removeEventListener('dragend', ended)
    }
  }, [row])
  // Narrow, one side shows at a time.
  useEffect(() => {
    if (!row) return
    const measure = (): void => setNarrow(row.clientWidth < NARROW)
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(row)
    return () => resize.disconnect()
  }, [row])

  /** How a note on screen is: as it last said, or, until it has, as it opens (a sample is edited at once). */
  const stateOf = (side: SideOpen | undefined): (Omit<SideState, 'parts'> & Partial<Pick<SideState, 'parts'>>) | undefined => {
    if (!side?.session) return undefined
    const told = states[side.id]
    // What a note said in an earlier opening is not taken for this one's.
    if (told && told.key >= side.session.key) return told
    const { store, key } = side.session
    return { mode: openingMode(side.session), store, key, title: store.doc.title, kind: store.doc.kind ?? 'mixed' }
  }
  const sideOf = (id: string | undefined): SideOpen | undefined => sides.find((side) => side.id === id)
  const other = ids.find((id) => id !== active)
  const mine = stateOf(sideOf(active))
  const theirs = stateOf(sideOf(other))
  // The tool bar and the panel beside the notes are for the note that has the keys, while it is edited here; while it
  // is still being checked, or read-only, they stay with the other, so that nothing round the notes jumps.
  const chrome = mine?.mode === 'edit' ? mine : theirs?.mode === 'edit' ? theirs : undefined
  const tools = useSyncExternalStore(workspace.subscribe, workspace.snapshot).bars.tools
  const at = tools.at
  // Past the panel beside the notes, at the window's edge.
  const edge = 'edge' in tools && tools.edge === true
  const barStore = chrome?.store
  const barKey = chrome?.key
  // The tool bar, where its person keeps it: under the tabs, down a side, along the bottom, or floating. A key typed
  // redraws the rows inside it (they follow the note), never the bar.
  const toolsBar = useMemo(
    () =>
      barStore ? (
        <MovableBar key="tools" id="tools" label="tool bar">
          <NoteBar key={barKey} store={barStore} />
        </MovableBar>
      ) : null,
    [barStore, barKey],
  )

  /** The bar between two sides, moved by a drag. */
  const drag = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    const left = elements[ids[0]!]?.side
    const right = elements[ids[1]!]?.side
    if (!left || !right) return
    event.preventDefault()
    const bar = event.currentTarget
    bar.setPointerCapture(event.pointerId)
    const from = left.getBoundingClientRect().left
    const to = right.getBoundingClientRect().right
    const move = (e: globalThis.PointerEvent): void => setSplit(Math.min(1 - LEAST, Math.max(LEAST, (e.clientX - from) / (to - from))))
    const up = (): void => {
      bar.removeEventListener('pointermove', move)
      bar.removeEventListener('pointerup', up)
      bar.removeEventListener('pointercancel', up)
    }
    bar.addEventListener('pointermove', move)
    bar.addEventListener('pointerup', up)
    bar.addEventListener('pointercancel', up)
  }
  const nudge = (event: KeyboardEvent<HTMLDivElement>): void => {
    const by = event.key === 'ArrowLeft' ? -STEP : event.key === 'ArrowRight' ? STEP : 0
    if (by === 0 && event.key !== 'Home') return
    event.preventDefault()
    setSplit((was) => (by === 0 ? 0.5 : Math.min(1 - LEAST, Math.max(LEAST, was + by))))
  }

  const sideViews = sides.flatMap((side, i) => {
    const state = stateOf(side)
    const has = side.id === active
    const title = state?.title || 'Untitled'
    const Icon = KIND_ICON[state?.kind ?? 'mixed']
    const otherState = stateOf(sideOf(other))
    return [
      i === 1 && !narrow ? (
        <div
          key="split"
          className="sh-split"
          role="separator"
          aria-orientation="vertical"
          aria-label="Between the two notes"
          aria-valuemin={Math.round(LEAST * 100)}
          aria-valuemax={Math.round((1 - LEAST) * 100)}
          aria-valuenow={Math.round(split * 100)}
          tabIndex={0}
          title="Drag to give one note more room; a double click puts it back in the middle"
          onPointerDown={drag}
          onDoubleClick={() => setSplit(0.5)}
          onKeyDown={nudge}
        />
      ) : null,
      <div key={side.id} ref={elementsFor(side.id)} className="sh-side" data-note={side.id} data-active={paired && has ? '' : undefined} hidden={paired && narrow && !has} style={paired && !narrow ? { flexGrow: i === 0 ? split : 1 - split } : undefined}>
        {paired ? (
          <header className="sh-side-head" aria-label={`${title}, ${i === 0 ? 'on the left' : 'on the right'}`}>
            <Icon size={14} strokeWidth={1.75} aria-hidden />
            <span className="sh-side-title">{title}</span>
            {narrow && other !== undefined ? (
              <button type="button" className="sh-side-switch" title={`Show ${otherState?.title || 'Untitled'}, the other note side by side`} onClick={() => activate(other)}>
                <ArrowLeftRight size={14} aria-hidden />
                <span>{otherState?.title || 'Untitled'}</span>
              </button>
            ) : null}
            <button type="button" className="sh-side-x" aria-label={`Close ${title} on this side`} title="Close this side: the note is kept, in its tab" data-command="note.close" onClick={() => commands.press('note.close', { note: side.id })}>
              <X size={14} aria-hidden />
            </button>
          </header>
        ) : null}
        <div className="sh-side-notice" />
        <div className="pages-area">{side.session ? null : <div className="opening">{side.problem ? `This note could not be opened: ${side.problem}` : 'Opening the note…'}</div>}</div>
      </div>,
    ]
  })
  const notesRow = (
    <div className="sh-notes-row" ref={setRow} data-paired={paired ? '' : undefined}>
      {sideViews}
    </div>
  )

  return (
    <>
      <div className="app">
        <main className="main">
          {chrome && at === 'left' && edge ? (
            <BarStrip key="left" side="left" edge>
              {[toolsBar]}
            </BarStrip>
          ) : null}
          {chrome ? (
            <div className="main-middle">
              <EditorArea store={chrome.store} {...(chrome.parts ? { parts: chrome.parts } : {})}>
                <>
                  {at === 'left' && !edge ? <BarStrip side="left">{[toolsBar]}</BarStrip> : null}
                  <div className="sh-tabs-place" ref={tabsAt} />
                  {at === 'top' ? toolsBar : null}
                  <div className="sh-notice-place" ref={setNoticePlace} />
                  {notesRow}
                  {at === 'bottom' ? <BarStrip side="bottom">{[toolsBar]}</BarStrip> : null}
                  <div className="sh-status-place" ref={setStatusPlace} />
                  {at === 'right' && !edge ? <BarStrip side="right">{[toolsBar]}</BarStrip> : null}
                </>
              </EditorArea>
            </div>
          ) : (
            <div className="sh-notes-alone">
              <div className="sh-tabs-place" ref={tabsAt} />
              <div className="sh-notice-place" ref={setNoticePlace} />
              {notesRow}
              <div className="sh-status-place" ref={setStatusPlace} />
            </div>
          )}
          {chrome && at === 'right' && edge ? (
            <BarStrip key="right" side="right" edge>
              {[toolsBar]}
            </BarStrip>
          ) : null}
          {chrome && at === 'float' ? toolsBar : null}
        </main>
      </div>
      {drop ? <div className="sh-drop" style={drop} aria-hidden /> : null}
      {sides.map((side) =>
        side.session ? (
          <Side
            key={side.id}
            library={library}
            tabs={tabs}
            session={side.session}
            onHome={leaveFor(side.id)}
            onOpen={openFor(side.id)}
            places={placesFor(side.id, { area: elements[side.id]?.area ?? null, notice: paired ? (elements[side.id]?.notice ?? null) : noticePlace, status: statusPlace, active: side.id === active })}
            onState={reportFor(side.id)}
          />
        ) : null,
      )}
    </>
  )
}
