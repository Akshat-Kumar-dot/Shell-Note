// What a board's screen draws near its view, found through the board's squares (core's Squares): each block by its box,
// and each link by the box round its path and its words, noted in the squares of 100 mm it covers, and noted again
// only when a change moved it, as core's BoardLinks says. What is drawn covers the view and half of it again on every
// side, and moves in jumps: moving the board within it only slides what is drawn, and only when the view nears its
// edge is the next part found and drawn.
import { BoardLinks, CanvasLinks, insideShape, routeBox, Squares, type Box, type Doc, type DrawnLink, type FreeBlock, type Id, type NodeBlock, type Point } from '@shellnote/core'

/** A square of the board's own: 100 mm. */
const SQUARE = 10000

/** A block's box on the board; a text box at least a line high. */
export const boxOf = (block: FreeBlock): Box => ({ x: block.x, y: block.y, w: block.w, h: block.type === 'frame' ? Math.max(block.h, 900) : block.h })

/** The box round a link's path and its words. */
function linkBox(link: DrawnLink): Box {
  const path = routeBox(link.route)
  const words = link.label
  if (!words) return path
  const [x, y] = [Math.min(path.x, words.x), Math.min(path.y, words.y)]
  return { x, y, w: Math.max(path.x + path.w, words.x + words.w) - x, h: Math.max(path.y + path.h, words.y + words.h) - y }
}

/**
 * The area drawn round a view: the view and at least half of it again on every side, its edges on lines a power of two
 * apart (a quarter to half of the view), so that it stays the same while the view moves less than that.
 */
export function drawnArea(view: Box): Box {
  const half = Math.max(view.w, view.h) / 2
  const step = 2 ** Math.floor(Math.log2(Math.max(1, half)))
  const x = Math.floor((view.x - half) / step) * step
  const y = Math.floor((view.y - half) / step) * step
  return { x, y, w: Math.ceil((view.x + view.w + half) / step) * step - x, h: Math.ceil((view.y + view.h + half) / step) * step - y }
}

const holds = (outer: Box, inner: Box): boolean => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h

/**
 * The area to draw now, given the one drawn: the same while it still holds the view and a quarter of it again round
 * it, and is not more than four views across (the view zoomed in a little, or moved a little); otherwise a new one
 * round the view.
 */
export function nextArea(drawn: Box | undefined, view: Box): Box {
  const most = Math.max(view.w, view.h)
  const room = most / 4
  if (drawn && holds(drawn, { x: view.x - room, y: view.y - room, w: view.w + 2 * room, h: view.h + 2 * room }) && Math.max(drawn.w, drawn.h) <= 4 * most) return drawn
  return drawnArea(view)
}

/** A board's links and blocks as its screen draws them, kept from one version of the note to the next. */
export class Drawing {
  /** The board's links as core keeps them: a flowchart's, or a canvas's arrows. */
  readonly links: BoardLinks | CanvasLinks
  #blocks = new Squares<Id>(SQUARE)
  #lines = new Squares<string>(SQUARE)
  #free: readonly Id[] | undefined
  /** Each block's place in its page's list, back to front: made when first needed after the list changed. */
  #place: Map<Id, number> | undefined

  constructor(canvas = false) {
    this.links = canvas ? new CanvasLinks() : new BoardLinks()
  }

  /** The board's links as core gives them, and its squares brought in step with the note. */
  update(doc: Doc, pageId: Id): DrawnLink[] {
    const drawn = this.links.update(doc, pageId)
    const free = doc.page[pageId]?.free ?? []
    const blocks = this.links.blocksChanged
    if (!blocks) {
      this.#blocks = new Squares(SQUARE)
      for (const id of free) {
        const block = doc.block.get(id)
        if (block && 'page' in block) this.#blocks.set(id, boxOf(block), id)
      }
    } else
      for (const [id, { now }] of blocks) {
        if (now) this.#blocks.set(id, boxOf(now), id)
        else this.#blocks.delete(id)
      }
    const changed = this.links.changed
    if (!changed) {
      this.#lines = new Squares(SQUARE)
      for (const link of drawn) this.#lines.set(`${link.from}>${link.to}`, linkBox(link), `${link.from}>${link.to}`)
    } else
      for (const key of changed) {
        const link = this.links.link(key)
        if (link) this.#lines.set(key, linkBox(link), key)
        else this.#lines.delete(key)
      }
    if (free !== this.#free) {
      this.#free = free
      this.#place = undefined
    }
    return drawn
  }

  #placeOf(id: Id): number {
    this.#place ??= new Map((this.#free ?? []).map((one, i) => [one, i]))
    return this.#place.get(id) ?? -1
  }

  /** The blocks lying in an area, back to front, as the page lists them. */
  blocksIn(area: Box): Id[] {
    const found = this.#blocks.within(area)
    if (this.#place || !this.#free) return found.sort((a, b) => this.#placeOf(a) - this.#placeOf(b))
    // Right after the list changed, read through once for these alone: their places are not kept for one look.
    const wanted = new Set(found)
    return this.#free.filter((id) => wanted.has(id))
  }

  /** The links lying in an area, in reading order. */
  linksIn(area: Box): DrawnLink[] {
    const keys = this.#lines.within(area).sort((a, b) => (this.links.at(a) ?? 0) - (this.links.at(b) ?? 0))
    return keys.flatMap((key) => {
      const link = this.links.link(key)
      return link ? [link] : []
    })
  }

  /** The step under a point: the one in front where two overlap, as core's nodeAt finds it; none on no step. */
  stepAt(doc: Doc, x: number, y: number, except?: ReadonlySet<Id>): NodeBlock | undefined {
    let best: NodeBlock | undefined
    let place = -1
    this.#blocks.some({ x, y, w: 0, h: 0 }, (id) => {
      const block = doc.block.get(id)
      if (block?.type !== 'node' || except?.has(id) || !insideShape(block.shape, block, x, y)) return false
      // Which is in front matters only where two overlap.
      if (best) {
        if (place < 0) place = this.#placeOf(best.id)
        const at = this.#placeOf(id)
        if (at < place) return false
        place = at
      }
      best = block
      return false
    })
    return best
  }

  /**
   * Whether a point lies on a text box, a picture, a formula or a diagram: not the bare board, where a link makes a
   * step. Inside an area is the bare board still: an area holds nothing.
   */
  onBlock(doc: Doc, point: Point): boolean {
    return this.#blocks.some({ x: point.x, y: point.y, w: 0, h: 0 }, (id) => {
      const block = doc.block.get(id)
      if (!block || !('page' in block) || block.type === 'node' || block.type === 'ink' || block.type === 'area') return false
      const b = boxOf(block)
      return point.x >= b.x && point.x <= b.x + b.w && point.y >= b.y && point.y <= b.y + b.h
    })
  }
}
