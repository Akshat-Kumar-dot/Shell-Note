// Boxes sorted into squares, to find those near a box quickly: the words of a board's links and what they keep clear
// of (labels.ts), and what the board's screen draws near its view. Each box is noted in every square it touches, so a
// box that only touches another is found, as `overlaps` finds it; one that would cover a great many squares is kept
// aside and looked at every time.
import { overlaps, type Box } from '../ink/geometry.js'

interface Noted<T> {
  readonly key: string
  readonly box: Box
  readonly value: T
  gone: boolean
  /** The last look that found it, so a look gives each once. */
  seen: number
}

/** More squares than this, and a box is kept aside. */
const MOST_SQUARES = 4096
/**
 * Two squares' numbers, as one small whole number, quick to look up: unique while a square lies within 32,768 squares
 * of the middle across (some 650 m of 20 mm squares). Further out, two squares can share a number, and their boxes are
 * still told apart by where they lie.
 */
const ROW = 0x10000

export class Squares<T> {
  readonly #side: number
  readonly #cells = new Map<number, Noted<T>[]>()
  readonly #byKey = new Map<string, Noted<T>>()
  readonly #aside = new Set<Noted<T>>()
  #looks = 0
  #gone = 0

  /** `side`: a square's side, in the boxes' own units. */
  constructor(side: number) {
    this.#side = side
  }

  get size(): number {
    return this.#byKey.size
  }

  get(key: string): T | undefined {
    return this.#byKey.get(key)?.value
  }

  boxOf(key: string): Box | undefined {
    return this.#byKey.get(key)?.box
  }

  keys(): IterableIterator<string> {
    return this.#byKey.keys()
  }

  /** `value` noted at `box`, under `key`; in place of what the key had. */
  set(key: string, box: Box, value: T): void {
    this.delete(key)
    const noted: Noted<T> = { key, box, value, gone: false, seen: 0 }
    this.#byKey.set(key, noted)
    const side = this.#side
    const [i0, i1, j0, j1] = [Math.floor(box.x / side), Math.floor((box.x + box.w) / side), Math.floor(box.y / side), Math.floor((box.y + box.h) / side)]
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > MOST_SQUARES) {
      this.#aside.add(noted)
      return
    }
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const cell = i * ROW + j
        const list = this.#cells.get(cell)
        if (list) list.push(noted)
        else this.#cells.set(cell, [noted])
      }
  }

  delete(key: string): void {
    const noted = this.#byKey.get(key)
    if (!noted) return
    noted.gone = true
    this.#byKey.delete(key)
    this.#aside.delete(noted)
    // Taken out of their squares all at once, when as many have gone as are noted.
    if (++this.#gone > this.#byKey.size + 256) this.#sweep()
  }

  /** Each value whose box overlaps `box`, once each, until `visit` says true; whether it did. */
  some(box: Box, visit: (value: T, key: string) => boolean): boolean {
    const look = ++this.#looks
    const side = this.#side
    const i0 = Math.floor(box.x / side)
    const i1 = Math.floor((box.x + box.w) / side)
    const j0 = Math.floor(box.y / side)
    const j1 = Math.floor((box.y + box.h) / side)
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > this.#cells.size) {
      // A look wider than all the squares noted: through what is noted instead.
      for (const noted of this.#byKey.values()) if (overlaps(box, noted.box) && visit(noted.value, noted.key)) return true
      return false
    }
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const list = this.#cells.get(i * ROW + j)
        if (!list) continue
        for (const noted of list) {
          if (noted.gone || noted.seen === look) continue
          noted.seen = look
          if (overlaps(box, noted.box) && visit(noted.value, noted.key)) return true
        }
      }
    for (const noted of this.#aside) if (noted.seen !== look && overlaps(box, noted.box) && visit(noted.value, noted.key)) return true
    return false
  }

  /** The values whose boxes overlap `box`. */
  within(box: Box): T[] {
    const found: T[] = []
    this.some(box, (value) => {
      found.push(value)
      return false
    })
    return found
  }

  #sweep(): void {
    for (const [cell, list] of this.#cells) {
      const kept = list.filter((noted) => !noted.gone)
      if (kept.length === 0) this.#cells.delete(cell)
      else this.#cells.set(cell, kept)
    }
    this.#gone = 0
  }
}
