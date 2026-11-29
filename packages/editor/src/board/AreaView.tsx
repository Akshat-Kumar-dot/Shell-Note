// An area of a board (the Board, step 3): a thin dashed outline that prints as one page, its name above its top-left
// corner, both the same size on the screen at every zoom. Drawn behind everything else; only its name and its edges
// take a press, so what lies inside it is as easy to reach as on the bare board. Its name is typed in place.
import { MAX_AREA_NAME, type AreaBlock, type Box } from '@shellnote/core'
import { useEffect, useRef, useState } from 'react'
import { mm } from '../geometry.js'
import type { EditorStore } from '../store.js'

const EDGES = ['top', 'right', 'bottom', 'left'] as const

export interface AreaViewProps {
  area: AreaBlock
  /** Where it is drawn: where a drag is taking it. */
  box: Box
  /** Its name being typed: the store it is kept in, and what to do once it is done. */
  naming?: { store: EditorStore; done: () => void } | undefined
}

export function AreaView({ area, box, naming }: AreaViewProps) {
  return (
    <div className="nw-area" data-area={area.id} style={{ left: mm(box.x), top: mm(box.y), width: mm(box.w), height: mm(box.h) }}>
      {EDGES.map((edge) => (
        <span key={edge} className="nw-area-edge" data-edge={edge} data-id={area.id} />
      ))}
      {naming ? (
        <AreaName area={area} store={naming.store} done={naming.done} />
      ) : (
        <span className="nw-area-name" data-id={area.id} title="An area: it prints as one page. Drag its name to move it; a double-click types its name">
          {area.name === '' ? 'Area' : area.name}
        </span>
      )}
    </div>
  )
}

/** An area's name typed in place: Enter or a click elsewhere keeps it, as one undo step; Escape leaves it as it was. */
function AreaName({ area, store, done }: { area: AreaBlock; store: EditorStore; done: () => void }) {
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
      aria-label="The area's name"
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
