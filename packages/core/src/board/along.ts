// What lies along a chart, between two places on the way it runs (route.ts's alongOf): the steps a way back passes,
// and the lanes of the ways back run before it. Each is noted in the stretches of 50 mm it covers, so a way back in a
// chart of 50,000 steps looks only at what lies near its own two steps, not at every step of its chart.

/** A stretch of the way a chart runs: 50 mm. */
const STRETCH = 5000

interface Noted<T> {
  readonly value: T
  readonly from: number
  readonly to: number
  /** Its place among the others: a step's in its chart, a lane's among the links. */
  readonly order: number
  gone: boolean
  /** The last look that found it, so a look gives each once. */
  seen: number
}

/** Up to this many, what is noted is looked through in a list, as quick as stretches for a chart of a few steps. */
const FEW = 48

export class Along<T> {
  readonly #byKey = new Map<string, Noted<T>>()
  /** Made once more are noted than a few. */
  #stretches: Map<number, Noted<T>[]> | undefined
  #looks = 0
  #gone = 0

  /** `value` noted as lying from `range[0]` to `range[1]` along the way, at `order` among the others; again, if its key is noted. */
  add(key: string, value: T, range: readonly [number, number], order: number): void {
    this.remove(key)
    const noted: Noted<T> = { value, from: range[0], to: range[1], order, gone: false, seen: 0 }
    this.#byKey.set(key, noted)
    if (this.#stretches) this.#note(noted)
    else if (this.#byKey.size > FEW) {
      this.#stretches = new Map()
      for (const one of this.#byKey.values()) this.#note(one)
    }
  }

  remove(key: string): void {
    const noted = this.#byKey.get(key)
    if (!noted) return
    noted.gone = true
    this.#byKey.delete(key)
    // Taken out of its stretches all at once, when as many have gone as are noted.
    if (this.#stretches && ++this.#gone > this.#byKey.size + 64) this.#sweep()
  }

  /**
   * What lies between `lo` and `hi` (its end past `lo`, its start before `hi`) and comes before `before`, in the order
   * it was noted at: every such one, and no other.
   */
  between(lo: number, hi: number, before = Infinity): T[] {
    const found: Noted<T>[] = []
    const fits = (noted: Noted<T>): boolean => !noted.gone && noted.order < before && noted.to > lo && noted.from < hi
    if (!this.#stretches) {
      for (const noted of this.#byKey.values()) if (fits(noted)) found.push(noted)
    } else {
      const look = ++this.#looks
      const last = Math.floor(Math.max(lo, hi) / STRETCH)
      for (let s = Math.floor(Math.min(lo, hi) / STRETCH); s <= last; s++) {
        const list = this.#stretches.get(s)
        if (!list) continue
        for (const noted of list) {
          if (noted.seen === look) continue
          noted.seen = look
          if (fits(noted)) found.push(noted)
        }
      }
    }
    return found.sort((a, b) => a.order - b.order).map((noted) => noted.value)
  }

  #note(noted: Noted<T>): void {
    const stretches = this.#stretches!
    for (let s = Math.floor(noted.from / STRETCH); s <= Math.floor(noted.to / STRETCH); s++) {
      const list = stretches.get(s)
      if (list) list.push(noted)
      else stretches.set(s, [noted])
    }
  }

  #sweep(): void {
    for (const [s, list] of this.#stretches!) {
      const kept = list.filter((noted) => !noted.gone)
      if (kept.length === 0) this.#stretches!.delete(s)
      else this.#stretches!.set(s, kept)
    }
    this.#gone = 0
  }
}
