// A board's links as they are drawn: each one's path, from the two steps it joins and the way its chart runs, and the
// patch its words go on, placed knowing every link. The screen, the print and the library's picture draw the same
// lines and words, and panning the screen never moves a word.
//
// The screen keeps what it worked out (BoardLinks) and, after a change, works out again only what the change reached;
// what comes out is exactly what working out everything from the start gives (boardLinks):
//   the reading order   found again for the charts whose steps or links changed; the charts then set in order again
//                       by their highest steps
//   a link's path       again when one of its two steps changed or, for a way back, a step lying between its two
//                       ends, or the lane of a way back before it
//   a link's words      tried again where they could have moved (labels.ts, Words)
// A way back is given only what lies between its two ends along its chart (along.ts), so one chart of 50,000 steps
// takes time in step with its size.
import type { Box } from '../ink/geometry.js'
import { isEndless, type Block, type Doc, type FreeBlock, type Id, type Link, type NodeBlock, type Page } from '../schema/doc.js'
import { Along } from './along.js'
import { CanvasLinks } from './canvas.js'
import { Words } from './labels.js'
import { flowOf } from './layout.js'
import type { Flow } from './mermaid.js'
import { alongLinks, byPlace, chartsOf, pageCharts } from './order.js'
import { alongOf, routeLink, type Route } from './route.js'

export interface DrawnLink {
  /** The step it leaves, and its place in that step's list of links. */
  from: Id
  index: number
  /** The step it leads to. */
  to: Id
  link: Link
  route: Route
  /** The way its chart runs, which its path follows. */
  flow: Flow
  /** The patch its words are drawn on; none when it has no words. */
  label?: Box
}

/** A link's key: the step it leaves and the step it leads to (one link a pair). */
export const linkKey = (from: Id, to: Id): string => `${from}>${to}`

/** The lane a way back runs along beside its chart, as a thin box the ways back after it keep clear of. */
function laneOf(route: Route): Box | undefined {
  const [a, b] = [route.points[1], route.points[2]]
  if (!a || !b) return undefined
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x: x - 1, y: y - 1, w: Math.abs(a.x - b.x) + 2, h: Math.abs(a.y - b.y) + 2 }
}

/** A link as kept: what its path was worked out from, its path, and how it was last given out. */
interface Kept {
  readonly key: string
  from: NodeBlock
  index: number
  to: NodeBlock
  link: Link
  route: Route
  /** A way back: from where to where along its chart it keeps clear of what lies between its ends. */
  back: readonly [number, number] | undefined
  /** The lane it runs along beside its chart, which the ways back after it keep clear of. */
  lane: Box | undefined
  drawn: DrawnLink | undefined
  /** Its place among its chart's links. */
  n: number
}

/** A flowchart as kept: its steps in the order it runs, its highest step, its way, and its links in order. */
interface Chart {
  nodes: NodeBlock[]
  first: NodeBlock
  flow: Flow
  along: (box: Box) => [number, number]
  /** Its steps along the way it runs, for a chart of more than a few; a few are looked through as they are. */
  steps: Along<NodeBlock> | undefined
  /** The lanes of its ways back, once it has one. */
  lanes: Along<Box> | undefined
  links: Kept[]
  /** Where its links start among all the board's links, in reading order. */
  offset: number
}

/** A block of a page that changed, came (no `was`) or went (no `now`). */
interface Change {
  was?: FreeBlock | undefined
  now?: FreeBlock | undefined
}

const samePoints = (a: Route['points'], b: Route['points']): boolean => a.length === b.length && a.every((point, i) => point.x === b[i]!.x && point.y === b[i]!.y)
const sameRoute = (a: Route, b: Route): boolean => a.kind === b.kind && a.from === b.from && a.to === b.to && a.label.x === b.label.x && a.label.y === b.label.y && samePoints(a.points, b.points)
const sameBox = (a: Box | undefined, b: Box | undefined): boolean => a === b || (a !== undefined && b !== undefined && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)
/** Whether two versions of a step lead to the same steps, in the same order. */
const sameTargets = (a: NodeBlock, b: NodeBlock): boolean => {
  const [x, y] = [a.to ?? [], b.to ?? []]
  return x.length === y.length && x.every((link, i) => link.node === y[i]!.node)
}

const freeOn = (block: Block | undefined, pageId: Id): FreeBlock | undefined => (block && 'page' in block && block.page === pageId ? block : undefined)
const nodeOn = (doc: Doc, pageId: Id, id: Id): NodeBlock | undefined => {
  const block = doc.block.get(id)
  return block?.type === 'node' && block.page === pageId ? block : undefined
}

/** The box a block keeps links' words clear of: none for ink written on a step. */
function keepOf(block: FreeBlock | undefined): Box | undefined {
  // Ink written on a step goes with the step; an area holds nothing for words to keep clear of, only what prints.
  if (!block || (block.type === 'ink' && block.on !== undefined) || block.type === 'area') return undefined
  return { x: block.x, y: block.y, w: block.w, h: Math.max(block.h, 600) }
}

/** The first of some steps in an order. */
const firstOf = (nodes: readonly NodeBlock[], order: (a: FreeBlock, b: FreeBlock) => number): NodeBlock => nodes.reduce((best, node) => (order(node, best) < 0 ? node : best))

/**
 * A chart put in its place among charts in order by their highest steps, found by halving. No two charts have the same
 * highest step and the order tells any two steps apart, so this gives what sorting them all again gives.
 */
function putInPlace(charts: Chart[], chart: Chart, order: (a: FreeBlock, b: FreeBlock) => number): void {
  let [low, high] = [0, charts.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (order(charts[middle]!.first, chart.first) < 0) low = middle + 1
    else high = middle
  }
  charts.splice(low, 0, chart)
}

/** Up to this many steps, a way back looks through all its chart's steps, as quick as looking them up. */
const FEW_STEPS = 256

/** A chart's steps noted along the way it runs, in the order it runs; none for a chart of a few. */
function stepsAlong(nodes: readonly NodeBlock[], along: (box: Box) => [number, number]): Along<NodeBlock> | undefined {
  if (nodes.length <= FEW_STEPS) return undefined
  const steps = new Along<NodeBlock>()
  nodes.forEach((node, i) => steps.add(node.id, node, along(node), i))
  return steps
}

function chartOf(nodes: NodeBlock[], first: NodeBlock): Chart {
  const flow = flowOf(nodes)
  const along = alongOf(flow)
  return { nodes, first, flow, along, steps: stepsAlong(nodes, along), lanes: undefined, links: [], offset: 0 }
}

/** A link's path in its chart, as the `order`th link of it, and what a way back keeps clear of. */
function routeIn(chart: Chart, from: NodeBlock, to: NodeBlock, link: Link, order: number): Pick<Kept, 'route' | 'back' | 'lane'> {
  const asked: { back?: [number, number] } = {}
  // Asked only by a way back: the steps between its two ends but them, and the lanes of the ways back before it.
  const others = (): Box[] => {
    const back: [number, number] = [chart.along(to)[0], chart.along(from)[1]]
    asked.back = back
    const steps = chart.steps ? chart.steps.between(back[0], back[1]) : chart.nodes
    return [...steps.filter((node) => node.id !== from.id && node.id !== to.id), ...(chart.lanes?.between(back[0], back[1], order) ?? [])]
  }
  const route = routeLink({ shape: from.shape, box: from }, { shape: to.shape, box: to }, chart.flow, link.path, others)
  return { route, back: asked.back, lane: route.kind === 'angled' && route.from === route.to ? laneOf(route) : undefined }
}

/** Every link of a chart's path worked out, in the order it runs; a path the same as before kept as it was. */
function routeAll(chart: Chart, doc: Doc, pageId: Id, had: ReadonlyMap<string, Kept>): void {
  chart.lanes = undefined
  chart.links = []
  let order = 0
  for (const from of chart.nodes) {
    ;(from.to ?? []).forEach((link, index) => {
      const to = nodeOn(doc, pageId, link.node)
      if (!to) return
      const key = linkKey(from.id, to.id)
      const made = routeIn(chart, from, to, link, order)
      if (made.lane) (chart.lanes ??= new Along()).add(String(order), made.lane, chart.along(made.lane), order)
      order++
      const old = had.get(key)
      chart.links.push({ key, from, index, to, link, route: old && sameRoute(old.route, made.route) ? old.route : made.route, back: made.back, lane: made.lane, drawn: old?.drawn, n: chart.links.length })
    })
  }
}

/**
 * A chart's paths after some of its steps changed, its order and its way the same: only the links that join a step
 * that changed, and the ways back past one, or past a lane that moved, are worked out again.
 */
function routeAgain(chart: Chart, steps: ReadonlyMap<Id, Change>, doc: Doc, pageId: Id): void {
  // The stretches along the chart where something changed: the steps that did, as they were and as they are.
  const changed: (readonly [number, number])[] = []
  chart.nodes.forEach((node, i) => {
    const was = steps.get(node.id)?.was
    if (!was) return
    changed.push(chart.along(was), chart.along(node))
    chart.steps?.add(node.id, node, chart.along(node), i)
  })
  chart.links.forEach((kept, order) => {
    const ends = steps.has(kept.from.id) || steps.has(kept.to.id)
    const back = kept.back
    if (!ends && !(back && changed.some(([a, b]) => b > back[0] && a < back[1]))) return
    const from = nodeOn(doc, pageId, kept.from.id)!
    const to = nodeOn(doc, pageId, kept.to.id)!
    const link = from.to![kept.index]!
    const made = routeIn(chart, from, to, link, order)
    if (!sameBox(made.lane, kept.lane)) {
      // A lane that moved: the ways back after it that it lay beside are worked out again too.
      if (kept.lane) changed.push(chart.along(kept.lane))
      if (made.lane) {
        changed.push(chart.along(made.lane))
        ;(chart.lanes ??= new Along()).add(String(order), made.lane, chart.along(made.lane), order)
      } else chart.lanes?.remove(String(order))
    }
    Object.assign(kept, { from, to, link, back: made.back, lane: made.lane })
    if (!sameRoute(kept.route, made.route)) kept.route = made.route
  })
}

/**
 * The blocks of a page that changed, came or went, from one version of a note to the next: none (undefined) when the
 * page's list holds the same blocks in another order.
 */
function changesOf(before: Doc, doc: Doc, pageId: Id, was: Page, now: Page): Map<Id, Change> | undefined {
  const out = new Map<Id, Change>()
  const look = (id: Id): void => {
    const [a, b] = [before.block.get(id), doc.block.get(id)]
    if (a !== b) out.set(id, { was: freeOn(a, pageId), now: freeOn(b, pageId) })
  }
  if (was.free === now.free) {
    for (const id of now.free) look(id)
    return out
  }
  const [a, b] = [was.free, now.free]
  let [i, j] = [0, 0]
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      look(a[i]!)
      i++
      j++
    } else if (i < a.length && !freeOn(doc.block.get(a[i]!), pageId)) {
      out.set(a[i]!, { was: freeOn(before.block.get(a[i]!), pageId) })
      i++
    } else if (j < b.length && !freeOn(before.block.get(b[j]!), pageId)) {
      out.set(b[j]!, { now: freeOn(doc.block.get(b[j]!), pageId) })
      j++
    } else return undefined
  }
  return out
}

/** Every link of a board's page drawn, kept from one version of the note to the next, for the screen. */
export class BoardLinks {
  #doc: Doc | undefined
  #page: Id | undefined
  #charts: Chart[] = []
  #chartOf = new Map<Id, Chart>()
  #words = new Words()
  #drawn: DrawnLink[] = []
  /** Each link as kept, by its key: its place among those given out is its chart's start and its place in its chart. */
  #keptOf = new Map<string, Kept>()
  #changed: Set<string> | undefined
  #blocks: ReadonlyMap<Id, Change> | undefined

  /** The keys of the links given out anew by the last update (a path or words moved, a link made or gone); undefined when every one was. */
  get changed(): ReadonlySet<string> | undefined {
    return this.#changed
  }

  /** The blocks of the page that changed, came or went in the last update, by id; undefined when it looked at every one. */
  get blocksChanged(): ReadonlyMap<Id, { readonly was?: FreeBlock | undefined; readonly now?: FreeBlock | undefined }> | undefined {
    return this.#blocks
  }

  /** A link as last given out, by its key. */
  link(key: string): DrawnLink | undefined {
    return this.#keptOf.get(key)?.drawn
  }

  /** A link's place in the reading order, by its key: where it stands among those last given out. */
  at(key: string): number | undefined {
    const kept = this.#keptOf.get(key)
    const chart = kept && this.#chartOf.get(kept.from.id)
    return chart && chart.offset + kept.n
  }

  /** The links of a note's page, exactly as `boardLinks` gives them, working out again only what changed since the last update. */
  update(doc: Doc, pageId: Id): DrawnLink[] {
    if (doc === this.#doc && pageId === this.#page) {
      this.#changed = new Set()
      this.#blocks = new Map()
      return this.#drawn
    }
    const page = doc.page[pageId]
    const was = this.#doc && this.#page === pageId ? this.#doc.page[pageId] : undefined
    const changes = page && isEndless(page) && was && isEndless(was) ? changesOf(this.#doc!, doc, pageId, was, page) : undefined
    // Past many changes at once (a whole chart tidied), working everything out again is as quick.
    if (!page || !changes || changes.size > Math.max(256, page.free.length / 8)) {
      this.#blocks = undefined
      return this.#build(doc, pageId)
    }
    this.#doc = doc
    this.#blocks = changes
    return this.#follow(doc, pageId, page, changes)
  }

  #build(doc: Doc, pageId: Id): DrawnLink[] {
    const had = new Map(this.#charts.flatMap((chart) => chart.links.map((kept) => [kept.key, kept] as const)))
    this.#doc = doc
    this.#page = pageId
    this.#charts = []
    this.#chartOf = new Map()
    this.#words = new Words()
    const page = doc.page[pageId]
    if (page && isEndless(page)) {
      const stack = new Map(page.free.map((id, i) => [id, i]))
      const order = byPlace(stack)
      for (const nodes of pageCharts(doc, page)) {
        const chart = chartOf(nodes, firstOf(nodes, order))
        routeAll(chart, doc, pageId, had)
        this.#charts.push(chart)
        for (const node of nodes) this.#chartOf.set(node.id, chart)
      }
      for (const id of page.free) {
        const box = keepOf(freeOn(doc.block.get(id), pageId))
        if (box) this.#words.keep(id, box)
      }
      const said: string[] = []
      for (const chart of this.#charts)
        for (const kept of chart.links) {
          const text = kept.link.label ?? ''
          if (text === '') continue
          this.#words.want(kept.key, kept.route, text)
          said.push(kept.key)
        }
      this.#words.order(said)
      this.#words.settle()
    }
    this.#keptOf = new Map(this.#charts.flatMap((chart) => chart.links.map((kept) => [kept.key, kept] as const)))
    this.#giveAll()
    this.#changed = undefined
    return this.#drawn
  }

  #follow(doc: Doc, pageId: Id, page: Page, changes: ReadonlyMap<Id, Change>): DrawnLink[] {
    // The steps that changed, came or went; and whether any of them now leads to other steps than before.
    const steps = new Map<Id, Change>()
    let joined = false
    for (const [id, { was, now }] of changes) {
      const a = was?.type === 'node' ? was : undefined
      const b = now?.type === 'node' ? now : undefined
      if (!a && !b) continue
      steps.set(id, { was: a, now: b })
      if (!a || !b || !sameTargets(a, b)) joined = true
    }
    // Each block's place in the page's list decides between steps in the same place: looked up only then.
    let stack: Map<Id, number> | undefined
    const order = byPlace({ get: (id) => (stack ??= new Map(page.free.map((one, i) => [one, i]))).get(id) })
    const touched = new Set<Chart>()
    for (const id of steps.keys()) {
      const chart = this.#chartOf.get(id)
      if (chart) touched.add(chart)
    }
    const had = new Map<string, Kept>()
    const redone: Chart[] = []
    // The charts' order may have changed; the links' order within a chart may have.
    let reordered = false
    let resequenced = false
    /** The charts kept whose highest step changed: they go to their new places. */
    const moving: Chart[] = []
    if (joined) {
      // Charts may have joined or split: those of the steps that changed and of the steps they now lead to are made
      // again from their steps, as reading the whole page makes them.
      for (const { now } of steps.values())
        for (const link of now?.type === 'node' ? (now.to ?? []) : []) {
          const chart = this.#chartOf.get(link.node)
          if (chart) touched.add(chart)
        }
      const members = new Map<Id, NodeBlock>()
      for (const chart of touched) {
        for (const kept of chart.links) had.set(kept.key, kept)
        for (const node of chart.nodes) {
          this.#chartOf.delete(node.id)
          const now = nodeOn(doc, pageId, node.id)
          if (now) members.set(now.id, now)
        }
      }
      for (const [id, { now }] of steps) if (now?.type === 'node') members.set(id, now)
      this.#charts = this.#charts.filter((chart) => !touched.has(chart))
      for (const nodes of chartsOf([...members.values()], order).map(alongLinks)) {
        const chart = chartOf(nodes, firstOf(nodes, order))
        routeAll(chart, doc, pageId, had)
        redone.push(chart)
        // Each made again goes in its place among the others, which keep theirs: as sorting them all again.
        putInPlace(this.#charts, chart, order)
        for (const node of nodes) this.#chartOf.set(node.id, chart)
      }
      reordered = true
    } else {
      for (const chart of touched) {
        const was = chart.nodes
        const nodes = was.map((node) => (steps.get(node.id)?.now as NodeBlock | undefined) ?? node)
        // A step moved may change the order the chart runs in, and where the chart stands among the others.
        const placed = was.some((node, i) => node.x !== nodes[i]!.x || node.y !== nodes[i]!.y)
        const run = placed ? alongLinks([...nodes].sort(order)) : nodes
        const first = placed ? firstOf(run, order) : ((steps.get(chart.first.id)?.now as NodeBlock | undefined) ?? chart.first)
        if (first.id !== chart.first.id || first.x !== chart.first.x || first.y !== chart.first.y) {
          reordered = true
          moving.push(chart)
        }
        chart.first = first
        const flow = flowOf(run)
        const rerun = run.some((node, i) => node.id !== was[i]!.id)
        resequenced ||= rerun
        if (flow !== chart.flow || rerun) {
          for (const kept of chart.links) had.set(kept.key, kept)
          Object.assign(chart, { nodes: run, flow, along: alongOf(flow) })
          chart.steps = stepsAlong(run, chart.along)
          routeAll(chart, doc, pageId, had)
        } else {
          chart.nodes = run
          routeAgain(chart, steps, doc, pageId)
        }
        redone.push(chart)
      }
    }
    // A chart whose highest step changed goes to its new place among the others, which keep theirs.
    if (moving.length > 0) {
      const going = new Set(moving)
      this.#charts = this.#charts.filter((chart) => !going.has(chart))
      for (const chart of moving) putInPlace(this.#charts, chart, order)
    }

    // The links' words: where blocks changed, and for the links of the charts worked out again.
    for (const [id, { now }] of changes) this.#words.keep(id, keepOf(now))
    let came = false
    const kept = new Set<string>()
    for (const chart of redone)
      for (const one of chart.links) {
        kept.add(one.key)
        const text = one.link.label ?? ''
        if (text !== '') {
          came ||= !this.#words.has(one.key)
          this.#words.want(one.key, one.route, text)
        } else if (this.#words.has(one.key)) {
          this.#words.drop(one.key)
          came = true
        }
      }
    const gone: string[] = []
    for (const key of had.keys())
      if (!kept.has(key)) {
        gone.push(key)
        if (this.#words.has(key)) {
          this.#words.drop(key)
          came = true
        }
      }
    if (reordered || resequenced || came) this.#words.order(this.#charts.flatMap((chart) => chart.links.flatMap((one) => ((one.link.label ?? '') === '' ? [] : [one.key]))))
    const moved = this.#words.settle()
    for (const key of had.keys()) this.#keptOf.delete(key)
    for (const chart of redone) for (const one of chart.links) this.#keptOf.set(one.key, one)
    if (joined || reordered || resequenced) {
      this.#giveAgain(new Set(redone), moved)
      for (const key of gone) this.#changed!.add(key)
    } else this.#giveSome(redone, moved)
    return this.#drawn
  }

  /** A link as it is given out: as before, unless its path, its words or its link changed; whether it changed. */
  #refresh(kept: Kept, flow: Flow): boolean {
    const label = this.#words.patch(kept.key)
    const given = kept.drawn
    if (given && given.link === kept.link && given.route === kept.route && given.flow === flow && given.label === label && given.index === kept.index && given.from === kept.from.id && given.to === kept.to.id) return false
    kept.drawn = { from: kept.from.id, index: kept.index, to: kept.to.id, link: kept.link, route: kept.route, flow, ...(label ? { label } : {}) }
    return true
  }

  /** Every link given out again, in reading order. */
  #giveAll(): void {
    const drawn: DrawnLink[] = []
    const changed = new Set<string>()
    for (const chart of this.#charts) {
      chart.offset = drawn.length
      for (const kept of chart.links) {
        if (this.#refresh(kept, chart.flow)) changed.add(kept.key)
        drawn.push(kept.drawn!)
      }
    }
    this.#drawn = drawn
    this.#changed = changed
  }

  /**
   * Every link given out in reading order, after the order changed: only those of the charts worked out again, and
   * those whose words moved, given out anew; the rest, which nothing changed, as they were.
   */
  #giveAgain(redone: ReadonlySet<Chart>, moved: ReadonlySet<string>): void {
    const drawn: DrawnLink[] = []
    const changed = new Set<string>()
    for (const chart of this.#charts) {
      chart.offset = drawn.length
      const again = redone.has(chart)
      for (const kept of chart.links) {
        if ((again || moved.has(kept.key)) && this.#refresh(kept, chart.flow)) changed.add(kept.key)
        drawn.push(kept.drawn!)
      }
    }
    this.#drawn = drawn
    this.#changed = changed
  }

  /** The links in the same order as before: only those of the charts worked out again, and those whose words moved, given out anew. */
  #giveSome(redone: readonly Chart[], moved: ReadonlySet<string>): void {
    const drawn = this.#drawn.slice()
    const changed = new Set<string>()
    const give = (kept: Kept, flow: Flow): void => {
      if (!this.#refresh(kept, flow)) return
      drawn[this.#chartOf.get(kept.from.id)!.offset + kept.n] = kept.drawn!
      changed.add(kept.key)
    }
    for (const chart of redone) for (const kept of chart.links) give(kept, chart.flow)
    for (const key of moved) {
      const kept = this.#keptOf.get(key)
      if (kept) give(kept, kept.drawn!.flow)
    }
    this.#drawn = drawn
    this.#changed = changed
  }
}

/**
 * Every link of a board's page, in the order its charts read, with its path and its words' place. The words keep clear
 * of every step and every other block on the board. A canvas's arrows are canvas.ts's.
 */
export function boardLinks(doc: Doc, pageId: Id): DrawnLink[] {
  if (doc.canvas) return new CanvasLinks().update(doc, pageId)
  return new BoardLinks().update(doc, pageId)
}
