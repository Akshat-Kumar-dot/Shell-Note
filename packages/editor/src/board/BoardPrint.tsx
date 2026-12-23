// A board's sheets in the print window (the Board, step 3): on each, what lies in its area drawn as the screen draws
// it, its steps, links and their words, text boxes, ink and pictures, fitted inside the sheet's margin and cut at the
// area's edge; the area's own outline and name never print. Words are always words, however small: a PDF can be zoomed
// into and its words found. Only what lies in a sheet's area is drawn on it.
import type { Doc, DrawnLink, PrintSheet } from '@shellnote/core'
import type { AssetUrls } from '../blocks.js'
import { mm } from '../geometry.js'
import { BoardDrawn } from './BoardDrawn.js'

/** What one sheet prints of a board: the region it holds, its blocks and links, scaled to fit and cut at its edge. */
export function BoardSheet({ doc, sheet, links, assets, arrow }: { doc: Doc; sheet: PrintSheet; links: readonly DrawnLink[]; assets: AssetUrls; arrow: string }) {
  const { region, scale, at } = sheet
  return (
    <div className="nw-print-sheet" style={{ width: mm(sheet.size.w), height: mm(sheet.size.h) }}>
      <div className="nw-print-cut" data-area={sheet.area} style={{ left: mm(at.x), top: mm(at.y), width: mm(region.w * scale), height: mm(region.h * scale) }}>
        <BoardDrawn doc={doc} region={region} scale={scale} links={links} assets={assets} arrow={arrow} />
      </div>
    </div>
  )
}
