// The small bar over what is chosen on a canvas: a card, a group, several of them, or an arrow. Remove, the colour, the
// view brought to it, and what is its own: a card's words, a group's name, a group round several, an arrow's words, its
// curve, its line and its heads. It stands above what is chosen, or under it where there is no room, the same size at
// every zoom; each button runs its command, and none takes the focus.
import { linksOf, type AnyColor, type Box, type FreeBlock, type Id, type Link } from '@shellnote/core'
import { ArrowLeftRight, ArrowRight, BoxSelect, ChevronDown, Download, Eye, Minus, Pencil, ScanSearch, Spline, SquareArrowOutUpRight, Trash2, type LucideIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { BarMenu, keepFocus, MenuItem } from '../BarMenu.js'
import { commands } from '../commands/index.js'
import { removeChosen } from '../selection.js'
import type { EditorStore } from '../store.js'
import { ColourMenu } from './ColourMenu.js'
import { LineIcon } from './LineIcon.js'
import { LinkWords } from './LinkWords.js'
import { boxOf } from './near.js'
import { saveCopy } from './put.js'

const ICON = 18
const ARROW = 14
/** The room between the bar and what it stands over, and between it and the view's edges, in pixels. */
const ROOM = 14
const EDGE = 8
/** How tall the name over a group, a note or a file is, in pixels. */
const NAME = 16

export interface CanvasBarProps {
  store: EditorStore
  owners: readonly FreeBlock[]
  /** Where what is chosen lies in the view, in pixels. */
  box: Box | undefined
  /** The arrow chosen. */
  link: { from: Id; to: Id } | undefined
  view: { w: number; h: number }
  onName: (group: Id) => void
  onType: (card: Id) => void
  onGroup: () => void
  /** Go into a card that shows a file to be read or played there. */
  onInto: (card: Id) => void
  /** Whether a card shows such a file. */
  into: (card: FreeBlock) => boolean
  onShow: (box: Box) => void
}

export function CanvasBar({ store, owners, box, link, view, onName, onType, onGroup, onInto, into, onShow }: CanvasBarProps) {
  const bar = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const arrow = link && linksOf(store.doc.block.get(link.from)).find((one) => one.node === link.to)
  const cards = owners.filter((owner) => owner.type !== 'ink')
  const shown = box !== undefined && (arrow !== undefined || cards.length > 0)
  useLayoutEffect(() => {
    const el = bar.current
    if (el && (el.offsetWidth !== size.w || el.offsetHeight !== size.h)) setSize({ w: el.offsetWidth, h: el.offsetHeight })
  })
  if (!shown) return null
  // Clear of a name that stands over it.
  const above = box.y - (cards.some((card) => card.type === 'area' || card.type === 'embed') ? ROOM + NAME : ROOM) - size.h
  // Under it when there is no room above; and when it fills the view, at the view's own top.
  const y = above >= EDGE ? above : box.y + box.h + ROOM + size.h <= view.h - EDGE ? box.y + box.h + ROOM : EDGE
  const x = Math.max(EDGE, Math.min(view.w - EDGE - size.w, box.x + box.w / 2 - size.w / 2))
  // Out of the view altogether: no bar in its place.
  if (box.x > view.w || box.y > view.h || box.x + box.w < 0 || box.y + box.h < 0) return null
  const one = cards.length === 1 ? cards[0]! : undefined
  return (
    <div ref={bar} className="nw-canvas-bar" role="toolbar" aria-label={arrow ? 'The arrow' : one ? 'The card' : 'What is chosen'} style={{ left: x, top: y, visibility: size.w === 0 ? 'hidden' : undefined }}>
      {link && arrow ? (
        <ArrowTools from={link.from} link={arrow} />
      ) : (
        <>
          <Press label="Remove" title="Remove (Delete)" icon={Trash2} command="block.remove" onPress={() => removeChosen(store)} />
          <ColourMenu title={one ? (one.type === 'area' ? "The group's colour" : "The card's colour") : 'Their colour'} colour={sameColour(cards)} command="board.look" onChoose={(colour) => commands.press('board.look', one ? { block: one.id, colour } : { colour })} />
          <Press label="Zoom to it" title="Bring it into view, as large as fits" icon={ScanSearch} onPress={() => onShow(boxOfAll(cards))} />
          {one?.type === 'area' ? <Press label="Name" title="Type its name (Enter)" icon={Pencil} command="board.area" onPress={() => onName(one.id)} /> : null}
          {one?.type === 'frame' ? <Press label="Type in it" title="Type in it (Enter)" icon={Pencil} command="text.rewrite" onPress={() => onType(one.id)} /> : null}
          {one?.type === 'embed' && one.note !== undefined && one.note !== store.doc.id ? <Press label="Open the note" title="Open the note (a double-click)" icon={SquareArrowOutUpRight} command="note.open" onPress={() => commands.press('note.open', { note: one.note })} /> : null}
          {one !== undefined && into(one) ? <Press label="Go into it" title="Read or play it here (a double-click); Escape leaves it" icon={Eye} onPress={() => onInto(one.id)} /> : null}
          {one?.type === 'embed' && one.asset !== undefined ? <Press label="Save a copy" title="Save a copy of the file on this computer" icon={Download} onPress={() => saveCopy(store, one.asset!, one.name)} /> : null}
          {one?.type === 'area' ? null : <Press label="Group" title="A group round what is chosen" icon={BoxSelect} command="board.area" onPress={onGroup} />}
        </>
      )}
    </div>
  )
}

function boxOfAll(cards: readonly FreeBlock[]): Box {
  const boxes = cards.map(boxOf)
  const [x, y] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))]
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y }
}

/** The colour some cards have between them: undefined for none of their own, null when they differ. */
function sameColour(cards: readonly FreeBlock[]): AnyColor | undefined | null {
  const colours = new Set(cards.map((card) => ('color' in card ? card.color : undefined)))
  return colours.size === 1 ? [...colours][0] : null
}

function Press({ label, title, icon: Icon, command, onPress }: { label: string; title: string; icon: LucideIcon; command?: string; onPress: () => void }) {
  return (
    <button type="button" className="sh-b" aria-label={label} title={title} data-command={command} onMouseDown={keepFocus} onClick={onPress}>
      <Icon size={ICON} aria-hidden />
    </button>
  )
}

const HEADS: readonly (readonly ['end' | 'both' | 'none', string, LucideIcon])[] = [
  ['end', 'An arrow at its end', ArrowRight],
  ['both', 'An arrow at both ends', ArrowLeftRight],
  ['none', 'No arrow', Minus],
]
const LINES: readonly (readonly ['plain' | 'dotted' | 'thick', string])[] = [
  ['plain', 'Plain'],
  ['dotted', 'Dotted'],
  ['thick', 'Thick'],
]

/** A chosen arrow's buttons. */
function ArrowTools({ from, link }: { from: Id; link: Link }) {
  const to = link.node
  const change = (input: Record<string, unknown>): void => commands.press('board.link', { from, to, ...input })
  const heads = link.head === 'none' ? 'none' : link.both ? 'both' : 'end'
  const straight = link.path === 'straight'
  const line = link.line ?? 'plain'
  const [, headsLabel, HeadsIcon] = HEADS.find(([value]) => value === heads)!
  const choice = (key: string, checked: boolean, icon: ReactNode, label: string, input: Record<string, unknown>, close: () => void): ReactNode => (
    <MenuItem
      key={key}
      checked={checked}
      label={label}
      command="board.link"
      onChoose={() => {
        change(input)
        close()
      }}
    >
      {icon}
      {label}
    </MenuItem>
  )
  return (
    <>
      <Press label="Remove the arrow" title="Remove the arrow (Delete)" icon={Trash2} command="board.unlink" onPress={() => commands.press('board.unlink', { from, to })} />
      <ColourMenu title="The arrow's colour" colour={link.color} command="board.link" onChoose={(colour) => change({ colour })} />
      <button type="button" className="sh-b" aria-label="Curved" aria-pressed={!straight} title={straight ? 'Straight: a press makes it a curve' : 'A curve: a press makes it straight'} data-command="board.link" onMouseDown={keepFocus} onClick={() => change({ route: straight ? 'curved' : 'straight' })}>
        <Spline size={ICON} aria-hidden />
      </button>
      <BarMenu
        label="Its ends"
        title={headsLabel}
        button={
          <>
            <HeadsIcon size={ICON} aria-hidden />
            <ChevronDown size={ARROW} aria-hidden />
          </>
        }
      >
        {(close) => HEADS.map(([value, label, Icon]) => choice(value, heads === value, <Icon size={ICON} aria-hidden />, label, { heads: value }, close))}
      </BarMenu>
      <BarMenu
        label="Its line"
        title="Plain, dotted or thick"
        button={
          <>
            <LineIcon line={line} />
            <ChevronDown size={ARROW} aria-hidden />
          </>
        }
      >
        {(close) => LINES.map(([value, label]) => choice(value, line === value, <LineIcon line={value} />, label, { line: value }, close))}
      </BarMenu>
      <LinkWords of={`${from}>${to}`} words={link.label ?? ''} onKeep={(label) => change({ label })} />
    </>
  )
}
