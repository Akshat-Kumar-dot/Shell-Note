// A canvas's card that shows something kept elsewhere: a note of the library as it is now, never a copy (shelf.ts), or
// a file kept with this note, a PDF in the browser's own viewer, a video, any other by its name. Its name stands over
// it, small and as tall at every zoom.
//
// A note of words alone is set to the card's width, as a card's own words are; one with ink or things placed on it is
// drawn as its pages, as wide as the card; a board is drawn whole. What is taller than the card is scrolled with the
// wheel over the chosen card, and a double-click opens the note itself. A card inside a card shows its name alone, so
// two canvases that show each other never draw each other for ever.
//
// Nothing drawn in the card takes a press, so the card is chosen, dragged and joined like any other; a PDF or a video
// takes them once the card is gone into (`inside`).
import { boardLinks, listNumbering, sizedPage, type Box, type ChildBlock, type Doc, type Frame, type FreeBlock, type Id, type ListMark, type SizedPage } from '@shellnote/core'
import { memo, useId, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { PDF_TYPE, VIDEO_TYPES, type AssetStore } from '../assets.js'
import { PageBox, SomeKids, type AssetUrls } from '../blocks.js'
import { mm, shownSize } from '../geometry.js'
import { cardLook } from '../running.js'
import { BoardDrawn } from './BoardDrawn.js'
import { EmbedName } from './EmbedName.js'
import { boxOf } from './near.js'
import { useShelved } from './shelf.js'

export type EmbedBlock = Extract<FreeBlock, { type: 'embed' }>

/** The most paragraphs, and pages, of a note a card draws: a book in a card must not slow the canvas. The rest is said. */
const MOST_KIDS = 300
const MOST_PAGES = 12
/** Room inside a card for a note of words, as a card's own words have (theme.css), and round a board shown whole. */
const ROOM = 360
const AROUND = 400

/** Whether a card shows a file that is read or played in it, once gone into. */
export function opensInside(doc: Doc, block: FreeBlock): boolean {
  if (block.type !== 'embed' || block.asset === undefined) return false
  const mime = doc.asset[block.asset]?.mime ?? ''
  return VIDEO_TYPES.includes(mime) || (mime === PDF_TYPE && navigator.pdfViewerEnabled)
}

export interface EmbedViewProps {
  block: EmbedBlock
  doc: Doc
  assets: AssetUrls
  /** Where it is drawn: where a drag is taking it. */
  box: Box
  /** Too far out to read: its name alone. */
  far: boolean
  /** Gone into: what it shows takes the presses. */
  inside: boolean
  /** On paper, where nothing is read or played in its card: a PDF and a video by their names. */
  still?: boolean | undefined
}

export function EmbedView({ block, doc, assets, box, far, inside, still = false }: EmbedViewProps) {
  const look = cardLook(block.color)
  return (
    <div className="nw-free nw-embed" data-free="embed" data-id={block.id} data-inside={inside ? '' : undefined} data-far={far ? '' : undefined} style={{ ...look.style, left: mm(box.x), top: mm(box.y), width: mm(box.w), height: mm(box.h) }}>
      <div className="nw-embed-card" {...look.marks}>
        {far || (still && block.asset !== undefined) ? <EmbedName block={block} doc={doc} /> : block.note !== undefined ? <NoteShown block={block} note={block.note} doc={doc} w={box.w} h={box.h} /> : <FileShown block={block} doc={doc} assets={assets} inside={inside} />}
      </div>
      {far || byName(doc, block) || (still && block.asset !== undefined) ? null : <NameOver block={block} own={doc.id} />}
    </div>
  )
}

/** Whether a card shows its file by its name alone, inside it: then no name stands over it. */
const byName = (doc: Doc, block: EmbedBlock): boolean => block.asset !== undefined && !opensInside(doc, block)

/** The name over a card: its note's as it is now. */
function NameOver({ block, own }: { block: EmbedBlock; own: Id }) {
  return block.note === undefined || block.note === own ? <span className="nw-embed-over">{block.name}</span> : <NoteTitle note={block.note} name={block.name} />
}
function NoteTitle({ note, name }: { note: Id; name: string }) {
  const shelved = useShelved(note)
  return <span className="nw-embed-over">{(shelved.at === 'here' ? shelved.doc.title : name) || 'Untitled'}</span>
}

function FileShown({ block, doc, assets, inside }: { block: EmbedBlock; doc: Doc; assets: AssetUrls; inside: boolean }) {
  const mime = doc.asset[block.asset!]?.mime ?? ''
  const url = assets[block.asset!]
  if (url === undefined) return <EmbedName block={block} doc={doc} says="This file is not in the note." />
  // The bytes are a PDF's whenever their address is given that type (assets.ts); the viewer is the browser's own.
  if (mime === PDF_TYPE && navigator.pdfViewerEnabled) return <iframe className="nw-embed-frame" title={block.name} src={`${url}#toolbar=0&navpanes=0`} tabIndex={inside ? 0 : -1} />
  if (VIDEO_TYPES.includes(mime)) return <video className="nw-embed-frame" src={url} controls preload="metadata" tabIndex={inside ? 0 : -1} />
  return <EmbedName block={block} doc={doc} />
}

function NoteShown({ block, note, doc, w, h }: { block: EmbedBlock; note: Id; doc: Doc; w: number; h: number }) {
  if (note === doc.id) return <EmbedName block={block} doc={doc} says="This canvas" />
  return <OtherNote block={block} note={note} doc={doc} w={w} h={h} />
}

function OtherNote({ block, note, doc, w, h }: { block: EmbedBlock; note: Id; doc: Doc; w: number; h: number }) {
  const shelved = useShelved(note)
  if (shelved.at === 'reading') return null
  if (shelved.at === 'gone') return <EmbedName block={block} doc={doc} says="Not in this library: deleted, or on another device" />
  if (shelved.picture !== undefined) return <img className="nw-embed-picture" src={shelved.picture} alt="" draggable={false} />
  return <NoteDrawn doc={shelved.doc} assets={shelved.assets} w={w} h={h} />
}

/** Whether a note is words alone: its pages hold nothing but texts, so it can be set to any width. */
export const wordsAlone = (doc: Doc): boolean =>
  doc.kind !== 'board' &&
  doc.pages.every((id) =>
    (doc.page[id]?.free ?? []).every((free) => {
      const type = doc.block.get(free)?.type
      return type === 'frame' || type === 'break'
    }),
  )

/** A note drawn in a card, its own size kept to `w`, or to both when it is a board. */
const NoteDrawn = memo(function NoteDrawn({ doc, assets, w, h }: { doc: Doc; assets: AssetStore; w: number; h: number }) {
  const urls = useSyncExternalStore(assets.subscribe, assets.snapshot)
  const root = useRef<HTMLDivElement>(null)
  // What is drawn here is another note's: its blocks must never be found by their ids among this note's, which a copy
  // of this very canvas would share. Taken off as they are drawn; only this component draws them.
  useLayoutEffect(() => {
    for (const element of root.current?.querySelectorAll<HTMLElement>('[data-id], [data-page]') ?? []) {
      element.removeAttribute('data-id')
      element.removeAttribute('data-page')
    }
  })
  return (
    <div ref={root} className="nw-embed-body" data-scrolls={doc.kind === 'board' ? undefined : ''} inert>
      {doc.kind === 'board' ? <BoardShown doc={doc} assets={urls} w={w} h={h} /> : wordsAlone(doc) ? <WordsShown doc={doc} assets={urls} /> : <PagesShown doc={doc} assets={urls} w={w} />}
    </div>
  )
})

const more = (count: number, one: string, many: string): ReactNode => (count > 0 ? <p className="nw-embed-more">{`… and ${count.toLocaleString('en')} more ${count === 1 ? one : many}: open the note to read on`}</p> : null)

/** A note's words set to the card's width, its texts one under another in the order they lie. */
function WordsShown({ doc, assets }: { doc: Doc; assets: AssetUrls }) {
  const frames = useMemo(() => doc.pages.flatMap((page) => (doc.page[page]?.free ?? []).flatMap((id) => (doc.block.get(id)?.type === 'frame' ? [doc.block.get(id) as Frame] : [])).sort((a, b) => a.y - b.y || a.x - b.x)), [doc])
  let left = MOST_KIDS
  const texts = frames.map((frame) => {
    const ids = frame.kids.slice(0, left)
    left -= ids.length
    const numbering = listNumbering()
    const marks = new Map<Id, ListMark>()
    for (const id of ids) marks.set(id, numbering.next(doc.block.get(id) as ChildBlock))
    return ids.length === 0 ? null : (
      <div key={frame.id} className="nw-frame nw-embed-text">
        <SomeKids ids={ids} doc={doc} assets={assets} marks={marks} />
      </div>
    )
  })
  return (
    <div style={{ padding: `${mm(ROOM * 0.7)} ${mm(ROOM)}` }}>
      {texts}
      {more(frames.reduce((all, frame) => all + frame.kids.length, 0) - MOST_KIDS, 'paragraph', 'paragraphs')}
    </div>
  )
}

/** A note's pages, one under another, each as wide as the card. */
function PagesShown({ doc, assets, w }: { doc: Doc; assets: AssetUrls; w: number }) {
  const pages = doc.pages.map((id) => sizedPage(doc.page[id])).filter((page): page is SizedPage => page !== undefined)
  return (
    <>
      {pages.slice(0, MOST_PAGES).map((page) => {
        const size = shownSize(doc, page)
        const left = Math.min(0, size.left ?? 0)
        const across = size.w - left
        const scale = w / across
        return (
          <div key={page.id} className="nw-embed-sheet" style={{ height: mm(size.h * scale) }}>
            <div style={{ width: mm(size.w), transform: `scale(${scale}) translate(${mm(-left)})`, transformOrigin: '0 0' }}>
              <PageBox page={{ ...page, w: size.w, h: size.h }} doc={doc} assets={assets} left={size.left} />
            </div>
          </div>
        )
      })}
      {more(pages.length - MOST_PAGES, 'page', 'pages')}
    </>
  )
}

/** A board drawn whole, in the middle of the card. */
function BoardShown({ doc, assets, w, h }: { doc: Doc; assets: AssetUrls; w: number; h: number }) {
  const arrow = `nw-shown-${useId().replace(/[^\w-]/gu, '')}`
  const links = useMemo(() => boardLinks(doc, doc.pages[0]!), [doc])
  const all = useMemo(() => {
    const boxes = (doc.page[doc.pages[0]!]?.free ?? []).map((id) => boxOf(doc.block.get(id) as FreeBlock))
    if (boxes.length === 0) return undefined
    const [x, y] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))]
    return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y }
  }, [doc])
  if (!all) return null
  const scale = Math.min(1, (w - 2 * AROUND) / Math.max(1, all.w), (h - 2 * AROUND) / Math.max(1, all.h))
  if (scale <= 0) return null
  // The part of the board the card shows, the whole of it in its middle.
  const region = { x: all.x + all.w / 2 - w / scale / 2, y: all.y + all.h / 2 - h / scale / 2, w: w / scale, h: h / scale }
  return <BoardDrawn doc={doc} region={region} scale={scale} links={links} assets={assets} arrow={arrow} />
}
