// A board's sheets in the print window (the Board, step 3): on each, what lies in its area drawn as the screen draws
// it, its steps, links and their words, text boxes, ink and pictures, fitted inside the sheet's margin and cut at the
// area's edge; the area's own outline and name never print. Words are always words, however small: a PDF can be zoomed
// into and its words found. Only what lies in a sheet's area is drawn on it.
import { overlaps, type Doc, type DrawnLink, type FreeBlock, type InkBlock, type PrintSheet } from '@shellnote/core'
import type { CSSProperties } from 'react'
import { FrameView, InkView, PlacedView, type AssetUrls } from '../blocks.js'
import { mm } from '../geometry.js'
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

/** What one sheet prints of a board: the region it holds, its blocks and links, scaled to fit and cut at its edge. */
export function BoardSheet({ doc, sheet, links, assets, arrow }: { doc: Doc; sheet: PrintSheet; links: readonly DrawnLink[]; assets: AssetUrls; arrow: string }) {
  const { region, scale, at } = sheet
  const pageId = doc.pages[0]!
  const free = doc.page[pageId]?.free ?? []
  // The ink written on each step, drawn with it.
  const inkOn = new Map<string, InkBlock[]>()
  for (const id of free) {
    const block = doc.block.get(id)
    if (block?.type === 'ink' && block.on !== undefined && doc.block.get(block.on)) inkOn.set(block.on, [...(inkOn.get(block.on) ?? []), block])
  }
  const drawn = free.flatMap((id) => {
    const block = doc.block.get(id)
    if (!block || !('page' in block) || block.type === 'area' || !overlaps(boxOf(block), region)) return []
    const one = block as FreeBlock
    if (one.type === 'ink') return one.on !== undefined && doc.block.get(one.on) ? [] : [<InkAt key={one.id} block={one} />]
    if (one.type === 'node') return [<StepView key={one.id} node={one} />, ...(inkOn.get(one.id) ?? []).map((ink) => <InkAt key={ink.id} block={ink} />)]
    if (one.type === 'frame') return [<FrameView key={one.id} frame={one} doc={doc} assets={assets} />]
    return [
      <div key={one.id} className="nw-free" data-free={one.type} data-id={one.id} style={{ left: mm(one.x), top: mm(one.y), width: mm(one.w), height: mm(one.h) }}>
        <PlacedView block={one} doc={doc} assets={assets} />
      </div>,
    ]
  })
  const world = { '--nw-zoom': scale, transform: `scale(${scale}) translate(${mm(-region.x)}, ${mm(-region.y)})` } as CSSProperties
  return (
    <div className="nw-print-sheet" style={{ width: mm(sheet.size.w), height: mm(sheet.size.h) }}>
      <div className="nw-print-cut" data-area={sheet.area} style={{ left: mm(at.x), top: mm(at.y), width: mm(region.w * scale), height: mm(region.h * scale) }}>
        <div className="nw-board-world" style={world}>
          <LinkLayer links={links} view={region} chosen={undefined} arrow={arrow} />
          {drawn}
        </div>
      </div>
    </div>
  )
}
