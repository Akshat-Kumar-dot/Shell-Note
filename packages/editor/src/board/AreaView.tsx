// An area of a board (the Board, step 3): a thin dashed outline that prints as one page, its name above its top-left
// corner, both the same size on the screen at every zoom. Drawn behind everything else; only its name and its edges
// take a press, so what lies inside it is as easy to reach as on the bare board. Its name is typed in place. On a canvas
// it is a group: a rounded ground, in its colour when it has one, that takes what lies in it along.
import { MAX_AREA_NAME, type AreaBlock, type Box } from '@shellnote/core'
import { useEffect, useRef, useState } from 'react'
import { mm } from '../geometry.js'
import { cardLook } from '../running.js'
import type { EditorStore } from '../store.js'

const EDGES = ['top', 'right', 'bottom', 'left'] as const

export interface AreaViewProps {
  area: AreaBlock
  /** Where it is drawn: where a drag is taking it. */
  box: Box
  /** On a canvas: a group. */
  group?: boolean
  /** Its name being typed: the store it is kept in, and what to do once it is done. */
  naming?: { store: EditorStore; done: () => void } | undefined
}

export function AreaView({ area, box, group = false, naming }: AreaViewProps) {
  const look = group ? cardLook(area.color) : undefined
  return (
    <div className="nw-area" data-area={area.id} data-group={group ? '' : undefined} data-coloured={look?.marks['data-coloured']} style={{ ...look?.style, left: mm(box.x), top: mm(box.y), width: mm(box.w), height: mm(box.h) }}>
      {EDGES.map((edge) => (
        <span key={edge} className="nw-area-edge" data-edge={edge} data-id={area.id} />
      ))}
      {naming ? (
        <AreaName area={area} group={group} store={naming.store} done={naming.done} />
      ) : (
        <span className="nw-area-name" data-id={area.id} title={group ? 'A group: drag its name to move it with all that lies in it; a double-click types its name' : 'An area: it prints as one page. Drag its name to move it; a double-click types its name'}>
          {area.name === '' ? (group ? 'Group' : 'Area') : area.name}
        </span>
      )}
    </div>
  )
}

/** An area's name typed in place: Enter or a click elsewhere keeps it, as one undo step; Escape leaves it as it was. */
function AreaName({ area, group, store, done }: { area: AreaBlock; group: boolean; store: EditorStore; done: () => void }) {
  const [text, setText] = useState(area.name)
  const input = useRef<HTMLInputElement>(null)
  const finished = useRef(false)
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [])
  const end = (keep: boolean): void => {
    if (finished.current) return
    finished.current = true
    const name = text.replace(/\s+/gu, ' ').trim().slice(0, MAX_AREA_NAME)
    if (keep && name !== area.name && store.doc.block.get(area.id)?.type === 'area') store.apply([{ op: 'update', id: area.id, set: { name } }])
    done()
  }
  return (
    <input
      ref={input}
      className="nw-area-name"
      data-naming=""
      aria-label={group ? "The group's name" : "The area's name"}
      value={text}
      maxLength={MAX_AREA_NAME}
      size={Math.max(6, text.length + 1)}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') end(true)
        else if (event.key === 'Escape') end(false)
      }}
      onBlur={() => end(true)}
    />
  )
}
