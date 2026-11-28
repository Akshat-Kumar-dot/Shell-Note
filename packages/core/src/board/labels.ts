// Where a link's words go on a board, knowing every link. Each link's words start at the middle of its own path, as
// route.ts places them; when they would lie on a step, on another block, or on words placed before them, they move
// along their own path, a little either way and then further, to the first free place. Links are placed in the order
// they are given (a board gives them in the order its charts read), so the same board always shows the same places.
// Geometry alone, so the screen, the print and the library's picture place words alike. Units are 0.01 mm. The screen
// keeps them (Words) and, after a change, tries again only the words the change could have moved.
import type { Box } from '../ink/geometry.js'
import { pathPoints } from './hit.js'
import type { Point, Route } from './route.js'
import { Squares } from './squares.js'

/** A link's words as they are drawn: 3.6 mm letters, about 2 mm each, on a patch 5.6 mm high with 1.2 mm either side. */
export const LABEL_SIZE = 360
const LABEL_LETTER = 200
const LABEL_HEIGHT = 560
const LABEL_PAD = 120
/** Room kept between two links' words, and between words and what they must not cover: 0.5 mm. */
const GAP = 50
/** Where along its path a link's words are tried, as shares of its length: the middle first, then out either way. */
const TRIES = [0.5, 0.4, 0.6, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8, 0.15, 0.85] as const
/** The squares the boxes to keep clear of are sorted into, so each try looks only near itself: 20 mm. */
const CELL = 2000

/** A letter that takes two letters' width: Chinese, Japanese and Korean writing, and most emoji. */
const wide = (char: string): boolean => (char.codePointAt(0) ?? 0) >= 0x1100

/** The size of the patch a link's words are drawn on. */
export function labelSize(text: string): { w: number; h: number } {
  const letters = [...text].reduce((sum, char) => sum + (wide(char) ? 2 : 1), 0)
  return { w: letters * LABEL_LETTER + 2 * LABEL_PAD, h: LABEL_HEIGHT }
}

/** The point a share of the way along a path of straight pieces. */
export function pointAlong(points: readonly Point[], share: number): Point {
  const lengths = points.slice(1).map((point, i) => Math.hypot(point.x - points[i]!.x, point.y - points[i]!.y))
  let left = (lengths.reduce((sum, length) => sum + length, 0) * share)
  for (let i = 0; i < lengths.length; i++) {
    const length = lengths[i]!
    if (left <= length && length > 0) {
      const [a, b] = [points[i]!, points[i + 1]!]
      return { x: Math.round(a.x + ((b.x - a.x) * left) / length), y: Math.round(a.y + ((b.y - a.y) * left) / length) }
    }
    left -= length
  }
  return points.at(-1) ?? { x: 0, y: 0 }
}

/** A box of a size, its middle on a point. */
const centred = (point: Point, size: { w: number; h: number }): Box => ({ x: Math.round(point.x - size.w / 2), y: Math.round(point.y - size.h / 2), w: size.w, h: size.h })

/** A box with the room kept round it. */
const roomy = (box: Box): Box => ({ x: box.x - GAP, y: box.y - GAP, w: box.w + 2 * GAP, h: box.h + 2 * GAP })

const same = (a: Box, b: Box): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

/** The box round some boxes. */
function around(boxes: readonly Box[]): Box {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const box of boxes) {
    x0 = Math.min(x0, box.x)
    y0 = Math.min(y0, box.y)
    x1 = Math.max(x1, box.x + box.w)
    y1 = Math.max(y1, box.y + box.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** The places a link's words are tried, in turn. */
function spotsOf(route: Pick<Route, 'kind' | 'points'>, text: string): Box[] {
  const size = labelSize(text)
  const path = pathPoints(route)
  return TRIES.map((share) => centred(pointAlong(path, share), size))
}

/** A link's words as kept: the places they are tried, the box round all of them, where they are, and their turn. */
interface Word {
  readonly key: string
  text: string
  route: Pick<Route, 'kind' | 'points'>
  spots: Box[]
  reach: Box
  patch: Box | undefined
  /** Their turn among all the words; -1 until one is given. */
  rank: number
  /** The last settling that placed them. */
  settled: number
}

/** Words waiting to be placed, the one whose turn comes first on top. */
class Turns {
  readonly #heap: Word[] = []

  push(word: Word): void {
    const heap = this.#heap
    heap.push(word)
    for (let i = heap.length - 1; i > 0; ) {
      const up = (i - 1) >> 1
      if (heap[up]!.rank <= heap[i]!.rank) break
      ;[heap[up], heap[i]] = [heap[i]!, heap[up]!]
      i = up
    }
  }

  pop(): Word | undefined {
    const heap = this.#heap
    const top = heap[0]
    const last = heap.pop()
    if (heap.length > 0 && last) {
      heap[0] = last
      for (let i = 0; ; ) {
        const [l, r] = [2 * i + 1, 2 * i + 2]
        let least = i
        if (l < heap.length && heap[l]!.rank < heap[least]!.rank) least = l
        if (r < heap.length && heap[r]!.rank < heap[least]!.rank) least = r
        if (least === i) break
        ;[heap[least], heap[i]] = [heap[i]!, heap[least]!]
        i = least
      }
    }
    return top
  }
}

/** The places in `ranks` of a longest run that rises, among those that have a rank (0 or more). */
function risingRun(ranks: readonly number[]): Set<number> {
  // Patience: the smallest last rank of a rising run of each length, and the run each place ends.
  const ends: number[] = []
  const before = new Array<number>(ranks.length).fill(-1)
  for (let i = 0; i < ranks.length; i++) {
    const rank = ranks[i]!
    if (rank < 0) continue
    let [lo, hi] = [0, ends.length]
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (ranks[ends[mid]!]! < rank) lo = mid + 1
      else hi = mid
    }
    if (lo > 0) before[i] = ends[lo - 1]!
    ends[lo] = i
  }
  const run = new Set<number>()
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i]!) run.add(i)
  return run
}

/**
 * Every link's words on a board, placed knowing every link, and kept. A link's words go to the first place along its
 * path, in turn, that is clear of the boxes kept clear of (`keep`) and of the words placed before them in the order
 * given (`order`). So their place hangs only on their own path and on what lies where they are tried: after a change,
 * only the words whose path changed, or near which a box or earlier words changed, or whose turn passed that of words
 * near them, are tried again (`settle`), in their turns, and each lands where placing them all again would put it.
 */
export class Words {
  readonly #clear = new Squares<undefined>(CELL)
  readonly #placed = new Squares<Word>(CELL)
  /** Where each word could go, to find the words near a change; made when a change first needs it. */
  #reaches: Squares<Word> | undefined
  readonly #words = new Map<string, Word>()
  readonly #again = new Set<Word>()
  /** Where something changed since the last settling: boxes kept clear of, and words taken away. */
  readonly #touched: Box[] = []
  #unranked = 0
  #settling = 0

  /** Where a link's words are now, by its key; none for a link with no words. */
  patch(key: string): Box | undefined {
    return this.#words.get(key)?.patch
  }

  has(key: string): boolean {
    return this.#words.has(key)
  }

  /** A box words keep clear of, under a key of its own; `undefined` takes it away. */
  keep(key: string, box: Box | undefined): void {
    const was = this.#clear.boxOf(key)
    const now = box && roomy(box)
    if (was && now && same(was, now)) return
    if (was) {
      this.#clear.delete(key)
      this.#touched.push(was)
    }
    if (now) {
      this.#clear.set(key, now, undefined)
      this.#touched.push(now)
    }
  }

  /** A link's words on its path: new, or tried again if their path or their words changed. */
  want(key: string, route: Pick<Route, 'kind' | 'points'>, text: string): void {
    let word = this.#words.get(key)
    if (word && word.text === text && word.route === route) return
    const spots = spotsOf(route, text)
    const reach = around(spots)
    if (word) Object.assign(word, { text, route, spots, reach })
    else {
      word = { key, text, route, spots, reach, patch: undefined, rank: -1, settled: 0 }
      this.#words.set(key, word)
      this.#unranked++
    }
    this.#reaches?.set(key, reach, word)
    this.#again.add(word)
  }

  /** A link's words gone: the words after them that kept clear of them are tried again. */
  drop(key: string): void {
    const word = this.#words.get(key)
    if (!word) return
    this.#words.delete(key)
    this.#reaches?.delete(key)
    this.#again.delete(word)
    if (word.rank < 0) this.#unranked--
    if (word.patch) {
      this.#placed.delete(key)
      this.#touched.push(roomy(word.patch))
    }
  }

  /** The words' turns: every word's key, in the order they are placed. Words whose turn passed another's near them are tried again. */
  order(keys: readonly string[]): void {
    if (keys.length !== this.#words.size) throw new Error(`The order names ${keys.length} words of ${this.#words.size}: it names every one.`)
    const words = keys.map((key) => {
      const word = this.#words.get(key)
      if (!word) throw new Error(`No words for ${key}: want them first.`)
      return word
    })
    const kept = risingRun(words.map((word) => word.rank))
    const passed = words.filter((word, i) => word.rank >= 0 && !kept.has(i))
    words.forEach((word, i) => (word.rank = i))
    this.#unranked = 0
    // A word whose turn passed another's: each of the two may have kept clear of the other, and now must not, or the
    // other way round. Both are tried again: those near where the word is now, since its place is what the other keeps
    // clear of (its path may have changed already, and it goes from there).
    for (const word of passed) {
      this.#again.add(word)
      if (word.patch)
        this.#near().some(roomy(word.patch), (near) => {
          this.#again.add(near)
          return false
        })
    }
  }

  /** The words a change could have moved, placed again in their turns; the keys of those that moved, or came. */
  settle(): Set<string> {
    if (this.#unranked > 0) throw new Error('Some words have no turn yet: give the order first.')
    // When every word is to be placed again, in turn, nothing near a change need be looked for.
    const all = this.#again.size === this.#words.size
    if (!all)
      for (const box of this.#touched)
        this.#near().some(box, (word) => {
          this.#again.add(word)
          return false
        })
    this.#touched.length = 0
    const turns = new Turns()
    for (const word of this.#again) turns.push(word)
    this.#again.clear()
    const moved = new Set<string>()
    const now = ++this.#settling
    for (let word = turns.pop(); word; word = turns.pop()) {
      if (word.settled === now || this.#words.get(word.key) !== word) continue
      word.settled = now
      const rank = word.rank
      const patch = word.spots.find((spot) => !this.#taken(spot, rank)) ?? word.spots[0]!
      if (word.patch && same(word.patch, patch)) continue
      const near = word.patch ? [roomy(word.patch), roomy(patch)] : [roomy(patch)]
      word.patch = patch
      this.#placed.set(word.key, roomy(patch), word)
      moved.add(word.key)
      if (!all)
        for (const box of near)
          this.#near().some(box, (later) => {
            if (later.rank > rank && later.settled !== now) turns.push(later)
            return false
          })
    }
    return moved
  }

  /** Where each word could go, made from the words as they are when first needed. */
  #near(): Squares<Word> {
    if (!this.#reaches) {
      this.#reaches = new Squares<Word>(CELL)
      for (const word of this.#words.values()) this.#reaches.set(word.key, word.reach, word)
    }
    return this.#reaches
  }

  /** Whether a place is taken: by a box kept clear of, or by words placed before those of turn `rank`. */
  #taken(spot: Box, rank: number): boolean {
    return this.#clear.some(spot, () => true) || this.#placed.some(spot, (word) => word.rank < rank)
  }
}

/**
 * The patches every link's words are drawn on, by each link's key: on its own path, clear of `keepClear` (the steps,
 * text boxes and pictures of the board) and of the words placed before them; at the middle of the path when no place
 * along it is clear. Links with no words are left out.
 */
export function placeLabels(links: readonly { key: string; route: Pick<Route, 'kind' | 'points'>; text: string }[], keepClear: readonly Box[]): Map<string, Box> {
  const words = new Words()
  keepClear.forEach((box, i) => words.keep(String(i), box))
  const said = links.filter((link) => link.text !== '')
  for (const { key, route, text } of said) words.want(key, route, text)
  words.order(said.map((link) => link.key))
  words.settle()
  return new Map(said.map((link) => [link.key, words.patch(link.key)!]))
}
