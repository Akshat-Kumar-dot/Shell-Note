// A note's pages as they print, each on paper of its own size. A text that runs on through pages (running.ts) is drawn
// once out of sight as it prints, to see which of its blocks lie on which page; then each page draws its own row of it,
// with only the blocks that reach into it, so that a long note costs about what it holds to print and not its pages
// times that. The text's heights and the pages it needs are set right from that first drawing too: a note with a text
// that was never drawn on the screen, as one written by an assistant, prints whole.
import { apply, heightOps, idTaken, listNumbering, longPageOf, newId, pagesNeeded, partsOf, roomOnPage, runningTexts, sized, sizedPage, writingArea, writingHeight, type Doc, type Feet, type Frame, type Id, type ListMark } from '@shellnote/core'
import { useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { atSide, drawnFrom } from './beside.js'
import { DrawnDiagrams, FrameView, FreeView, PageBox, SomeKids, type AssetUrls } from './blocks.js'
import { mm } from './geometry.js'
import { sizeName, sizeRules } from './PrintLong.js'
import { drawnFirst, pictures } from './printed.js'
import { ownRows, pushDrawn, runMark } from './pushed.js'
import { drawnFeet, drawnText, frameStyle, inRows, type InRows } from './running.js'
import { TitleHead } from './TitleHead.js'

/** A note ready to print: with the pages its texts need, and where the blocks of its texts that run on lie in their rows. */
export interface Laid {
  doc: Doc
  rows: ReadonlyMap<Id, ReadonlyMap<Id, InRows>>
  /** What those texts leave at the foot of each page they run on from. */
  feet: ReadonlyMap<Id, ReturnType<Feet>>
}

/** How many times the texts are drawn again as their heights bring them pages: each time breaks their lines anew. */
const PASSES = 4

/** The gap between a text's rows drawn out of sight: none is needed, but one tells a block's foot from the next one's top. */
const APART = '10mm'

/** A note's pages worked out as they print: its texts drawn out of sight, their pictures shown, and measured. */
export async function layPages(given: Doc, assets: AssetUrls, diagrams?: ReadonlyMap<string, string | null>): Promise<Laid> {
  const drawn = await (diagrams ? Promise.resolve(diagrams) : drawnFirst(given))
  const host = document.createElement('div')
  host.className = 'nw-print-measure'
  host.setAttribute('aria-hidden', 'true')
  document.body.append(host)
  const root = createRoot(host)
  const made = new Set<Id>()
  try {
    for (let doc = given, pass = 1; ; pass++) {
      const texts = doc.pages.flatMap((id) => sizedPage(doc.page[id])?.free ?? []).flatMap((id) => {
        const block = doc.block.get(id)
        return block?.type === 'frame' && block.kids.length > 0 ? [block] : []
      })
      flushSync(() =>
        root.render(
          <DrawnDiagrams.Provider value={drawn}>
            {doc.pages.map((id) => {
              const page = sized(doc.page[id]!)
              return (
                <div key={id} className="nw-page" data-page={id} style={{ width: mm(page.w), height: mm(page.h) }}>
                  {texts.filter((text) => text.page === id).map((text) => (
                    <FrameView key={text.id} frame={text} doc={doc} assets={assets} look={frameStyle(doc, text, APART)} />
                  ))}
                </div>
              )
            })}
          </DrawnDiagrams.Provider>,
        ),
      )
      if (pass === 1) await pictures(host)
      const elements = new Map([...host.querySelectorAll<HTMLElement>('.nw-frame[data-id]')].map((element) => [element.dataset.id!, element] as const))
      // The pictures are shown now: a browser with no rows of its own pushes the texts over the pages' feet again.
      if (!ownRows()) for (const text of texts) if (elements.has(text.id)) pushDrawn(doc, text, elements.get(text.id)!)
      let next = doc
      if (pass < PASSES) {
        for (const text of texts) {
          const now = next.block.get(text.id) as Frame
          const size = drawnText(doc, text, elements.get(text.id))
          const room = roomOnPage(next, now)
          if (!size || room === 0) continue
          const h = Math.round(size.foot <= room + 13 ? Math.min(size.h, room) : Math.max(size.h, room + 1))
          if (pagesNeeded(next, now, h) === partsOf(next, now).length) continue
          const fresh = (): Id => {
            const id = newId((candidate) => idTaken(next, candidate) || made.has(candidate))
            made.add(id)
            return id
          }
          const ops = heightOps(next, now, h, fresh)
          if (ops.length > 0) next = apply(next, ops).doc
        }
      }
      if (next !== doc) {
        doc = next
        continue
      }
      const running = runningTexts(doc).flatMap((text) => {
        const element = elements.get(text.id)
        return element ? [{ text, element }] : []
      })
      return {
        doc,
        rows: new Map(running.map(({ text, element }) => [text.id, inRows(doc, text, element)])),
        feet: new Map(running.map(({ text, element }) => [text.id, drawnFeet(doc, text, element)])),
      }
    }
  } finally {
    root.unmount()
    host.remove()
  }
}

export interface PrintPagesProps {
  doc: Doc
  assets: AssetUrls
  /** For a text note: the line under its title, at the top of its first page. */
  heading?: string | undefined
  /** The pages are drawn and ready to print, in `root`; or not, while the note is measured again. */
  onReady: (root: HTMLElement | undefined) => void
}

/** A note's pages, ready to print: its texts measured out of sight first, then the pages drawn. */
export function PrintPages({ doc: given, assets, heading, onReady }: PrintPagesProps) {
  const root = useRef<HTMLDivElement>(null)
  const diagrams = useContext(DrawnDiagrams)
  const [laid, setLaid] = useState<Laid & { given: Doc }>()
  const done = laid?.given === given ? laid : undefined
  useEffect(() => {
    if (done || longPageOf(given)) return
    let live = true
    void layPages(given, assets, diagrams).then((found) => {
      if (live) setLaid({ ...found, given })
    })
    return () => {
      live = false
    }
  }, [given, done, assets, diagrams])
  useEffect(() => {
    onReady(done ? (root.current ?? undefined) : undefined)
  }, [done, onReady])
  if (!done) return null
  const { doc, rows } = done
  return createPortal(
    <div className="nw-print" ref={root} aria-hidden>
      <style>{sizeRules(doc.pages.map((id) => sized(doc.page[id]!)))}</style>
      <PagesOf doc={doc} rows={rows} assets={assets} heading={heading} />
    </div>,
    document.body,
  )
}

/** Each page on its own sheet, with its part of every text that runs on through it. */
function PagesOf({ doc, rows, assets, heading }: { doc: Doc; rows: Laid['rows']; assets: AssetUrls; heading: string | undefined }): ReactNode {
  const texts = runningTexts(doc).map((text) => ({ text, parts: partsOf(doc, text), marks: marksOf(doc, text) }))
  return doc.pages.map((id, i) => {
    const page = sized(doc.page[id]!)
    const over = texts.flatMap(({ text, parts, marks }) => {
      const row = parts.findIndex((part) => part.page === id)
      return row < 1 ? [] : [<TextRow key={text.id} frame={text} row={row} doc={doc} assets={assets} rows={rows.get(text.id)} marks={marks} />]
    })
    const own = new Map(texts.filter(({ text }) => text.page === id).map(({ text, marks }) => [text.id, marks]))
    return (
      <div key={id} className="nw-print-page" style={{ page: sizeName(page.w, page.h) }}>
        <PageBox
          page={page}
          doc={doc}
          assets={assets}
          under={over}
          render={(block) => {
            const marks = own.get(block.id)
            return marks && block.type === 'frame' ? <TextRow frame={block} row={0} doc={doc} assets={assets} rows={rows.get(block.id)} marks={marks} /> : <FreeView block={block} doc={doc} assets={assets} />
          }}
        >
          {i === 0 && doc.kind === 'text' && heading !== undefined ? <TitleHead doc={doc} line={heading} editable={false} /> : null}
        </PageBox>
      </div>
    )
  })
}

/** A text's list marks, its lists numbered as the whole text numbers them, though a page draws only part of it. */
function marksOf(doc: Doc, text: Frame): ReadonlyMap<Id, ListMark> {
  const numbering = listNumbering()
  const marks = new Map<Id, ListMark>()
  for (const kid of text.kids) {
    const block = doc.block.get(kid)
    if (block) marks.set(kid, numbering.next(block))
  }
  return marks
}

/**
 * A page's row of a text: the blocks that reach into it, laid out in rows from where the first of them lay in its own,
 * so that a paragraph across a page's foot breaks just where it broke in the whole text, and moved up to that row.
 */
function TextRow({ frame, row, doc, assets, rows, marks }: { frame: Frame; row: number; doc: Doc; assets: AssetUrls; rows: ReadonlyMap<Id, InRows> | undefined; marks: ReadonlyMap<Id, ListMark> }): ReactNode {
  const page = sized(doc.page[frame.page]!)
  const { top } = writingArea(page)
  const tall = writingHeight(page)
  const reaches = (id: Id): boolean => {
    const at = rows?.get(id)
    return at !== undefined && at.first <= row && at.last >= row
  }
  const first = frame.kids.findIndex(reaches)
  if (!rows || first < 0) return null
  // Words beside a picture are drawn with it, from the last block clear of it (beside.ts).
  const from = drawnFrom(doc, frame.kids, (id) => {
    const at = rows.get(id)
    return at && { top: at.first * tall + at.top, bottom: at.last * tall + at.foot }
  })[first]!
  const kids = frame.kids.slice(from, frame.kids.findLastIndex(reaches) + 1)
  // A text that begins with a picture at its side is drawn from its top.
  const begins = atSide(doc.block.get(kids[0]!)) ? { first: 0, top: frame.y - top } : rows.get(kids[0]!)!
  // A box put above the writing area prints from there.
  const lead = row === 0 ? Math.max(0, top - frame.y) : 0
  const style = { ...frameStyle(doc, frame, '0px').style, top: mm(lead - (row - begins.first) * tall), '--nw-run-start': mm(begins.top) } as CSSProperties
  return (
    <div className="nw-print-row" style={{ top: mm(top - lead), height: mm(tall + lead) }}>
      <div className="nw-frame nw-free" data-id={frame.id} data-run={runMark(true)} style={style}>
        <SomeKids ids={kids} doc={doc} assets={assets} marks={marks} pushed={(id) => rows.get(id)?.push} />
      </div>
    </div>
  )
}
