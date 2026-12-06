// Printing a note, or saving it as a PDF from the print window: every page on its own sheet, at its real size, on
// white paper, whatever the screen shows (the seamless view, dark paper). The pages are drawn apart from the screen,
// all of them, as only the pages near the screen are drawn there; each names its size for the printer (@page), so a
// note of A4 and Letter pages prints each on its own size. A note that is one long page prints as its pages, worked out
// as it prints (PrintLong.tsx). A board prints by its areas, each on a sheet of its own (board/BoardPrint.tsx, core's
// board/sheets.ts), or whole on one sheet when it has none. The print window opens once everything is drawn: the type
// loaded, the diagrams drawn, the pictures shown.
import { boardLinks, boardSheets, longPageOf, sized } from '@shellnote/core'
import type { Doc, Id } from '@shellnote/core'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DrawnDiagrams, PageBox, type AssetUrls } from './blocks.js'
import { BoardSheet } from './board/BoardPrint.js'
import { drawDiagram } from './diagram.js'
import { LongPages, pictures, sizeName, sizeRules } from './PrintLong.js'
import { TitleHead } from './TitleHead.js'

/** How long the diagrams may take to draw before the pages are drawn without the ones not drawn yet. */
const DIAGRAMS_WAIT = 8000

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

/** The note's diagrams drawn, by their source (null for one that cannot be drawn), once its type has loaded too. */
async function drawnFirst(doc: Doc): Promise<ReadonlyMap<string, string | null>> {
  const drawn = new Map<string, string | null>()
  const sources = new Set<string>()
  for (const block of doc.block.list()) if (block.type === 'diagram') sources.add(block.src)
  const all = Promise.all([
    document.fonts.ready,
    ...[...sources].map((src) =>
      drawDiagram(src).then(
        (svg) => void drawn.set(src, svg),
        () => void drawn.set(src, null),
      ),
    ),
  ])
  await Promise.race([all, new Promise((done) => setTimeout(done, DIAGRAMS_WAIT))])
  return new Map(drawn)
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
    void drawnFirst(doc).then((drawn) => live && setDiagrams(drawn))
    return () => {
      live = false
    }
  }, [doc])

  // Pages and boards are ready once drawn; a long note once its pages are worked out and drawn (LongPages).
  const drawnNow = diagrams !== undefined
  const isLong = long !== undefined
  useEffect(() => {
    if (drawnNow && !isLong && root.current) setReady(root.current)
  }, [drawnNow, isLong])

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
      {createPortal(
        <div className="nw-print" ref={root} aria-hidden>
          <style>{sizeRules(doc.pages.map((id) => sized(doc.page[id]!)))}</style>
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
      )}
    </DrawnDiagrams.Provider>
  )
}
