// From document units to the screen. A page is drawn at its real size in CSS
// millimetres and scaled as a whole for zoom, so positions inside a page need
// no arithmetic: x = 2000 is simply left: 20mm.
import { BESIDE_WIDTH, drawnSize, isLong, longPageOf, MARGIN, ROOM_SHARE, type Asset, type Doc, type DrawnSize, type Id, type SizedPage } from '@shellnote/core'

/** Document units (0.01 mm) as a CSS length. */
export const mm = (units: number): string => `${units / 100}mm`

/**
 * How far down each long page's texts reach as they are drawn, in document units, measured by the page view: a text's
 * own height (h) is a cache that can be behind what is drawn, as for a note an assistant wrote, or one last typed in
 * on another computer, and it is written only when the text is next changed.
 */
const textFeet = new Map<Id, number>()

/** Keep how far down a long page's texts reach as drawn. True when it changed by more than 1 mm. */
export function keepTextFoot(page: Id, foot: number): boolean {
  if (Math.abs((textFeet.get(page) ?? 0) - foot) <= 100) return false
  textFeet.set(page, foot)
  return true
}

/**
 * The size a page is drawn at: core's drawnSize, and a long page tall enough besides for its texts as they are drawn,
 * with its room to go on below them.
 */
export function shownSize(doc: Doc, page: SizedPage): DrawnSize {
  const size = drawnSize(doc, page)
  const foot = isLong(page) ? textFeet.get(page.id) : undefined
  if (foot === undefined) return size
  const h = Math.max(size.h, foot + Math.round(page.h / ROOM_SHARE))
  return h === size.h ? size : { ...size, h }
}

/**
 * How many document units one screen pixel spans on a page drawn in `sheet`: the page's drawn width over its width on
 * the screen. A note's long page is drawn at the size of what lies on it (shownSize), wider than its paper when it is
 * endless across.
 */
export function unitsPerPx(doc: Doc, page: SizedPage, sheet: Element): number {
  return shownSize(doc, page).w / sheet.getBoundingClientRect().width
}

/** CSS fixes 96 pixels to the inch, so a millimetre is 96 / 25.4 pixels. */
export const PX_PER_MM = 96 / 25.4

/** Document units to CSS pixels at a zoom. */
export const px = (units: number, zoom = 1): number => (units / 100) * PX_PER_MM * zoom

/** Space between pages, and around them, in screen pixels: room for the bar above each page (PageView). */
export const PAGE_GAP = 32

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 4
/** The zoom levels the buttons step through. */
export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4] as const

export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))

/** A sheet fitted to its window is never shown bigger than this: past it, the sheet keeps this size, in the middle. */
export const FIT_MAX_ZOOM = 1.5

/**
 * The zoom at which a sheet `width` units wide fills `room` screen pixels across (Fit width): a hair under, so that
 * rounding never asks for a scroll bar across; never past FIT_MAX_ZOOM, never under MIN_ZOOM.
 */
export function fitZoom(room: number, width: number): number {
  if (!(room > 0) || !(width > 0)) return 1
  return Math.min(FIT_MAX_ZOOM, Math.max(MIN_ZOOM, (room - 0.5) / px(width)))
}

/**
 * Whether a note shows as one sheet: one long page (the endless view), or its pages with no breaks between them (the
 * seamless view). Fit width is for such a sheet; a board has its whole board instead.
 */
export const oneSheet = (doc: Doc): boolean => doc.kind !== 'board' && (longPageOf(doc) !== undefined || doc.view === 'seamless')

/** The next zoom step in or out from the current zoom. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const next = direction > 0 ? ZOOM_STEPS.find((step) => step > zoom + 1e-9) : [...ZOOM_STEPS].reverse().find((step) => step < zoom - 1e-9)
  return next ?? (direction > 0 ? MAX_ZOOM : MIN_ZOOM)
}

/**
 * Which pages to draw: the ones that overlap the visible band of the scroll
 * area, plus `overscan` pages either side so that scrolling never shows a
 * blank page. Heights are on-screen pixels; pages are stacked `above` the
 * first (PAGE_GAP, or none for one sheet), and `gap` between two (none in the
 * seamless view).
 */
export function pagesInView(heights: readonly number[], scrollTop: number, viewport: number, overscan = 1, gap = PAGE_GAP, above = PAGE_GAP): { first: number; last: number } {
  if (heights.length === 0) return { first: 0, last: -1 }
  const top = scrollTop
  const bottom = scrollTop + viewport
  let y = above
  let first = -1
  let last = -1
  heights.forEach((h, i) => {
    if (y + h >= top && y <= bottom) {
      if (first === -1) first = i
      last = i
    }
    y += h + gap
  })
  // Scrolled into a gap below every page: show the last one.
  if (first === -1) first = last = top <= above ? 0 : heights.length - 1
  return { first: Math.max(0, first - overscan), last: Math.min(heights.length - 1, last + overscan) }
}

/** A height cut into strips of `step`, one below another, the last one what is left: a long page, measured. */
export function strips(height: number, step: number): number[] {
  const count = Math.max(1, Math.ceil(height / step))
  return Array.from({ length: count }, (_, i) => Math.min(step, height - i * step))
}

/** The page at a height in the scroll area (on-screen pixels): the one there, or the nearer one when y is in a gap. */
export function pageAt(heights: readonly number[], y: number, gap = PAGE_GAP, above = PAGE_GAP): number {
  let top = above
  for (let i = 0; i < heights.length; i++) {
    const bottom = top + heights[i]!
    if (y < bottom + gap / 2) return i
    top = bottom + gap
  }
  return Math.max(0, heights.length - 1)
}

/**
 * The size of a picture in a frame's text: its pixels at 96 to the inch, but
 * no wider than the frame, no taller than a page's writing area with room for a
 * caption (`--nw-most`, on a note's pages), and its own shape while it loads. A
 * picture that gives no size is as wide as the frame.
 */
export function inFrameSize(asset: Asset | undefined): { width: string; aspectRatio?: string } {
  if (!asset?.w || !asset.h) return { width: '100%' }
  const wide = `${Math.round((asset.w * 2540) / 96) / 100}mm`
  return { width: `min(100%, ${wide}, var(--nw-most, 100000mm) * ${Math.round((asset.w / asset.h) * 10000) / 10000})`, aspectRatio: `${asset.w} / ${asset.h}` }
}

/** A picture's widths in a text (version 10): its share of it, or its own size; one with words beside it is as wide as its figure. */
export function inText({ width, wrap }: { width?: number | null | undefined; wrap?: 'left' | 'right' | null | undefined }, asset: Asset | undefined): { figure?: { width: string }; picture: { width: string; aspectRatio?: string } } {
  const own = inFrameSize(asset)
  const shape = own.aspectRatio === undefined ? {} : { aspectRatio: own.aspectRatio }
  const most = own.aspectRatio === undefined ? '' : `, var(--nw-most, 100000mm) * ${Math.round((asset!.w! / asset!.h!) * 10000) / 10000}`
  const share = width ?? undefined
  const across = share === undefined ? (wrap ? `min(${BESIDE_WIDTH / 10}%, ${own.width})` : own.width) : most === '' ? `${share / 10}%` : `min(${share / 10}%${most})`
  return wrap ? { figure: { width: across }, picture: { width: '100%', ...shape } } : { picture: { width: across, ...shape } }
}

/** A frame made on bare paper is at least 50 mm wide, and its first line sits on the point. */
const MIN_FRAME_WIDTH = 5000
const HALF_LINE = 300

/**
 * Where a frame made at a point of bare paper goes, in document units: its
 * first line on the point, reaching to the paper's right margin, at least 50 mm
 * wide and on the page as it is drawn (`width`: a long page endless every way is
 * drawn wider than its paper, and a frame made past the paper's edge stays
 * where it was made; `from`: where it is drawn from, left of the paper's edge
 * when it has grown left, where a frame made is as wide as from the paper's
 * edge to its right margin).
 */
export function frameSpotAt(page: SizedPage, x: number, y: number, width = page.w, from = 0): { x: number; y: number; w: number } {
  const w = Math.max(MIN_FRAME_WIDTH, page.w - MARGIN - Math.max(0, x))
  return { x: Math.max(from, Math.min(x, width - w)), y: Math.max(0, y - HALF_LINE), w }
}
