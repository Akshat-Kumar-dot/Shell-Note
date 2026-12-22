// A note's thumbnail: a small picture of its first page, drawn straight from
// the note's own blocks on a canvas, with no screenshot library. It is only a
// picture, 240 pixels wide, never a second copy of the note. Text is drawn line
// by line at the page's own sizes, with its marks (textLayout.ts), pictures
// from their bytes, tables as grids, handwriting as its strokes, and a diagram
// as a box: enough to know a page at a glance.
import { BESIDE_WIDTH, runsOn, SHARE_TOTAL, sizedPage, toRuns, writingArea, type Block, type Color, type Doc, type TextBlock } from '@shellnote/core'
import { NAMED_HEX } from '@shellnote/editor'
import { drawBoardPicture } from './boardPicture.js'
import { fontStyle, layoutRuns, LINE, SIZE_FACTOR, tableColumns, type Line, type Look } from './textLayout.js'

/** The thumbnail's width in pixels; its height follows the page's shape. */
export const THUMB_WIDTH = 240

/** Document units (0.01 mm) in one typographic point. */
const POINT = 35.28
/** Headings, as theme.css draws them: 11 pt text scaled up. */
const ROLES: Partial<Record<TextBlock['role'], number>> = { h1: 1.9, h2: 1.5, h3: 1.25 }

/** The widest a cover's small picture is, in pixels: twice a card's width, for a sharp picture on a sharp screen. */
const COVER_WIDTH = 480

/** A note's cover picture, made small for its card. Resolves to undefined when the browser cannot read it. */
export async function drawCover(picture: Blob): Promise<Blob | undefined> {
  try {
    const bitmap = await createImageBitmap(picture)
    const scale = Math.min(1, COVER_WIDTH / bitmap.width)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return await new Promise((resolve) => canvas.toBlob((made) => resolve(made ?? undefined), 'image/webp', 0.86))
  } catch {
    return undefined
  }
}

/**
 * Draw page 1 of a note as a small picture; a board, whose endless page has no first sheet, as the whole of it
 * (boardPicture.ts). Resolves to undefined when the browser cannot draw one.
 */
export async function drawThumbnail(doc: Doc, blob: (hash: string) => Blob | undefined): Promise<Blob | undefined> {
  const page = sizedPage(doc.page[doc.pages[0] ?? ''])
  if (!page) return doc.kind === 'board' ? drawBoardPicture(doc, blob) : undefined
  const scale = THUMB_WIDTH / page.w
  const canvas = document.createElement('canvas')
  canvas.width = THUMB_WIDTH
  canvas.height = Math.round(page.h * scale)
  const g = canvas.getContext('2d')
  if (!g) return undefined
  const css = getComputedStyle(document.documentElement)
  const token = (name: string, fallback: string): string => css.getPropertyValue(`--nw-${name}`).trim() || fallback
  // The paper here is always white: the named colours as they are on white paper, whatever the screen shows now.
  const colour = (value: string | undefined): string => (value === undefined ? NAMED_HEX.ink : value.startsWith('#') ? value : (NAMED_HEX[value as Color] ?? NAMED_HEX.ink))
  const px = (units: number): number => units * scale

  // The paper, always white, and its lines, squares or dots.
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.fillStyle = g.strokeStyle = '#c9d7e8'
  g.lineWidth = 0.5
  if (page.bg === 'ruled') for (let y = 800; y < page.h; y += 800) g.fillRect(0, px(y), canvas.width, 0.6)
  if (page.bg === 'grid') {
    for (let y = 500; y < page.h; y += 500) g.fillRect(0, px(y), canvas.width, 0.4)
    for (let x = 500; x < page.w; x += 500) g.fillRect(px(x), 0, 0.4, canvas.height)
  }
  if (page.bg === 'dots') for (let y = 500; y < page.h; y += 500) for (let x = 500; x < page.w; x += 500) g.fillRect(px(x) - 0.4, px(y) - 0.4, 0.8, 0.8)

  const family = (font: string | undefined): string => token(fontStyle(font), 'system-ui, sans-serif')
  const fontOf = (look: Look): string => `${look.italic ? 'italic ' : ''}${look.bold ? 700 : 400} ${look.size}px ${family(look.font)}`
  const measure = (text: string, look: Look): number => {
    g.font = fontOf(look)
    return g.measureText(text).width
  }
  const normal = px(11 * POINT)
  /** Lines of words drawn at a top-left corner, each line placed by `left`, with every piece's own look. */
  const drawLines = (laid: readonly Line[], top: number, left: (line: Line, i: number) => number): void => {
    g.textBaseline = 'top'
    let y = top
    for (const [i, line] of laid.entries()) {
      const x0 = left(line, i)
      for (const piece of line.pieces) {
        const x = x0 + piece.x
        const py = y + piece.shift
        if (piece.highlight) {
          g.fillStyle = '#fff1a1'
          g.fillRect(x, py, piece.width, piece.size * 1.15)
        }
        g.font = fontOf(piece)
        g.fillStyle = colour(piece.color)
        g.fillText(piece.text, x, py)
        const thick = Math.max(0.4, piece.size / 14)
        if (piece.underline) g.fillRect(x, py + piece.size * 1.02, piece.width, thick)
        if (piece.strike) g.fillRect(x, py + piece.size * 0.55, piece.width, thick)
      }
      y += line.height
    }
  }
  const picture = async (hash: string, x: number, y: number, w: number, h: number): Promise<void> => {
    const bytes = blob(hash)
    if (bytes) {
      try {
        const bitmap = await createImageBitmap(bytes)
        g.drawImage(bitmap, x, y, w, h)
        bitmap.close()
        return
      } catch {
        // Not a picture the browser can read: a grey box, as on the page.
      }
    }
    g.fillStyle = '#e3e6ea'
    g.fillRect(x, y, w, h)
  }
  const box = (x: number, y: number, w: number, h: number, label: string): void => {
    g.strokeStyle = '#b9c0ca'
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
    g.fillStyle = '#8a9099'
    g.font = `${Math.max(4, Math.min(9, h / 4))}px ${family('sans')}`
    g.fillText(label, x + 3, y + Math.min(h - 3, 10))
  }

  /** A picture's width and height in a text `w` wide, as the page draws it: its share of the text, or its own size. */
  const pictureIn = (block: Extract<Block, { type: 'image' }>, w: number): { width: number; height: number } => {
    const { width: share, wrap } = 'parent' in block ? block : {}
    const asset = doc.asset[block.asset]
    const most = (w * (share ?? (wrap ? BESIDE_WIDTH : SHARE_TOTAL))) / SHARE_TOTAL
    const width = share === undefined && asset?.w ? Math.min(most, px((asset.w * 2540) / 96)) : most
    return { width, height: asset?.w && asset.h ? (width * asset.h) / asset.w : width * 0.6 }
  }

  /**
   * One block in a frame, drawn at the top-left corner given, its words beside the pictures at the text's sides
   * (`taken`: how much one side's pictures take at a height); returns its height in pixels.
   */
  const child = async (block: Block, x: number, y: number, w: number, taken: (side: 'left' | 'right', at: number) => number = () => 0): Promise<number> => {
    switch (block.type) {
      case 'text': {
        const size = normal * SIZE_FACTOR[block.style?.size ?? 'm'] * (ROLES[block.role] ?? 1)
        const indent = px(block.indent * 600) + (block.role === 'li' || block.role === 'oli' || block.role === 'todo' ? size * 1.2 : 0)
        const look: Look = { size, font: fontStyle(block.style?.font), bold: ROLES[block.role] !== undefined, italic: block.role === 'quote', color: block.style?.color }
        const quote = block.role === 'quote' ? size : 0
        const beside = (side: 'left' | 'right', line: number): number => taken(side, y + line * size * LINE)
        const laid = layoutRuns(toRuns(block.md), look, normal, (line) => Math.max(10, w - indent - quote - beside('left', line) - beside('right', line)), measure)
        const height = laid.reduce((sum, line) => sum + line.height, 0) || size * LINE
        const from = x + beside('left', 0)
        g.fillStyle = colour(block.style?.color)
        g.textBaseline = 'top'
        if (block.role === 'li') {
          g.font = fontOf(look)
          g.fillText('•', from + px(block.indent * 600), y)
        }
        if (block.role === 'todo') g.strokeRect(from + px(block.indent * 600) + 0.5, y + size * 0.15, size * 0.8, size * 0.8)
        if (block.role === 'quote') g.fillRect(from, y, 1, height)
        const align = block.style?.align ?? 'left'
        drawLines(laid, y, (line, i) => {
          const [left, right] = [x + beside('left', i), x + w - beside('right', i)]
          return align === 'center' ? (left + right - line.width) / 2 : align === 'right' ? right - line.width : left + indent + quote
        })
        return height + size * 0.35
      }
      case 'math': {
        const size = px(11 * POINT) * 1.1
        g.font = `italic ${size}px ${family('serif')}`
        g.fillStyle = colour(undefined)
        g.textBaseline = 'top'
        g.fillText(block.tex, x + size, y, Math.max(10, w - size))
        return size * 1.8
      }
      case 'image': {
        const { width, height } = pictureIn(block, w)
        await picture(block.asset, x + (w - width) / 2, y, width, height)
        return height + px(300)
      }
      case 'table': {
        const size = px(11 * POINT) * 0.9
        const rowHeight = size * 1.7
        // Its own width and column widths, and its look, as the page draws them (theme.css).
        const { width: across, edges } = tableColumns(block, w)
        const from = x + (w * (block.left ?? 0)) / 1000
        const looks = block.look
        const plain: Look = { size, font: 'sans', bold: false, italic: false, color: undefined }
        g.textBaseline = 'top'
        let top = y
        block.rows.forEach((row, r) => {
          const tall = Math.max(rowHeight, px(block.heights?.[r] ?? 0))
          const header = r === 0 && looks === 'header'
          const fill = header ? '#1f4e8c' : looks === 'banded' && r % 2 === 1 ? '#eef2f7' : r === 0 && block.head === true && looks !== 'lines' ? '#f1f4f8' : undefined
          if (fill) {
            g.fillStyle = fill
            g.fillRect(from, top, across, tall)
          }
          row.forEach((md, c) => {
            const left = from + edges[c]!
            const cell = edges[c + 1]! - edges[c]!
            if (looks === undefined || looks === 'banded') {
              g.strokeStyle = looks === 'banded' ? '#dde2e8' : '#b9c0ca'
              g.strokeRect(left + 0.5, top + 0.5, cell, tall)
            }
            // One line of a cell's words, with their marks, cut at the cell's edge.
            const first = layoutRuns(toRuns(md), { ...plain, bold: header || (r === 0 && block.head === true), color: header ? '#ffffff' : undefined }, normal, cell - size * 0.8, measure)[0]
            if (!first) return
            g.save()
            g.beginPath()
            g.rect(left, top, cell, tall)
            g.clip()
            drawLines([first], top + size * 0.35, () => left + size * 0.4)
            g.restore()
          })
          // Lines between rows only, for these looks; heavier at the top and bottom of the lines look.
          if (looks === 'lines' || looks === 'header') {
            const rule = (at: number, heavy: boolean): void => {
              g.fillStyle = heavy ? '#1d1d22' : '#c9d0d9'
              g.fillRect(from, at, across, heavy ? 1.2 : 0.7)
            }
            if (r === 0 && looks === 'lines') rule(top, true)
            rule(top + tall, looks === 'lines' && r === block.rows.length - 1)
          }
          top += tall
        })
        return top - y + px(300)
      }
      case 'diagram': {
        const height = px(3000)
        box(x, y, w, height, 'Diagram')
        return height + px(300)
      }
      default:
        return 0
    }
  }

  // The pictures that lie behind the text first, under everything else.
  const behind = (id: string): boolean => {
    const block = doc.block.get(id)
    return block?.type === 'image' && 'page' in block && block.behind === true
  }
  for (const id of [...page.free.filter(behind), ...page.free.filter((one) => !behind(one))]) {
    const block = doc.block.get(id)
    if (!block || !('page' in block)) continue
    const x = px(block.x)
    const y = px(block.y)
    const w = px(block.w)
    const h = px(block.h)
    if (block.type === 'frame') {
      // A text that runs on to page 2 stops at page 1's foot, as on the page.
      const foot = runsOn(doc, block) ? px(writingArea(page).bottom) : canvas.height
      g.save()
      g.beginPath()
      g.rect(0, 0, canvas.width, foot)
      g.clip()
      let at = y
      // The pictures at the text's sides: how far across each reaches, and down to where.
      const sides: { side: 'left' | 'right'; across: number; foot: number }[] = []
      const taken = (side: 'left' | 'right', height: number): number => Math.max(0, ...sides.filter((one) => one.side === side && one.foot > height + 0.5).map((one) => one.across))
      for (const kid of block.kids) {
        const inner = doc.block.get(kid)
        if (!inner || at > foot) break
        if (inner.type === 'image' && 'parent' in inner && inner.wrap) {
          const { wrap } = inner
          const { width, height } = pictureIn(inner, w)
          const top = Math.max(at, ...sides.filter((one) => one.side === wrap).map((one) => one.foot))
          await picture(inner.asset, wrap === 'left' ? x : x + w - width, top, width, height)
          sides.push({ side: wrap, across: width + px(400), foot: top + height + px(155) })
          continue
        }
        if (inner.type !== 'text') at = Math.max(at, ...sides.map((one) => one.foot))
        at += await child(inner, x, at, w, taken)
      }
      g.restore()
    } else if (block.type === 'image') {
      await picture(block.asset, x, y, w, h)
    } else if (block.type === 'math') {
      await child(block, x, y + h / 4, w)
    } else if (block.type === 'diagram') {
      box(x, y, w, h, 'Diagram')
    } else if (block.type === 'ink') {
      for (const stroke of block.strokes) {
        g.strokeStyle = colour(stroke.color)
        g.lineWidth = stroke.width === 'l' ? 1.4 : stroke.width === 'm' ? 1 : 0.7
        g.beginPath()
        for (let i = 0; i + 1 < stroke.pts.length; i += 3) {
          const sx = x + px(stroke.pts[i]!)
          const sy = y + px(stroke.pts[i + 1]!)
          if (i === 0) g.moveTo(sx, sy)
          else g.lineTo(sx, sy)
        }
        g.stroke()
      }
    }
  }
  return new Promise((resolve) => canvas.toBlob((made) => resolve(made ?? undefined), 'image/webp', 0.82))
}
