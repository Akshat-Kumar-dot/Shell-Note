// Read-only views of a page and its blocks. Text carries its role and style as
// data attributes (data-role="h1", data-color="red"), and theme.css draws them,
// so the editable frames produce the same attributes and look the same.
// Diagrams are drawn by Mermaid (diagram.ts), handwriting by ink/render.ts;
// math is a placeholder until its phase.
import { isLong, listNumbering, parseInline, type AnyColor, type Block, type ChildBlock, type Doc, type Frame, type FreeBlock, type Id, type Inline, type InkBlock, type ListMark, type Stroke, type TableBlock, type TextBlock, sizedPage, type SizedPage } from '@shellnote/core'
import { createContext, Fragment, memo, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { atSide } from './beside.js'
import { colourProps, isColourCode } from './colours.js'
import { drawDiagram } from './diagram.js'
import { inText, mm, shownSize } from './geometry.js'
import { lookOf, strokeRuns, strokeSignature } from './ink/render.js'
import { safeHref } from './links.js'
import { listMarker } from './markers.js'
import { ownRows, pushDrawn, runMark } from './pushed.js'
import { frameStyle } from './running.js'

/** Where to load each image from, by asset hash (object URLs made by the app). */
export type AssetUrls = Readonly<Record<string, string>>

// ----- inline text ----------------------------------------------------------------

/** Core's inline tree as React elements. */
export function InlineView({ nodes }: { nodes: readonly Inline[] }): ReactNode {
  return nodes.map(inlineNode)
}

function inlineNode(node: Inline, key: number): ReactNode {
  switch (node.t) {
    case 'text':
      return node.v
    case 'code':
      return <code key={key}>{node.v}</code>
    case 'math':
      return (
        <span key={key} className="nw-math-inline" data-tex={node.v}>
          {node.v}
        </span>
      )
    case 'b':
      return (
        <strong key={key}>
          <InlineView nodes={node.c} />
        </strong>
      )
    case 'i':
      return (
        <em key={key}>
          <InlineView nodes={node.c} />
        </em>
      )
    case 's':
      return (
        <s key={key}>
          <InlineView nodes={node.c} />
        </s>
      )
    case 'hl':
      return (
        <mark key={key}>
          <InlineView nodes={node.c} />
        </mark>
      )
    case 'link': {
      const href = safeHref(node.href)
      // An address a note may not hold is shown as plain words.
      if (href === undefined) return <InlineView key={key} nodes={node.c} />
      return (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer">
          <InlineView nodes={node.c} />
        </a>
      )
    }
    case 'color':
      return (
        <span key={key} {...colourProps(node.color)}>
          <InlineView nodes={node.c} />
        </span>
      )
    case 'u':
      return (
        <u key={key}>
          <InlineView nodes={node.c} />
        </u>
      )
    case 'sub':
      return (
        <sub key={key}>
          <InlineView nodes={node.c} />
        </sub>
      )
    case 'sup':
      return (
        <sup key={key}>
          <InlineView nodes={node.c} />
        </sup>
      )
    case 'size':
      return (
        <span key={key} data-size={node.size}>
          <InlineView nodes={node.c} />
        </span>
      )
    case 'font':
      return (
        <span key={key} data-font={node.font}>
          <InlineView nodes={node.c} />
        </span>
      )
  }
}

// ----- blocks ---------------------------------------------------------------------

const HEADING = { h1: 'h1', h2: 'h2', h3: 'h3' } as const

/** Whether words end with a line break, or there are none. */
function endsInBreak(nodes: readonly Inline[]): boolean {
  const last = nodes.at(-1)
  if (!last) return true
  if ('c' in last) return last.c.length > 0 && endsInBreak(last.c)
  return last.v.endsWith('\n')
}

/**
 * One paragraph, heading, list item, to-do or quote. `mark` numbers it within its list. An empty one, or one ending
 * with a line break, is given a break to end it, as the editor gives it: without one the browser draws no line there,
 * and an empty line would print as nothing.
 */
export function TextView({ block, mark }: { block: TextBlock; mark?: ListMark }) {
  const Tag = HEADING[block.role as keyof typeof HEADING] ?? 'p'
  const words = parseInline(block.md)
  return (
    <Tag
      className="nw-text"
      data-id={block.id}
      data-role={block.role}
      data-indent={block.indent || undefined}
      data-size={block.style?.size}
      data-color={block.style?.color}
      data-font={block.style?.font}
      data-align={block.style?.align}
      data-done={block.done ? '' : undefined}
      data-number={mark?.kind === 'ordered' ? listMarker(mark.level, mark.number) : undefined}
      style={{ '--nw-indent': block.indent, ...colourProps(block.style?.color).style } as CSSProperties}
    >
      <InlineView nodes={words} />
      {endsInBreak(words) ? <br /> : null}
    </Tag>
  )
}

export function MathView({ block }: { block: Extract<Block, { type: 'math' }> }) {
  return (
    <div className="nw-math" data-id={block.id}>
      <code>{block.tex}</code>
      {block.value === undefined ? null : <span className="nw-math-value"> = {block.value}</span>}
    </div>
  )
}

/**
 * Diagrams drawn before they are shown, by their source (null for one that could not be drawn): given while a note
 * prints, so that each is drawn at once at its own size, before the pages are measured and printed.
 */
export const DrawnDiagrams = createContext<ReadonlyMap<string, string | null> | undefined>(undefined)

/** A Mermaid diagram, drawn once Mermaid has loaded; its source until then, or when it cannot be drawn. */
export function DiagramView({ block }: { block: Extract<Block, { type: 'diagram' }> }) {
  const ready = useContext(DrawnDiagrams)?.get(block.src)
  const [svg, setSvg] = useState<{ src: string; svg: string }>()
  useEffect(() => {
    if (ready !== undefined) return
    let live = true
    drawDiagram(block.src).then(
      (drawing) => live && setSvg({ src: block.src, svg: drawing }),
      () => live && setSvg(undefined),
    )
    return () => {
      live = false
    }
  }, [block.src, ready])
  const shown = ready !== undefined ? (ready ?? undefined) : svg?.src === block.src ? svg.svg : undefined
  return (
    <figure className="nw-diagram" data-id={block.id} data-drawn={shown === undefined ? undefined : ''}>
      {/* Mermaid's strict mode cleans what it draws: no HTML, scripts or links from the source. */}
      {shown === undefined ? <pre>{block.src}</pre> : <div className="nw-diagram-svg" dangerouslySetInnerHTML={{ __html: shown }} />}
    </figure>
  )
}

/**
 * A picture and its caption. In a frame's text, the picture has the width it
 * was given, or its own size up to the frame's width, on a line of its own or
 * at one side with the words beside it; placed on the page, it fills its box and the
 * caption hangs below. `caption` replaces the read-only caption, such as with
 * an editor for it.
 */
export function ImageView({ block, doc, assets, caption }: { block: Extract<Block, { type: 'image' }>; doc: Doc; assets: AssetUrls; caption?: ReactNode }) {
  const url = assets[block.asset]
  const size = 'parent' in block ? inText(block, doc.asset[block.asset]) : undefined
  return (
    <figure className="nw-image" data-id={block.id} data-wrap={'parent' in block ? block.wrap : undefined} style={size?.figure}>
      <div className="nw-image-pic" style={size?.picture}>
        {url ? <img src={url} alt={block.alt ?? ''} draggable={false} /> : <span className="nw-image-missing">{block.alt ?? 'Picture'}</span>}
      </div>
      {caption !== undefined ? caption : block.caption ? (
        <figcaption className="nw-caption">
          <InlineView nodes={parseInline(block.caption)} />
        </figcaption>
      ) : null}
    </figure>
  )
}

/** A share of a width, in thousandths, for CSS. */
const share = (thousandths: number): string => `${thousandths / 10}%`

/**
 * A table: its cells as formatted words, the first row as a header when it is one, and its caption under it; as wide, in
 * the columns, the rows and the look it was given, as the editor draws it (frame/tableView.ts).
 */
export function TableView({ block }: { block: TableBlock }) {
  return (
    <figure className="nw-table" data-id={block.id}>
      <div className="nw-grid" data-look={block.look ?? 'grid'} style={{ width: share(block.width ?? 1000), ...(block.left === undefined ? {} : { marginLeft: share(block.left) }) }}>
        <table aria-description={block.alt}>
          {block.cols ? (
            <colgroup>
              {block.cols.map((width, c) => (
                <col key={c} style={{ width: share(width) }} />
              ))}
            </colgroup>
          ) : null}
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r} style={block.heights?.[r] ? { height: mm(block.heights[r]) } : undefined}>
                {row.map((md, c) => {
                  const Cell = r === 0 && block.head ? 'th' : 'td'
                  return (
                    <Cell key={c}>
                      <InlineView nodes={parseInline(md)} />
                    </Cell>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {block.caption ? (
        <figcaption className="nw-caption">
          <InlineView nodes={parseInline(block.caption)} />
        </figcaption>
      ) : null}
    </figure>
  )
}

/** A stroke's colour for CSS: a colour code as it is, a named colour through the theme's token; a highlighter's own, lighter ones. */
export const inkColour = (color: AnyColor, highlighter = false): string => (isColourCode(color) ? color : `var(--nw-${highlighter ? 'hl-' : ''}${color})`)

/**
 * Handwriting: each stroke a line through its points, as wide as its pen
 * pressed (ink/render.ts). A see-through stroke is one group, so where its
 * pieces meet it is no darker. Highlighter strokes sit in a layer of their
 * own, multiplied with what is behind them, so the words they mark show
 * through, as on paper.
 *
 * The drawing is the size of the page, at the page's own scale, held still
 * against the page however the block's box grows or moves its corner as
 * strokes join it: a new letter adds its own lines, and the letters before it
 * are never drawn again (they would land a hair off and flicker). A board has
 * no page size: it gives an area of its own round the block (`page.x`, `page.y`).
 * Nor is any stroke drawn again when the block only moves, as handwriting beside words does with each line typed above
 * it: the drawing moves as it is, and what it moved by is kept for as long as it shows.
 *
 * The strokes are drawn in parts of a few each (InkPart), and a part is drawn again only when one of its strokes
 * changed: a stroke added draws the last part, never all the block holds, so a page scribbled on and on keeps the pen
 * as quick as on an empty one.
 */
export const InkView = memo(function InkView({ block, page }: { block: InkBlock; page: { w: number; h: number; x?: number; y?: number } }) {
  const [drawnAt, setDrawnAt] = useState({ strokes: block.strokes, x: block.x, y: block.y, dx: 0, dy: 0 })
  let at = drawnAt
  if (at.strokes !== block.strokes || at.x !== block.x || at.y !== block.y) {
    const moved = at.strokes === block.strokes
    at = { strokes: block.strokes, x: block.x, y: block.y, dx: at.dx + (moved ? block.x - at.x : 0), dy: at.dy + (moved ? block.y - at.y : 0) }
    setDrawnAt(at)
  }
  // The block's corner in the drawing.
  const [x, y] = [block.x - at.dx, block.y - at.dy]
  const under: DrawnStroke[] = []
  const over: DrawnStroke[] = []
  // Each stroke's drawing keyed by what it is in the drawing, not its place in the block, so erasing one draws no other again.
  const seen = new Map<string, number>()
  block.strokes.forEach((stroke) => {
    const look = lookOf(stroke.tool)
    const signature = strokeSignature(stroke, x, y)
    const twin = seen.get(signature) ?? 0
    seen.set(signature, twin + 1)
    const drawn: DrawnStroke = { key: twin === 0 ? signature : `${signature}#${twin}`, stroke, colour: inkColour(stroke.color, look.under), opacity: look.opacity === 1 ? undefined : look.opacity }
    ;(look.under ? under : over).push(drawn)
  })
  const parts = (drawn: readonly DrawnStroke[]): ReactNode[] => {
    const out: ReactNode[] = []
    for (let i = 0; i < drawn.length; i += STROKES_A_PART) out.push(<InkPart key={i} strokes={drawn.slice(i, i + STROKES_A_PART)} dx={x} dy={y} />)
    return out
  }
  const [x0, y0] = [page.x === undefined ? 0 : page.x - at.dx, page.y === undefined ? 0 : page.y - at.dy]
  const box = `${x0} ${y0} ${page.w} ${page.h}`
  // The page's corner, from the block's: where the page-sized drawing sits inside the block's box.
  const place: CSSProperties = { left: mm(x0 - x), top: mm(y0 - y), width: mm(page.w), height: mm(page.h) }
  const lines = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const
  return (
    <>
      {under.length > 0 ? (
        <svg className="nw-ink nw-ink-under" data-id={block.id} viewBox={box} style={place} aria-hidden {...lines}>
          {parts(under)}
        </svg>
      ) : null}
      {over.length > 0 ? (
        <svg className="nw-ink" data-id={block.id} viewBox={box} style={place} aria-label={block.text ?? 'Handwriting'} {...lines}>
          {parts(over)}
        </svg>
      ) : null}
    </>
  )
})

/** How many strokes a part of a block's ink holds (InkView). */
const STROKES_A_PART = 32

/** One stroke as it is drawn: its key among the block's strokes, its colour and how see-through it is. */
interface DrawnStroke {
  key: string
  stroke: Stroke
  colour: string
  opacity: number | undefined
}

const sameDrawn = (a: readonly DrawnStroke[], b: readonly DrawnStroke[]): boolean =>
  a.length === b.length &&
  a.every((one, i) => {
    const other = b[i]!
    return one.stroke === other.stroke && one.key === other.key && one.colour === other.colour && one.opacity === other.opacity
  })

/** A part of a block's ink: a few of its strokes, each one group of lines, drawn again only when one of them changed. */
const InkPart = memo(
  function InkPart({ strokes, dx, dy }: { strokes: readonly DrawnStroke[]; dx: number; dy: number }) {
    return strokes.map(({ key, stroke, colour, opacity }) => (
      <g key={key} stroke={colour} opacity={opacity}>
        {strokeRuns(stroke, dx, dy).map((run) => (
          <path key={run.width} d={run.d} strokeWidth={run.width} />
        ))}
      </g>
    ))
  },
  (a, b) => a.dx === b.dx && a.dy === b.dy && sameDrawn(a.strokes, b.strokes),
)

/** One block of a column of text, numbered within its list by `mark`. */
export function ChildView({ block, doc, assets, mark }: { block: ChildBlock; doc: Doc; assets: AssetUrls; mark: ListMark }) {
  switch (block.type) {
    case 'text':
      return <TextView block={block} mark={mark} />
    case 'math':
      return <MathView block={block} />
    case 'diagram':
      return <DiagramView block={block} />
    case 'image':
      return <ImageView block={block} doc={doc} assets={assets} />
    case 'table':
      return <TableView block={block} />
    default:
      return null
  }
}

/** Room that takes what follows it down to the next page's top, or a little up, where the room under the block above reaches past the page's foot. */
function Pushed({ by }: { by: number | undefined }): ReactNode {
  if (by === undefined) return null
  // Never without a height, so that the room above it and below it stay two.
  const height = Math.max(26, by)
  return <div className="nw-push" style={{ height: mm(height), marginTop: mm(by - height) }} aria-hidden />
}

const NO_MARK: ListMark = { kind: '', level: 0, number: 0, starts: false }

/**
 * Some of a text's blocks, one after another as they lie in it, their lists numbered already: for a page that draws only
 * the part of a text it shows. The room kept above the first is where they are put; `pushed` gives the room that takes
 * another down to the next page's top, where the browser has no rows of its own (pushed.ts).
 */
export function SomeKids({ ids, doc, assets, marks, pushed }: { ids: readonly Id[]; doc: Doc; assets: AssetUrls; marks: ReadonlyMap<Id, ListMark>; pushed?: (id: Id) => number | undefined }): ReactNode {
  return ids.map((id, i) => {
    const kid = doc.block.get(id) as ChildBlock | undefined
    if (!kid) return null
    return (
      <Fragment key={id}>
        {i > 0 && pushed ? <Pushed by={pushed(id)} /> : null}
        {kid.above && (i > 0 || atSide(kid)) ? <div className="nw-above" style={{ height: mm(kid.above) }} aria-hidden /> : null}
        <ChildView block={kid} doc={doc} assets={assets} mark={marks.get(id) ?? NO_MARK} />
      </Fragment>
    )
  })
}

/**
 * A column of text: its blocks in order, with lists numbered as the exports number them, and the room kept above any.
 * `look` places it, and gives a text that runs on through pages its rows (running.ts): as pages one below another
 * with nothing between, when it is left out.
 */
export function FrameView({ frame, doc, assets, look = frameStyle(doc, frame) }: { frame: Frame; doc: Doc; assets: AssetUrls; look?: ReturnType<typeof frameStyle> }) {
  const numbering = listNumbering()
  const drawn = useRef<HTMLDivElement>(null)
  // In a browser with no rows of its own, what would lie across a page's foot goes to the next page (pushed.ts).
  useLayoutEffect(() => {
    if (drawn.current && !ownRows()) pushDrawn(doc, frame, drawn.current)
  })
  return (
    <div ref={drawn} className="nw-frame nw-free" data-id={frame.id} data-run={runMark(look.run)} style={look.style}>
      {frame.kids.map((id) => {
        const kid = doc.block.get(id) as ChildBlock | undefined
        if (!kid) return null
        // Room kept above a block, as the editor draws it (frame/schema.ts, aboveRoom).
        return (
          <Fragment key={id}>
            {kid.above ? <div className="nw-above" style={{ height: mm(kid.above) }} aria-hidden /> : null}
            <ChildView block={kid} doc={doc} assets={assets} mark={numbering.next(kid)} />
          </Fragment>
        )
      })}
    </div>
  )
}

/** How to draw a block placed on the page instead of the read-only view, such as an editable one. */
export type FreeRenderer = (block: FreeBlock) => ReactNode

/** A block placed on the page with its own position and size. */
export function FreeView({ block, doc, assets }: { block: FreeBlock; doc: Doc; assets: AssetUrls }) {
  if (block.type === 'frame') return <FrameView frame={block} doc={doc} assets={assets} />
  const box: CSSProperties = { left: mm(block.x), top: mm(block.y), width: mm(block.w), height: mm(block.h) }
  return (
    <div className="nw-free" data-free={block.type} data-behind={block.type === 'image' && 'page' in block && block.behind ? '' : undefined} style={box}>
      <PlacedView block={block} doc={doc} assets={assets} />
    </div>
  )
}

/** Whether a picture on a page lies behind its text: the page then keeps what lies on it together, over its paper (theme.css). */
export const hasBehind = (doc: Doc, page: SizedPage): boolean =>
  page.free.some((id) => {
    const block = doc.block.get(id)
    return block?.type === 'image' && 'page' in block && block.behind === true
  })

/** A page's size when a block's page cannot be found: A4. */
const A4 = { w: 21000, h: 29700 }

/** The areas handwriting is drawn in on long pages, one for each size, so a drawing is given the same area again. */
const inkAreas = new Map<string, { w: number; h: number; x?: number }>()

/**
 * The area handwriting is drawn in: its page; on a note's long page, the page as it is drawn, in whole sheets of its
 * paper, from left of its paper's edge when it has grown left, so that the area changes only when the page grows past
 * a whole sheet, and the handwriting is not drawn again each time the page grows a little.
 */
function inkArea(doc: Doc, page: SizedPage | undefined): { w: number; h: number; x?: number } {
  if (!page) return A4
  if (!isLong(page)) return page
  const size = shownSize(doc, page)
  const x = size.left === undefined ? 0 : Math.floor(size.left / page.w) * page.w
  const w = Math.ceil(size.w / page.w) * page.w - x
  const h = Math.ceil(size.h / page.h) * page.h
  const key = `${x},${w}x${h}`
  let area = inkAreas.get(key)
  if (!area) inkAreas.set(key, (area = { w, h, ...(x === 0 ? {} : { x }) }))
  return area
}

/** What a block placed on the page shows inside its box. */
export function PlacedView({ block, doc, assets }: { block: Exclude<FreeBlock, { type: 'frame' }>; doc: Doc; assets: AssetUrls }) {
  switch (block.type) {
    case 'math':
      return <MathView block={block} />
    case 'diagram':
      return <DiagramView block={block} />
    case 'image':
      return <ImageView block={block} doc={doc} assets={assets} />
    case 'ink':
      return <InkView block={block} page={inkArea(doc, sizedPage(doc.page[block.page]))} />
    case 'node':
      // A node belongs to a board, which a page view never draws.
      return null
  }
}

/**
 * One page at its real size, with its free blocks drawn back to front, by
 * `render` when it is given; then `children`, such as a Select box, on top.
 * With `near`, only the blocks it takes are drawn: a long page's near the screen.
 * With `left`, a sheet endless every way grown left of its paper's edge: the
 * paper drawn on as far left, its lines and dots in step with the rest, while
 * the page's own box still begins at the paper's edge, where 0 across is.
 * With `text`, a text runs on from the page (`from`), so it is not cut off at the page's foot, or runs over it (`over`);
 * the page's paper is then drawn apart, behind the text. `under` is drawn under the page's blocks.
 */
export function PageBox({ page, doc, assets, render, near, left, text, under, children }: { page: SizedPage; doc: Doc; assets: AssetUrls; render?: FreeRenderer | undefined; near?: ((block: FreeBlock) => boolean) | undefined; left?: number | undefined; text?: { from: boolean; over: boolean } | undefined; under?: ReactNode; children?: ReactNode }) {
  const grown = left !== undefined && left < 0
  return (
    <div className="nw-page" data-page={page.id} data-bg={page.bg} data-left={grown ? '' : undefined} data-behind={hasBehind(doc, page) ? '' : undefined} data-from={text?.from ? '' : undefined} data-over={text?.over ? '' : undefined} style={{ width: mm(page.w), height: mm(page.h) }}>
      {grown ? <div className="nw-page-left" style={{ left: mm(left), width: mm(-left) }} aria-hidden /> : null}
      {under}
      {page.free.map((id) => {
        const block = doc.block.get(id) as FreeBlock | undefined
        if (!block || (near && !near(block))) return null
        return render ? <Fragment key={id}>{render(block)}</Fragment> : <FreeView key={id} block={block} doc={doc} assets={assets} />
      })}
      {children}
    </div>
  )
}
