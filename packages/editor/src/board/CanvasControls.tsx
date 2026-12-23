// A canvas's own buttons, over it: at its foot what can be put on it, each pressed to put one in the middle of the view,
// or dragged to where it goes (only its icon follows the pointer); at its right how it is looked at (its settings, the
// zoom, all of it in view), undo and redo, and what its presses and keys do. Each runs its command, and none takes the
// focus.
import { CircleHelp, FileImage, FileText, Maximize, Minus, Plus, RotateCcw, Settings2, Square, type LucideIcon } from 'lucide-react'
import { useRef, useState, useSyncExternalStore, type PointerEvent } from 'react'
import { BarMenu, keepFocus, MenuItem } from '../BarMenu.js'
import { RedoButton, UndoButton } from '../BarParts.js'
import { commands } from '../commands/index.js'
import { boardPoints, canvasDots } from '../layout/custom.js'
import type { EditorStore } from '../store.js'

const ICON = 18
/** How far a pointer travels, in screen pixels, before a press becomes a drag. */
const SLOP = 4

/** What can be put on a canvas from its foot. */
export type Placed = 'card' | 'note' | 'file'

/** Each with its name, what it does, its icon and its command; a file is the person's own to choose, so it has none. */
const PLACED: readonly (readonly [Placed, string, string, LucideIcon, string | undefined])[] = [
  ['card', 'Card', 'A card of words: press to add one, or drag it to where it goes', Square, 'board.add'],
  ['note', 'Note', 'A note of the library, shown as it is now: press to choose one, or drag it to where it goes', FileText, 'board.note'],
  ['file', 'Picture or file', 'A picture, a PDF or any other file of this computer: press to choose, or drag it to where it goes', FileImage, undefined],
]

export function CanvasControls({ store, onPlace }: { store: EditorStore; onPlace: (what: Placed, at?: { clientX: number; clientY: number }) => void }) {
  return (
    <>
      <div className="nw-canvas-side" role="toolbar" aria-label="The canvas">
        <span className="nw-canvas-group">
          <CanvasSettings />
        </span>
        <span className="nw-canvas-group">
          <ZoomButton label="Zoom in" icon={Plus} step="in" />
          <ZoomButton label="Actual size" icon={RotateCcw} step="actual" />
          <ZoomButton label="The whole canvas" icon={Maximize} step="fit" />
          <ZoomButton label="Zoom out" icon={Minus} step="out" />
        </span>
        <span className="nw-canvas-group">
          <UndoButton store={store} />
          <RedoButton store={store} />
        </span>
        <span className="nw-canvas-group">
          <Help />
        </span>
      </div>
      <div className="nw-canvas-dock" role="toolbar" aria-label="Add to the canvas">
        {PLACED.map(([what, label, title, Icon, command]) => (
          <Carried key={what} label={label} title={title} icon={Icon} command={command} onPlace={(at) => onPlace(what, at)} />
        ))}
      </div>
    </>
  )
}

function ZoomButton({ label, icon: Icon, step }: { label: string; icon: LucideIcon; step: 'in' | 'out' | 'actual' | 'fit' }) {
  return (
    <button type="button" className="sh-b" aria-label={label} title={label} data-command="screen.zoom" onMouseDown={keepFocus} onClick={() => commands.press('screen.zoom', { step })}>
      <Icon size={ICON} aria-hidden />
    </button>
  )
}

/** The canvas's own switches: the dots cards keep to, and the points arrows are drawn from. */
function CanvasSettings() {
  const dots = useSyncExternalStore(canvasDots.subscribe, canvasDots.snapshot)
  const points = useSyncExternalStore(boardPoints.subscribe, boardPoints.snapshot)
  return (
    <BarMenu label="Canvas settings" button={<Settings2 size={ICON} aria-hidden />}>
      {(close) => (
        <>
          <MenuItem
            kind="checkbox"
            checked={dots}
            command="settings.dots"
            onChoose={() => {
              commands.press('settings.dots', { on: !dots })
              close()
            }}
          >
            Cards keep to the dots
          </MenuItem>
          <MenuItem
            kind="checkbox"
            checked={points}
            command="settings.points"
            onChoose={() => {
              commands.press('settings.points', { on: !points })
              close()
            }}
          >
            Show the points arrows are drawn from
          </MenuItem>
        </>
      )}
    </BarMenu>
  )
}

const HELP: readonly (readonly [string, string])[] = [
  ['Double-click the canvas', 'A new card'],
  ['Double-click a card', 'Type in it; opens a note, or goes into a PDF or a video'],
  ['Drop or paste', 'Pictures, files, words, and notes from the list'],
  ['Drag from a point on its side', 'An arrow to another card, or to a new one'],
  ['Tab', 'A new card beside the chosen one, joined'],
  ['Drag a card', 'Moves it; with Alt, off the dots'],
  ["Drag a group's name or edge", 'Moves it with all that lies in it'],
  ['Shift and click', 'Choose one more'],
  ['Drag on the canvas', 'Choose what lies inside'],
  ['Delete', 'Remove what is chosen'],
  ['Wheel; Space and drag', 'Move the canvas; over a chosen note, the wheel scrolls it'],
  ['Ctrl and wheel', 'Zoom'],
]

function Help() {
  return (
    <BarMenu label="What presses and keys do" button={<CircleHelp size={ICON} aria-hidden />}>
      {() => (
        <dl className="nw-canvas-help">
          {HELP.map(([press, does]) => (
            <div key={press}>
              <dt>{press}</dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
      )}
    </BarMenu>
  )
}

/** A button whose thing is pressed onto the canvas, or carried there. */
function Carried({ label, title, icon: Icon, command, onPlace }: { label: string; title: string; icon: LucideIcon; command: string | undefined; onPlace: (at?: { clientX: number; clientY: number }) => void }) {
  const [at, setAt] = useState<{ x: number; y: number }>()
  const press = useRef<{ pointer: number; x: number; y: number; going: boolean } | undefined>(undefined)
  // The click that follows a drag puts nothing more on the canvas.
  const carried = useRef(false)
  const moved = (event: PointerEvent<HTMLButtonElement>): void => {
    const now = press.current
    if (now?.pointer !== event.pointerId || (!now.going && Math.hypot(event.clientX - now.x, event.clientY - now.y) < SLOP)) return
    now.going = true
    setAt({ x: event.clientX, y: event.clientY })
  }
  const done = (event: PointerEvent<HTMLButtonElement>): void => {
    const now = press.current
    if (now?.pointer !== event.pointerId) return
    press.current = undefined
    setAt(undefined)
    if (!now.going) return
    carried.current = true
    if (event.type === 'pointercancel') return
    // Only on the canvas itself: let go on its buttons or outside it, nothing is made.
    const under = document.elementFromPoint(event.clientX, event.clientY)
    if (under?.closest('.nw-board') && !under.closest('.nw-canvas-dock, .nw-canvas-side')) onPlace({ clientX: event.clientX, clientY: event.clientY })
  }
  return (
    <button
      type="button"
      className="nw-canvas-put"
      aria-label={label}
      title={title}
      data-command={command}
      onMouseDown={keepFocus}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        carried.current = false
        press.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, going: false }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={moved}
      onPointerUp={done}
      onPointerCancel={done}
      onClick={() => {
        if (carried.current) carried.current = false
        else onPlace()
      }}
    >
      <Icon size={26} strokeWidth={1.5} aria-hidden />
      {at ? (
        <span className="nw-canvas-carried" style={{ left: at.x, top: at.y }} aria-hidden>
          <Icon size={26} strokeWidth={1.5} />
        </span>
      ) : null}
    </button>
  )
}
