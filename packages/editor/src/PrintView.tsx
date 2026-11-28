// Printing a note, or saving it as a PDF from the print window: every page on its own sheet, at its real size, on
// white paper, whatever the screen shows (the seamless view, dark paper). The pages are drawn apart from the screen,
// all of them, as only the pages near the screen are drawn there; each names its size for the printer (@page), so a
// note of A4 and Letter pages prints each on its own size. A board prints by its areas, each on a sheet of its own
// (board/BoardPrint.tsx, core's board/sheets.ts), or whole on one sheet when it has none.
import { boardLinks, boardSheets, sized } from '@shellnote/core'
import type { Doc, Id } from '@shellnote/core'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { PageBox, type AssetUrls } from './blocks.js'
import { BoardSheet } from './board/BoardPrint.js'
import { TitleHead } from './TitleHead.js'

/** A name for a page size in the print window's rules. */
const sizeName = (w: number, h: number): string => `nw-sheet-${w}x${h}`

export interface PrintViewProps {
  doc: Doc
  assets: AssetUrls
  /** The print window has closed, printed or not. */
  onDone: () => void
  /** For a text note: the line under its title, at the top of its first page, printed with it. */
  heading?: string | undefined
  /** On a board, what is chosen: the areas chosen print, or every area when none of them is. */
  chosen?: readonly Id[] | undefined
}

export function PrintView({ doc, assets, onDone, heading, chosen }: PrintViewProps) {
  useEffect(() => {
    let closed = false
    const done = (): void => {
      if (closed) return
      closed = true
      onDone()
    }
    window.addEventListener('afterprint', done)
    // Drawn, and its pictures shown, before the print window takes its picture of the pages. They stay until it
    // closes (afterprint), which every browser the app runs in says.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => window.print())
    })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('afterprint', done)
    }
  }, [onDone])
  if (doc.kind === 'board') {
    const sheets = boardSheets(doc, chosen)
    const links = boardLinks(doc, doc.pages[0]!)
    const sheetSizes = new Map(sheets.map((sheet) => [sizeName(sheet.size.w, sheet.size.h), sheet.size] as const))
    const sheetRules = [...sheetSizes].map(([name, { w, h }]) => `@page ${name} { size: ${w / 100}mm ${h / 100}mm; margin: 0; }`).join('\n')
    return createPortal(
      <div className="nw-print" aria-hidden>
        <style>{sheetRules}</style>
        {sheets.map((sheet, i) => (
          <div key={sheet.area ?? `whole-${i}`} className="nw-print-page" style={{ page: sizeName(sheet.size.w, sheet.size.h) }}>
            <BoardSheet doc={doc} sheet={sheet} links={links} assets={assets} arrow={`nw-print-arrow-${i}`} />
          </div>
        ))}
      </div>,
      document.body,
    )
  }
  const sizes = new Map<string, { w: number; h: number }>()
  for (const id of doc.pages) {
    const page = sized(doc.page[id]!)
    sizes.set(sizeName(page.w, page.h), { w: page.w, h: page.h })
  }
  const rules = [...sizes].map(([name, { w, h }]) => `@page ${name} { size: ${w / 100}mm ${h / 100}mm; margin: 0; }`).join('\n')
  return createPortal(
    <div className="nw-print" aria-hidden>
      <style>{rules}</style>
      {doc.pages.map((id, i) => {
        const page = sized(doc.page[id]!)
        return (
          <div key={id} className="nw-print-page" style={{ page: sizeName(page.w, page.h) }}>
            <PageBox page={page} doc={doc} assets={assets}>
              {i === 0 && doc.kind === 'text' && heading !== undefined ? <TitleHead doc={doc} line={heading} editable={false} /> : null}
            </PageBox>
          </div>
        )
      })}
    </div>,
    document.body,
  )
}
