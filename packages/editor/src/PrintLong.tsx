// A note that is one long page (version 8), printed as its pages: the pages are worked out by the page rule (core's
// pages/cut.ts) from where its texts' lines lie as they will print, then each is printed at its paper's size. So the
// texts are first drawn as they will print, out of sight, and measured (drawnLines.ts); then each page shows its part of
// the long page, from where it begins to where the next begins, below its top margin (on the first page, from the
// paper's top: the long page begins with that margin), and nothing below where it ends. What lay in the side margins
// prints there; what lay where one page meets the next begins the next. A text runs on from page to page between two
// of its lines: each page draws only the blocks that reach into its part, each where it lay in the text, so a long
// note costs about what it holds to print, not its pages times that. Handwriting the page rule keeps whole on a page
// though it reaches past the page's end prints there whole, into the bottom margin, and on no other page. Ruled lines,
// squares and dots lie on paper as they lay on the long page, under what was written on them. When something lies past
// the paper's sides, the whole note prints at one smaller size (the cut's fit): each page shows its part of the long
// page made smaller by that much, moved across as the cut says, on paper of its own size.
import { bodyOf, cutPages, isPlacedBlock, listNumbering, type ChildBlock, type CutPage, type Doc, type FreeBlock, type Frame, type Id, type ListMark, type SizedPage } from '@shellnote/core'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChildView, FrameView, FreeView, type AssetUrls } from './blocks.js'
import { drawnText, type DrawnText } from './drawnLines.js'
import { mm } from './geometry.js'
import { TitleHead } from './TitleHead.js'

/** A name for a page size in the print window's rules. */
export const sizeName = (w: number, h: number): string => `nw-sheet-${w}x${h}`

/** The print window's rule for each size of page. */
export const sizeRules = (sizes: Iterable<{ w: number; h: number }>): string => {
  const named = new Map<string, { w: number; h: number }>()
  for (const { w, h } of sizes) named.set(sizeName(w, h), { w, h })
  return [...named].map(([name, { w, h }]) => `@page ${name} { size: ${w / 100}mm ${h / 100}mm; margin: 0; }`).join('\n')
}

/** How far past a page's part a thing may still show (a stroke's width, a picture's caption): drawn, then cut off. */
const SLACK = 2000

/** Ruled lines every 8 mm, squares and dots every 5 mm: all of them come again every 40 mm. */
const PATTERN = 4000

/** What is drawn of the things placed on a page: handwriting, pictures, formulas and diagrams. */
const DRAWN: ReadonlySet<string> = new Set(['ink', 'image', 'math', 'diagram'])

export interface LongPagesProps {
  doc: Doc
  long: SizedPage
  assets: AssetUrls
  /** For a text note: the line under its title, at the top of its first page. */
  heading?: string | undefined
  /** The pages are drawn and ready to print, in `root`; or not, while the note is measured again. */
  onReady: (root: HTMLElement | undefined) => void
}

/** A note's long page, printed as its pages: measured out of sight first, then the pages drawn. */
export function LongPages({ doc, long, assets, heading, onReady }: LongPagesProps) {
  const measure = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState<{ doc: Doc; pages: CutPage[]; texts: ReadonlyMap<Id, DrawnText> }>()
  const done = cut?.doc === doc ? cut : undefined

  // The texts drawn as they will print, their pictures shown, measured; the pages worked out from their lines.
  useEffect(() => {
    const layer = measure.current
    if (done || !layer) return
    let live = true
    void pictures(layer).then(() => {
      if (!live) return
      const texts = new Map<Id, DrawnText>()
      for (const frame of layer.querySelectorAll<HTMLElement>('.nw-frame[data-id]')) texts.set(frame.dataset.id!, drawnText(frame))
      setCut({ doc, pages: cutPages(doc, (frame) => texts.get(frame.id)?.lines ?? []), texts })
    })
    return () => {
      live = false
    }
  }, [doc, done])

  // Ready once drawn; not while the note, changed, is measured again.
  useEffect(() => {
    onReady(done ? (root.current ?? undefined) : undefined)
  }, [done, onReady])

  if (!done) {
    return createPortal(
      <div className="nw-print-measure" ref={measure} aria-hidden>
        <div className="nw-page" style={{ width: mm(long.w), height: mm(long.h) }}>
          {long.free.map((id) => {
            const block = doc.block.get(id)
            return block?.type === 'frame' ? <FrameView key={id} frame={block} doc={doc} assets={assets} /> : null
          })}
        </div>
      </div>,
      document.body,
    )
  }

  // Handwriting printed whole on one page, drawn on no other.
  const overOn = new Map<Id, number>()
  done.pages.forEach((page, i) => {
    for (const id of page.over ?? []) overOn.set(id, i)
  })
  const marks = new Map<Id, ListMark>()
  for (const id of long.free) {
    const block = doc.block.get(id)
    if (block?.type !== 'frame') continue
    // Lists numbered as the whole text numbers them, though a page draws only part of it.
    const numbering = listNumbering()
    for (const kid of block.kids) {
      const child = doc.block.get(kid)
      if (child) marks.set(kid, numbering.next(child))
    }
  }
  return createPortal(
    <div className="nw-print" ref={root} aria-hidden>
      <style>{sizeRules(done.pages)}</style>
      {done.pages.map((page, i) => {
        // The page's paper, and the long page's part on it: as it lies, or made smaller by the fit and moved across.
        const fit = page.fit ?? 1
        const left = page.left ?? 0
        const w = page.w / fit
        const h = page.h / fit
        const over = page.over ?? []
        return (
          <div key={i} className="nw-print-page" style={{ page: sizeName(page.w, page.h), width: mm(page.w), height: mm(page.h) }}>
            <div
              className="nw-page"
              data-page={long.id}
              data-bg={page.bg}
              data-shift=""
              style={
                {
                  width: mm(w),
                  height: mm(h),
                  ...(fit === 1 ? {} : { transform: `scale(${fit})`, transformOrigin: '0 0' }),
                  '--nw-shift': mm((((page.top - page.from) % PATTERN) + PATTERN) % PATTERN),
                  '--nw-shift-x': mm(((-left % PATTERN) + PATTERN) % PATTERN),
                } as CSSProperties
              }
            >
              <div className="nw-print-part" style={{ top: mm(page.top), width: mm(w), height: mm(page.to - page.from) }}>
                <div className="nw-print-long" style={{ top: mm(-page.from), left: mm(-left) }}>
                  {long.free.map((id) => (overOn.has(id) ? null : partOf(doc, id, page, assets, done.texts, marks)))}
                </div>
              </div>
              {over.length > 0 ? (
                <div className="nw-print-part" data-over="" style={{ top: mm(page.top), width: mm(w), height: mm(h - page.top) }}>
                  <div className="nw-print-long" style={{ top: mm(-page.from), left: mm(-left) }}>
                    {over.map((id) => {
                      const block = doc.block.get(id)
                      return block && 'page' in block ? <FreeView key={id} block={block} doc={doc} assets={assets} /> : null
                    })}
                  </div>
                </div>
              ) : null}
              {i === 0 && doc.kind === 'text' && heading !== undefined ? <TitleHead doc={doc} line={heading} editable={false} /> : null}
            </div>
          </div>
        )
      })}
    </div>,
    document.body,
  )
}

/** What of a block on the long page a page draws: a text's blocks that reach into its part, or a thing that does. */
function partOf(doc: Doc, id: Id, page: CutPage, assets: AssetUrls, texts: ReadonlyMap<Id, DrawnText>, marks: ReadonlyMap<Id, ListMark>): ReactNode {
  const block = doc.block.get(id) as FreeBlock | undefined
  if (!block || !('page' in block)) return null
  if (block.type === 'frame') return <TextPart key={id} frame={block} doc={doc} assets={assets} drawn={texts.get(id)} page={page} marks={marks} />
  // A page break prints as where a page begins, nothing of its own.
  if (!isPlacedBlock(block) || !DRAWN.has(block.type)) return null
  const body = bodyOf(block)
  const top = Math.min(block.y, body.y)
  const bottom = Math.max(block.y + block.h, body.y + body.h)
  if (bottom + SLACK <= page.from || top - SLACK >= page.to) return null
  return <FreeView key={id} block={block} doc={doc} assets={assets} />
}

/** A text's blocks that reach into a page's part, each where it lay in the text. */
function TextPart({ frame, doc, assets, drawn, page, marks }: { frame: Frame; doc: Doc; assets: AssetUrls; drawn: DrawnText | undefined; page: CutPage; marks: ReadonlyMap<Id, ListMark> }) {
  if (!drawn) return null
  const kids: ReactNode[] = []
  for (const id of frame.kids) {
    const box = drawn.blocks.get(id)
    const kid = doc.block.get(id) as ChildBlock | undefined
    if (!box || !kid || frame.y + box.bottom + SLACK <= page.from || frame.y + box.top - SLACK >= page.to) continue
    kids.push(
      <div key={id} className="nw-print-kid" style={{ top: mm(box.top) }}>
        <ChildView block={kid} doc={doc} assets={assets} mark={marks.get(id) ?? { kind: '', level: 0, number: 0, starts: false }} />
      </div>,
    )
  }
  if (kids.length === 0) return null
  return (
    <div className="nw-frame nw-free" data-id={frame.id} style={{ left: mm(frame.x), top: mm(frame.y), width: mm(frame.w) }}>
      {kids}
    </div>
  )
}

/** Once every picture in `root` is shown, or could not be; at most a few seconds, so that none holds the printing. */
export function pictures(root: HTMLElement): Promise<void> {
  const shown = Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined))).then(() => undefined)
  return Promise.race([shown, new Promise<void>((done) => setTimeout(done, 5000))])
}
