// A part of a board as it is drawn where nobody works on it: on a sheet that prints (BoardPrint.tsx), and in a canvas's
// card that shows another board (EmbedView.tsx). Its groups, on a canvas, its links with their words, its steps, cards,
// ink and pictures, as the screen draws them, scaled; only what lies in the part.
import { overlaps, type Box, type Doc, type DrawnLink, type FreeBlock, type Id, type InkBlock } from '@shellnote/core'
import { Fragment, type CSSProperties, type ReactNode } from 'react'
import { FrameView, InkView, PlacedView, type AssetUrls } from '../blocks.js'
import { mm } from '../geometry.js'
import { cardLook } from '../running.js'
import { AreaView } from './AreaView.js'
import { EmbedName } from './EmbedName.js'
import { LinkLayer } from './LinkLayer.js'
import { boxOf } from './near.js'
import { StepView } from './StepView.js'

/** Room round ink, for strokes drawn past its box: 5 mm. */
const INK_ROOM = 500

function InkAt({ block }: { block: InkBlock }) {
  const area = { x: block.x - INK_ROOM, y: block.y - INK_ROOM, w: block.w + 2 * INK_ROOM, h: block.h + 2 * INK_ROOM }
  return (
    <div className="nw-free nw-board-ink" data-id={block.id} style={{ left: mm(block.x), top: mm(block.y), width: mm(block.w), height: mm(block.h) }}>
      <InkView block={block} page={area} />
    </div>
  )
}

export interface BoardDrawnProps {
  doc: Doc
  /** The part drawn, at the top-left corner of what holds it. */
  region: Box
  scale: number
  links: readonly DrawnLink[]
  assets: AssetUrls
  /** The name of its arrowheads' marks, one for each drawing on the screen. */
  arrow: string
  /** How a card that shows a note or a file is drawn, whole; its name alone when left out. */
  embed?: ((block: Extract<FreeBlock, { type: 'embed' }>) => ReactNode) | undefined
}

export function BoardDrawn({ doc, region, scale, links, assets, arrow, embed }: BoardDrawnProps) {
  const free = doc.page[doc.pages[0]!]?.free ?? []
  // The ink written on each step or card, drawn with it.
  const inkOn = new Map<Id, InkBlock[]>()
  for (const id of free) {
    const block = doc.block.get(id)
    if (block?.type === 'ink' && block.on !== undefined && doc.block.get(block.on)) inkOn.set(block.on, [...(inkOn.get(block.on) ?? []), block])
  }
  const inks = (id: Id): ReactNode[] => (inkOn.get(id) ?? []).map((ink) => <InkAt key={ink.id} block={ink} />)
  const shown = free.flatMap((id) => {
    const block = doc.block.get(id)
    return block && 'page' in block && overlaps(boxOf(block as FreeBlock), region) ? [block as FreeBlock] : []
  })
  const groups = doc.canvas ? shown.flatMap((block) => (block.type === 'area' ? [<AreaView key={block.id} area={block} box={boxOf(block)} group />] : [])) : []
  const drawn = shown.flatMap((one): ReactNode[] => {
    if (one.type === 'area') return []
    if (one.type === 'ink') return one.on !== undefined && doc.block.get(one.on) ? [] : [<InkAt key={one.id} block={one} />]
    if (one.type === 'node') return [<StepView key={one.id} node={one} />, ...inks(one.id)]
    if (one.type === 'frame') return [<FrameView key={one.id} frame={one} doc={doc} assets={assets} />, ...inks(one.id)]
    if (one.type === 'embed' && embed) return [<Fragment key={one.id}>{embed(one)}</Fragment>, ...inks(one.id)]
    const look = doc.canvas ? cardLook('color' in one ? one.color : undefined) : undefined
    return [
      <div key={one.id} className="nw-free" data-free={one.type} data-id={one.id} {...look?.marks} style={{ ...look?.style, left: mm(one.x), top: mm(one.y), width: mm(one.w), height: mm(one.h) }}>
        {one.type === 'embed' ? <EmbedName block={one} doc={doc} /> : <PlacedView block={one} doc={doc} assets={assets} />}
      </div>,
      ...inks(one.id),
    ]
  })
  const world = { '--nw-zoom': scale, transform: `scale(${scale}) translate(${mm(-region.x)}, ${mm(-region.y)})` } as CSSProperties
  return (
    <div className="nw-board-world" data-canvas={doc.canvas ? '' : undefined} style={world}>
      {groups}
      <LinkLayer links={links} view={region} chosen={undefined} arrow={arrow} />
      {drawn}
    </div>
  )
}
