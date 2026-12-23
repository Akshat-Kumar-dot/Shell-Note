// A board's picture in the library (the Board, step 3): the whole board, fitted, drawn from the note's own blocks on a
// canvas the shape of a card's picture: its steps as their shapes, its links as their lines, its ink, its text boxes and
// its pictures, on white paper. Words too small to read at that size are thin grey bars, as far out on the screen. An
// area, which only says what prints, is not drawn. A step too small to see is a dot, and past a few thousand links each
// is a straight line from step to step: at that size that is all the picture shows, and it is drawn in a moment. A
// canvas's groups are drawn behind its cards, each card a rounded box in its colour with its words from its top, or the
// name of the note or the file it shows.
import { boardLinks, holdsInk, isEndless, linksOf, parseInline, plainText, shapePath, wordLines, wordsArea, type Color, type Doc, type FreeBlock, type NodeBlock, type Route } from '@shellnote/core'
import { NAMED_HEX } from '@shellnote/editor'

/** The picture's size in pixels: a card's picture's shape. */
export const BOARD_PICTURE = { w: 240, h: 150 } as const
/** Room round the board in the picture, in pixels. */
const MARGIN = 10
/** Letters smaller than this on the picture are thin grey bars, as far out on the screen: 5 pixels. */
const FAR_PX = 5
/** A step's letters, and a line of them, in the note's units: 3.5 mm, 1.45 lines. */
const LETTER = 350
const LINE = LETTER * 1.45
/** Up to this many links, each runs its own way, as the board draws it; past it, a straight line from step to step. */
const ROUTED = 3000
const GRAY = NAMED_HEX.gray
const INK = NAMED_HEX.ink
/** A card's edge with no colour of its own, and the room between its edge and its words, in the note's units. */
const CARD_EDGE = '#b9bcc4'
const CARD_ROOM = 360
/** How strongly a step too small to see is drawn: half its colour over what is under it. */
const DOT = 0.5

/** A colour as it is on white paper. */
const colour = (value: string | undefined): string => (value === undefined ? INK : value.startsWith('#') ? value : (NAMED_HEX[value as Color] ?? INK))

/** A colour's red, green and blue, from its #rrggbb. */
function rgbOf(hex: string): readonly [number, number, number] {
  const value = Number.parseInt(hex.slice(1, 7), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

/** Words wrapped onto lines no wider than `width`, as measured by the canvas. */
function wrapped(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/u).filter(Boolean)) {
    const next = line === '' ? word : `${line} ${word}`
    if (line !== '' && g.measureText(next).width > width) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line !== '') lines.push(line)
  return lines
}

/** Draw a board's picture; undefined when the browser cannot draw one, or the note is no board. */
export async function drawBoardPicture(doc: Doc, blob: (hash: string) => Blob | undefined): Promise<Blob | undefined> {
  const pageId = doc.pages[0]
  const page = pageId === undefined ? undefined : doc.page[pageId]
  if (!pageId || !page || !isEndless(page)) return undefined
  const canvas = document.createElement('canvas')
  canvas.width = BOARD_PICTURE.w
  canvas.height = BOARD_PICTURE.h
  const g = canvas.getContext('2d')
  if (!g) return undefined
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, canvas.width, canvas.height)

  // What it holds, and the box round it: an area only says what prints, but a canvas's groups are part of it.
  const onCanvas = doc.canvas === true
  const blocks: FreeBlock[] = []
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const id of page.free) {
    const block = doc.block.get(id)
    if (!block || !('page' in block) || (block.type === 'area' && !onCanvas)) continue
    blocks.push(block)
    left = Math.min(left, block.x)
    top = Math.min(top, block.y)
    right = Math.max(right, block.x + block.w)
    bottom = Math.max(bottom, block.y + block.h)
  }
  if (blocks.length > 0) {
    const scale = Math.min((canvas.width - 2 * MARGIN) / Math.max(1, right - left), (canvas.height - 2 * MARGIN) / Math.max(1, bottom - top))
    const ox = (canvas.width - (right - left) * scale) / 2 - left * scale
    const oy = (canvas.height - (bottom - top) * scale) / 2 - top * scale
    const X = (units: number): number => ox + units * scale
    const Y = (units: number): number => oy + units * scale

    // The paper's dots, 5 mm apart, while they are 4 pixels apart or more.
    const dot = 500 * scale
    if (page.bg === 'dots' && dot >= 4) {
      g.fillStyle = '#c9d7e8'
      // The first dot in the picture: a whole number of 5 mm on the board.
      const [x0, y0] = [ox + Math.ceil(-ox / dot) * dot, oy + Math.ceil(-oy / dot) * dot]
      for (let y = y0; y < canvas.height; y += dot) for (let x = x0; x < canvas.width; x += dot) g.fillRect(x - 0.4, y - 0.4, 0.8, 0.8)
    }

    /** A card's box, or a group's: a rounded edge in its colour, and that colour as a light tint inside. */
    const card = (block: FreeBlock, tint: string): void => {
      const named = 'color' in block ? block.color : undefined
      const [x, y, w, h] = [X(block.x), Y(block.y), block.w * scale, block.h * scale]
      g.beginPath()
      g.roundRect(x, y, w, h, Math.min(200 * scale, w / 2, h / 2))
      g.fillStyle = named === undefined ? tint : `${colour(named)}1a`
      g.fill()
      g.lineWidth = Math.max(0.6, 25 * scale)
      g.strokeStyle = named === undefined ? CARD_EDGE : colour(named)
      g.stroke()
    }
    for (const block of blocks) if (block.type === 'area') card(block, '#1d1d220a')

    // The links, under the steps and the cards.
    const nodes = blocks.filter((block): block is NodeBlock => block.type === 'node')
    const count = blocks.reduce((sum, block) => sum + linksOf(block).length, 0)
    g.strokeStyle = GRAY
    g.fillStyle = GRAY
    g.lineWidth = Math.max(0.6, 55 * scale)
    if (count <= ROUTED) {
      const along = (route: Route): void => {
        const [first, ...rest] = route.points
        if (!first) return
        g.moveTo(X(first.x), Y(first.y))
        if (route.kind === 'curved' && rest.length === 3) g.bezierCurveTo(X(rest[0]!.x), Y(rest[0]!.y), X(rest[1]!.x), Y(rest[1]!.y), X(rest[2]!.x), Y(rest[2]!.y))
        else for (const point of rest) g.lineTo(X(point.x), Y(point.y))
      }
      const links = boardLinks(doc, pageId)
      // All of one colour in one go: there are few colours, and there may be thousands of links.
      const byColour = new Map<string, typeof links[number][]>()
      for (const link of links) {
        const tone = link.link.color === undefined ? GRAY : colour(link.link.color)
        const those = byColour.get(tone)
        if (those) those.push(link)
        else byColour.set(tone, [link])
      }
      for (const [tone, those] of byColour) {
        g.strokeStyle = tone
        g.beginPath()
        for (const link of those) along(link.route)
        g.stroke()
      }
      // An arrow's head, where it can be seen; a link's words on their patch, or a grey bar where they are too small.
      for (const link of links) {
        g.fillStyle = link.link.color === undefined ? GRAY : colour(link.link.color)
        const ends: (readonly [Route['points'][number] | undefined, Route['points'][number] | undefined])[] = []
        if (link.link.head !== 'none') ends.push([link.route.points.at(-2), link.route.points.at(-1)])
        if (link.link.both) ends.push([link.route.points[1], link.route.points[0]])
        for (const [a, b] of ends) {
          if (!a || !b || 200 * scale < 2) continue
          const angle = Math.atan2(b.y - a.y, b.x - a.x)
          const size = 200 * scale
          g.beginPath()
          g.moveTo(X(b.x), Y(b.y))
          g.lineTo(X(b.x) - size * Math.cos(angle - 0.45), Y(b.y) - size * Math.sin(angle - 0.45))
          g.lineTo(X(b.x) - size * Math.cos(angle + 0.45), Y(b.y) - size * Math.sin(angle + 0.45))
          g.closePath()
          g.fill()
        }
        if (link.label && link.link.label) {
          const box = { x: X(link.label.x), y: Y(link.label.y), w: link.label.w * scale, h: link.label.h * scale }
          g.fillStyle = '#ffffff'
          g.fillRect(box.x, box.y, box.w, box.h)
          g.fillStyle = GRAY
          if (360 * scale < FAR_PX) g.fillRect(box.x + box.w * 0.15, box.y + box.h * 0.4, box.w * 0.7, Math.max(0.6, box.h * 0.2))
          else {
            g.font = `${360 * scale}px system-ui, sans-serif`
            g.textAlign = 'center'
            g.textBaseline = 'middle'
            g.fillText(link.link.label, box.x + box.w / 2, box.y + box.h / 2)
          }
        }
      }
    } else {
      // Many links: a straight line from the middle of a step to the middle of the step it leads to.
      g.beginPath()
      for (const node of blocks)
        for (const link of linksOf(node)) {
          const to = doc.block.get(link.node)
          if (!to || !('page' in to)) continue
          g.moveTo(X(node.x + node.w / 2), Y(node.y + node.h / 2))
          g.lineTo(X(to.x + to.w / 2), Y(to.y + to.h / 2))
        }
      g.stroke()
    }

    // Words in a box: as words where they can be read, else a thin grey bar for each line.
    const words = (text: string, box: { x: number; y: number; w: number; h: number }, lines: () => number[], tone: string): void => {
      const size = LETTER * scale
      if (size < FAR_PX) {
        const widths = lines()
        const bar = Math.max(0.5, size * 0.55)
        const step = LINE * scale
        const first = box.y + (box.h - widths.length * step) / 2
        g.fillStyle = `${tone}66`
        widths.forEach((width, i) => {
          const w = Math.min(width * scale, box.w)
          g.fillRect(box.x + (box.w - w) / 2, first + i * step + (step - bar) / 2, w, bar)
        })
        return
      }
      g.font = `${size}px system-ui, sans-serif`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = tone
      const laid = wrapped(g, text, box.w)
      const step = LINE * scale
      const first = box.y + box.h / 2 - ((laid.length - 1) * step) / 2
      laid.forEach((line, i) => g.fillText(line, box.x + box.w / 2, first + i * step, box.w))
    }
    /** A card's words, from its top-left corner: as words where they can be read, else a thin grey bar for each line that fits. */
    const cardWords = (texts: readonly string[], box: { x: number; y: number; w: number; h: number }, wide: number): void => {
      const [size, step, room] = [LETTER * scale, LINE * scale, CARD_ROOM * scale]
      let y = box.y + room + step / 2
      const foot = box.y + box.h - room / 2
      g.textAlign = 'left'
      g.textBaseline = 'middle'
      g.font = `${size}px system-ui, sans-serif`
      for (const text of texts) {
        if (size < FAR_PX) {
          g.fillStyle = `${INK}66`
          for (const width of wordLines(text, wide)) {
            if (y + step / 2 > foot) return
            g.fillRect(box.x + room, y - size * 0.27, Math.min(width * scale, box.w - 2 * room), Math.max(0.5, size * 0.55))
            y += step
          }
          continue
        }
        g.fillStyle = INK
        for (const line of wrapped(g, text, box.w - 2 * room)) {
          if (y + step / 2 > foot) return
          g.fillText(line, box.x + room, y, box.w - 2 * room)
          y += step
        }
      }
    }

    // The steps too small to see: a dot each, in its colour at half strength, so that thousands of them are a grey
    // texture with their colours in it rather than a black block, and a dot on another does not darken it twice.
    // Written into the picture's pixels at once, over the links: on a board of thousands of steps, a call to draw each
    // would take far longer.
    const tiny = (node: NodeBlock): boolean => node.w * scale < 3 && node.h * scale < 3
    const dots = nodes.filter(tiny)
    if (dots.length > 0) {
      const image = g.getImageData(0, 0, canvas.width, canvas.height)
      const { data, width, height } = image
      const under = data.slice()
      const rgb = new Map<string, readonly [number, number, number]>()
      for (const node of dots) {
        const line = colour(node.color)
        let tone = rgb.get(line)
        if (!tone) rgb.set(line, (tone = rgbOf(line)))
        const [x0, y0] = [Math.max(0, Math.floor(X(node.x))), Math.max(0, Math.floor(Y(node.y)))]
        const x1 = Math.min(width, Math.max(x0 + 1, Math.round(X(node.x + node.w))))
        const y1 = Math.min(height, Math.max(y0 + 1, Math.round(Y(node.y + node.h))))
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const at = (y * width + x) * 4
            for (let c = 0; c < 3; c++) data[at + c] = under[at + c]! + (tone[c]! - under[at + c]!) * DOT
          }
      }
      g.putImageData(image, 0, 0)
    }

    // The steps, each its shape, tinted, with its words.
    for (const node of nodes) {
      if (tiny(node)) continue
      const line = colour(node.color)
      const shape = new Path2D(shapePath(node.shape, node.w, node.h))
      g.save()
      g.translate(X(node.x), Y(node.y))
      g.scale(scale, scale)
      g.fillStyle = '#ffffff'
      g.fill(shape)
      g.fillStyle = node.color === undefined ? '#1d1d220a' : `${line}1a`
      g.fill(shape)
      g.lineWidth = Math.max(60, 0.8 / scale)
      g.strokeStyle = line
      g.stroke(shape)
      g.restore()
      const area = wordsArea(node.shape, { x: 0, y: 0, w: node.w, h: node.h })
      words(plainText(parseInline(node.md)), { x: X(node.x + area.x), y: Y(node.y + area.y), w: area.w * scale, h: area.h * scale }, () => wordLines(node.md, area.w), node.color === undefined ? INK : line)
    }

    for (const block of blocks) {
      if (onCanvas && holdsInk(block, true)) card(block, '#fafafb')
      if (block.type === 'ink') {
        // Handwriting, as its strokes.
        for (const stroke of block.strokes) {
          g.strokeStyle = colour(stroke.color)
          g.lineWidth = Math.max(0.5, (stroke.width === 'l' || stroke.width === 'xl' ? 70 : stroke.width === 'm' ? 45 : 30) * scale)
          g.beginPath()
          for (let i = 0; i + 1 < stroke.pts.length; i += 3) {
            const [sx, sy] = [X(block.x + stroke.pts[i]!), Y(block.y + stroke.pts[i + 1]!)]
            if (i === 0) g.moveTo(sx, sy)
            else g.lineTo(sx, sy)
          }
          g.stroke()
        }
      } else if (block.type === 'frame') {
        // A text box: its words, as words or grey bars. A card's, a paragraph a line or more.
        const texts = block.kids.map((id) => doc.block.get(id)).flatMap((kid) => (kid?.type === 'text' ? [plainText(parseInline(kid.md))] : []))
        if (onCanvas) {
          cardWords(texts, { x: X(block.x), y: Y(block.y), w: block.w * scale, h: block.h * scale }, block.w - 2 * CARD_ROOM)
          continue
        }
        const text = texts.join(' ')
        const box = { x: X(block.x), y: Y(block.y), w: block.w * scale, h: Math.max(block.h, 900) * scale }
        words(text, box, () => wordLines(text.replace(/\*/gu, ''), block.w), INK)
      } else if (block.type === 'embed') {
        cardWords([block.name], { x: X(block.x), y: Y(block.y), w: block.w * scale, h: block.h * scale }, block.w - 2 * CARD_ROOM)
      } else if (block.type === 'image') {
        const bytes = blob(block.asset)
        const [x, y, w, h] = [X(block.x), Y(block.y), block.w * scale, block.h * scale]
        try {
          if (!bytes) throw new Error('no bytes')
          const bitmap = await createImageBitmap(bytes)
          g.drawImage(bitmap, x, y, w, h)
          bitmap.close()
        } catch {
          g.fillStyle = '#e3e6ea'
          g.fillRect(x, y, w, h)
        }
      } else if (block.type === 'math' || block.type === 'diagram') {
        g.strokeStyle = '#b9c0ca'
        g.lineWidth = 0.6
        g.strokeRect(X(block.x), Y(block.y), block.w * scale, block.h * scale)
      }
    }
  }
  return new Promise((resolve) => canvas.toBlob((made) => resolve(made ?? undefined), 'image/webp', 0.82))
}
