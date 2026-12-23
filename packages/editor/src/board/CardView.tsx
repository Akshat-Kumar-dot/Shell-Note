// A card of words on a canvas while nobody types in it: its words drawn as the editor draws them, with nothing else set
// up, so that a canvas of thousands opens and moves as quickly as one of ten. The board gives a card its editor when
// the caret goes into it (BoardView.tsx, frame/active.ts editorOf). Far out, where words are too small to read, each
// line of them is a thin grey bar as long as the line, as a flowchart's steps have; pictures, tables and formulas stay.
import { linesOnCard, listNumbering, type ChildBlock, type Doc, type Frame, type TextBlock } from '@shellnote/core'
import { memo, type ReactNode } from 'react'
import { ChildView, FrameKids, type AssetUrls } from '../blocks.js'
import { mm } from '../geometry.js'
import { frameStyle } from '../running.js'

interface CardViewProps {
  frame: Frame
  doc: Doc
  assets: AssetUrls
  far: boolean
  /** On a canvas that can be changed, where a press on the words is the card's: a link in them is followed once the card is typed in. */
  still: boolean
}

export const CardView = memo(function CardView({ frame, doc, assets, far, still }: CardViewProps) {
  const look = frameStyle(doc, frame)
  // The height the note has for it, whatever its bars come to.
  const style = far ? { ...look.style, height: mm(Math.max(frame.h, frame.least ?? 0)) } : look.style
  return (
    <div className="nw-frame nw-free" data-id={frame.id} data-still={still ? '' : undefined} data-far={far ? '' : undefined} {...look.card} style={style}>
      {far ? <Bars frame={frame} doc={doc} assets={assets} /> : <FrameKids frame={frame} doc={doc} assets={assets} />}
    </div>
  )
}, same)

/** The same card to draw: a change elsewhere on the canvas makes a new note, but this card's own blocks are the very ones they were. */
function same(a: CardViewProps, b: CardViewProps): boolean {
  if (a.frame !== b.frame || a.assets !== b.assets || a.far !== b.far || a.still !== b.still) return false
  return a.doc === b.doc || (a.doc.asset === b.doc.asset && a.frame.kids.every((id) => a.doc.block.get(id) === b.doc.block.get(id)))
}

/** A card far out: each run of its text as bars, in one drawing, and what else it holds between them. */
function Bars({ frame, doc, assets }: { frame: Frame; doc: Doc; assets: AssetUrls }): ReactNode {
  const pieces: ReactNode[] = []
  const numbering = listNumbering()
  let run: TextBlock[] = []
  const flush = (): void => {
    if (run.length > 0) pieces.push(<Lines key={run[0]!.id} texts={run} width={frame.w} />)
    run = []
  }
  for (const id of frame.kids) {
    const kid = doc.block.get(id) as ChildBlock | undefined
    if (!kid) continue
    if (kid.type === 'text') run.push(kid)
    else {
      flush()
      pieces.push(<ChildView key={id} block={kid} doc={doc} assets={assets} mark={numbering.next(kid)} />)
    }
  }
  flush()
  return pieces
}

/** Lines of text as bars, one under another as the lines would be. */
function Lines({ texts, width }: { texts: readonly TextBlock[]; width: number }): ReactNode {
  let h = 0
  let d = ''
  for (const text of texts) {
    const { lines, h: tall } = linesOnCard(text, width)
    for (const line of lines) if (line.w > 0) d += `M${line.x} ${h + line.y}h${line.w}`
    h += tall
  }
  return (
    <svg className="nw-far-words" viewBox={`0 0 ${width} ${Math.max(1, h)}`} style={{ width: mm(width), height: mm(h) }} aria-hidden>
      <path d={d} />
    </svg>
  )
}
