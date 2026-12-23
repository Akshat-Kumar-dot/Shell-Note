// Printing a note, or saving it as a PDF from the print window: every page on its own sheet, at its real size, on
// white paper, whatever the screen shows (the seamless view, dark paper). The pages are drawn apart from the screen,
// all of them, as only the pages near the screen are drawn there; each names its size for the printer (@page), so a
// note of A4 and Letter pages prints each on its own size; a text that runs on through pages prints on each of them the
// lines that lie on it (PrintPages.tsx). A note that is one long page prints as its pages, worked out as it prints
// (PrintLong.tsx). A board prints by its areas, each on a sheet of its own (board/BoardPrint.tsx, core's
// board/sheets.ts), or whole on one sheet when it has none; a canvas whole, or by the groups chosen. The print window opens once everything is drawn: the type
// loaded, the diagrams drawn, the pictures shown.
import { boardLinks, boardSheets, longPageOf } from '@shellnote/core'
import type { Doc, Id } from '@shellnote/core'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DrawnDiagrams, type AssetUrls } from './blocks.js'
import { BoardSheet } from './board/BoardPrint.js'
import { holdAll } from './board/shelf.js'
import { LongPages, sizeName, sizeRules } from './PrintLong.js'
import { PrintPages } from './PrintPages.js'
import { drawnFirst, pictures } from './printed.js'

export interface PrintViewProps {
  doc: Doc
  assets: AssetUrls
  /** The print window has closed, printed or not. */
  onDone: () => void
  /** For a text note: the line under its title, at the top of its first page, printed with it. */
  heading?: string | undefined
  /** On a board, what is chosen: the areas chosen print, or every area when none of them is; on a canvas, the groups chosen, or the whole of it. */
  chosen?: readonly Id[] | undefined
}

export function PrintView({ doc, assets, onDone, heading, chosen }: PrintViewProps) {
  const [diagrams, setDiagrams] = useState<ReadonlyMap<string, string | null>>()
  // The pages, drawn and ready to print.
  const [ready, setReady] = useState<HTMLElement>()
  const root = useRef<HTMLDivElement>(null)
  const asked = useRef(false)
  const long = doc.kind === 'board' ? undefined : longPageOf(doc)

  useEffect(() => {
    let closed = false
    const done = (): void => {
      if (closed) return
      closed = true
      onDone()
    }
    window.addEventListener('afterprint', done)
    return () => window.removeEventListener('afterprint', done)
  }, [onDone])

  useEffect(() => {
    let live = true
    let free = (): void => undefined
    // The notes a canvas's cards show are read first, and kept until the print window has closed.
    const shown = doc.canvas ? doc.block.list().flatMap((block) => (block.type === 'embed' && block.note !== undefined && block.note !== doc.id ? [block.note] : [])) : []
    void (async () => {
      const held = await holdAll(shown)
      free = held.free
      if (!live) return free()
      const drawn = await drawnFirst(doc, ...held.docs)
      if (live) setDiagrams(drawn)
    })()
    return () => {
      live = false
      free()
    }
  }, [doc])

  // A board is ready once drawn; a note once its texts are measured and its pages drawn (PrintPages, LongPages).
  const drawnNow = diagrams !== undefined
  const isBoard = doc.kind === 'board'
  useEffect(() => {
    if (drawnNow && isBoard && root.current) setReady(root.current)
  }, [drawnNow, isBoard])

  useEffect(() => {
    if (!ready || asked.current) return
    let live = true
    let frame = 0
    void pictures(ready).then(() => {
      if (!live) return
      // Drawn, and its pictures shown, before the print window takes its picture of the pages. They stay until it
      // closes (afterprint), which every browser the app runs in says.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          asked.current = true
          window.print()
        })
      })
    })
    return () => {
      live = false
      cancelAnimationFrame(frame)
    }
  }, [ready])

  if (!diagrams) return null
  if (long) {
    return (
      <DrawnDiagrams.Provider value={diagrams}>
        <LongPages doc={doc} long={long} assets={assets} heading={heading} onReady={setReady} />
      </DrawnDiagrams.Provider>
    )
  }
  if (doc.kind === 'board') {
    const sheets = boardSheets(doc, chosen)
    const links = boardLinks(doc, doc.pages[0]!)
    return (
      <DrawnDiagrams.Provider value={diagrams}>
        {createPortal(
          <div className="nw-print" ref={root} aria-hidden>
            <style>{sizeRules(sheets.map((sheet) => sheet.size))}</style>
            {sheets.map((sheet, i) => (
              <div key={sheet.area ?? `whole-${i}`} className="nw-print-page" style={{ page: sizeName(sheet.size.w, sheet.size.h) }}>
                <BoardSheet doc={doc} sheet={sheet} links={links} assets={assets} arrow={`nw-print-arrow-${i}`} />
              </div>
            ))}
          </div>,
          document.body,
        )}
      </DrawnDiagrams.Provider>
    )
  }
  return (
    <DrawnDiagrams.Provider value={diagrams}>
      <PrintPages doc={doc} assets={assets} heading={heading} onReady={setReady} />
    </DrawnDiagrams.Provider>
  )
}
