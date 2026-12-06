// The tab row: the Library first, then a tab for each open note, the one on screen with its title to rename in
// place, and Settings while it is open; a plus for a new note; and at its end whatever the note on screen puts there
// (its own menu). Only the note
// on screen is live: a press on another tab keeps this one and opens that one, as opening a note always did. With two
// notes side by side, the other one's tab shows it is on screen too, and a press on it gives it the keys. A right click
// on a tab, or a tab dragged onto the right half of the notes, opens its note beside the one shown. The
// tabs are each person's own, kept in their browser.
import type { NoteKind } from '@shellnote/core'
import { commands } from '@shellnote/editor'
import { Columns2, House, PanelLeft, PanelRight, Plus, Settings, SquarePen, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore, type DragEvent } from 'react'
import { Menu } from '../library/Dialog.js'
import { KIND_ICON } from '../library/kinds.js'
import { closeTab, keepSettingsTab, lastElsewhere, NOTE_DRAG, noteScreen, openNotes, openTab, pairScreen, settingsTab, tabsEnd, treeAt, treeShown } from './state.js'

const ICON = { size: 15, strokeWidth: 1.75, 'aria-hidden': true } as const

/** A note's kind, as its tab shows it: a text note, a sketch, or a mixed note (one of no kind, too). */
function KindIcon({ kind = 'mixed' }: { kind?: NoteKind | undefined }) {
  const Icon = KIND_ICON[kind]
  return <Icon {...ICON} />
}

/** The row's end, told to whichever screen puts its own menu there. */
const endPlace = (element: HTMLElement | null): void => {
  if (tabsEnd.value !== element) tabsEnd.set(element)
}

export function Tabs({ library, settings }: { library: boolean; settings: boolean }) {
  const open = useSyncExternalStore(openNotes.subscribe, openNotes.snapshot)
  const settingsOpen = useSyncExternalStore(settingsTab.subscribe, settingsTab.snapshot)
  const now = useSyncExternalStore(noteScreen.subscribe, noteScreen.snapshot)
  const tree = useSyncExternalStore(treeShown.subscribe, treeShown.snapshot)
  const side = useSyncExternalStore(treeAt.subscribe, treeAt.snapshot)
  const pair = useSyncExternalStore(pairScreen.subscribe, pairScreen.snapshot)
  // The other note of two side by side: its tab shows it is on screen too.
  const beside = pair?.ids.find((id) => id !== now?.id)
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; title: string }>()

  // The note on screen has its tab, under the title and with the kind it has now.
  useEffect(() => {
    if (now?.id !== undefined) openTab(now.id, now.title, now.kind)
  }, [now?.id, now?.title, now?.kind])

  /** A tab closed: the one on screen is kept first, then the next one shows, or the library. Of two side by side, its side closes. */
  const close = (id: string): void => {
    if (pairScreen.value?.ids.includes(id)) {
      closeTab(id)
      commands.press('note.close', { note: id })
      return
    }
    const next = closeTab(id)
    if (id !== now?.id) return
    if (next === undefined) commands.press('note.close')
    else commands.press('note.open', { note: next })
  }
  const rename = (title: string): void => void commands.do('note.rename', { name: title })
  /** Settings' tab closed: while Settings shows, back to the screen it was opened from. */
  const closeSettings = (): void => {
    keepSettingsTab(false)
    if (settings) location.hash = lastElsewhere()
  }
  // A sample note is on screen with no place in the library: it has a tab while it shows, and none after.
  const shown = now !== undefined && now.id === undefined ? [...open, { id: '', title: now.title, kind: now.kind }] : open
  const current = now === undefined ? undefined : (now.id ?? '')

  return (
    <header className="sh-tabs" data-tauri-drag-region="deep">
      {/* The library's column shown or hidden from here, one press each way. */}
      <button
        type="button"
        className="sh-b sh-tabs-tree"
        aria-label={tree ? 'Hide the library' : 'Show the library'}
        title={tree ? 'Hide the library column' : 'Show the library column: your folders and notes'}
        data-command="library.column"
        onClick={() => commands.tap('library.column', { side: tree ? 'hidden' : side })}
      >
        {side === 'right' ? <PanelRight {...ICON} /> : <PanelLeft {...ICON} />}
      </button>
      <div className="sh-tablist" role="tablist" aria-label="Open notes">
        <button type="button" role="tab" className="sh-tab" aria-selected={library} title="Library: your folders and notes" data-command="library.open" onClick={() => commands.press('library.open', now?.folder ? { folder: now.folder } : {})}>
          <House {...ICON} />
          <span>Library</span>
        </button>
        {shown.map((one) =>
          one.id === current ? (
            <div key={one.id} role="tab" className="sh-tab" aria-selected aria-label={one.title || 'Untitled'} data-command="note.open">
              <KindIcon kind={now!.kind} />
              <input
                className="sh-tab-title"
                aria-label="Title"
                data-command="note.rename"
                spellCheck={false}
                value={now!.title}
                readOnly={now!.mode !== 'edit'}
                onChange={(event) => rename(event.target.value)}
                onBlur={(event) => {
                  if (event.target.value.trim() === '') rename('Untitled')
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                }}
              />
              <button type="button" className="sh-tab-x" aria-label="Close this note" title="Close: the note is kept" data-command="note.close" onClick={() => close(one.id)}>
                <X size={13} aria-hidden />
              </button>
            </div>
          ) : (
            <div
              key={one.id}
              className="sh-tab"
              data-tab={one.id}
              data-beside={one.id === beside ? '' : undefined}
              onContextMenu={(event) => {
                event.preventDefault()
                setMenu({ x: event.clientX, y: event.clientY, id: one.id, title: one.title || 'Untitled' })
              }}
            >
              <button
                type="button"
                role="tab"
                className="sh-tab-open"
                aria-selected={false}
                title={one.id === beside ? `${one.title || 'Untitled'}, side by side: a click works on it` : one.title || 'Untitled'}
                data-command="note.open"
                draggable={now?.id !== undefined && one.id !== beside}
                onDragStart={(event: DragEvent) => {
                  event.dataTransfer.setData(NOTE_DRAG, one.id)
                  event.dataTransfer.effectAllowed = 'link'
                }}
                onClick={() => commands.press('note.open', { note: one.id })}
              >
                <KindIcon kind={one.kind} />
                <span>{one.title || 'Untitled'}</span>
              </button>
              <button type="button" className="sh-tab-x" aria-label={`Close the tab of ${one.title || 'Untitled'}`} title="Close this tab" onClick={() => close(one.id)}>
                <X size={13} aria-hidden />
              </button>
            </div>
          ),
        )}
        {settings ? (
          <div role="tab" className="sh-tab" aria-selected aria-label="Settings" data-tab="settings" data-command="settings.open">
            <Settings {...ICON} />
            <span>Settings</span>
            <button type="button" className="sh-tab-x" aria-label="Close Settings" title="Close Settings" onClick={closeSettings}>
              <X size={13} aria-hidden />
            </button>
          </div>
        ) : settingsOpen ? (
          <div className="sh-tab" data-tab="settings">
            <button type="button" role="tab" className="sh-tab-open" aria-selected={false} title="Settings" data-command="settings.open" onClick={() => commands.tap('settings.open')}>
              <Settings {...ICON} />
              <span>Settings</span>
            </button>
            <button type="button" className="sh-tab-x" aria-label="Close the tab of Settings" title="Close this tab" onClick={closeSettings}>
              <X size={13} aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
      <button type="button" className="sh-b sh-tabs-new" aria-label="New tab" title="A new note, in a new tab" data-command="note.new" onClick={() => commands.press('note.new', now?.folder ? { into: now.folder } : {})}>
        <Plus size={16} strokeWidth={1.75} aria-hidden />
      </button>
      <span className="sh-grow" data-tauri-drag-region />
      <div className="sh-tabs-end" ref={endPlace} />
      {menu ? (
        <Menu
          x={menu.x}
          y={menu.y}
          label={`Actions for ${menu.title}`}
          onClose={() => setMenu(undefined)}
          items={[
            { label: 'Open', icon: <SquarePen size={16} aria-hidden />, command: 'note.open', onSelect: () => commands.press('note.open', { note: menu.id }) },
            // Beside a note of the library on screen, never in place of one shown already.
            { label: 'Open beside', icon: <Columns2 size={16} aria-hidden />, command: 'note.beside', disabled: now?.id === undefined || menu.id === beside, onSelect: () => commands.press('note.beside', { note: menu.id }) },
            { label: 'Close the tab', icon: <X size={16} aria-hidden />, onSelect: () => close(menu.id) },
          ]}
        />
      ) : null}
    </header>
  )
}
