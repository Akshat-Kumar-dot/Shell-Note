// The fourth phase of a flowchart's code: the chart it means put on the board that is there, by the difference alone. A
// step that stays keeps its place, its size, its colour and the ink on it; a new one is placed after the step that leads
// to it; one the code has no more goes. Which step a name stands for is kept by whoever shows the code (`CodeSteps`), so
// a step given another name in the code is still the same step.
import { apply } from '../../apply.js'
import type { AnyColor, AreaBlock, Block, Doc, Id, Link, NodeBlock } from '../../schema/doc.js'
import { MAX_LINKS } from '../../schema/doc.js'
import type { Op } from '../../schema/ops.js'
import { spliceFor } from '../../splice.js'
import { fitOps, nodeSize, nodesOn, placeNew, tidyChartOps } from '../layout.js'
import type { ChartLink, ChartNode, Flow } from '../mermaid.js'
import type { Point } from '../route.js'
import { lineOf } from './write.js'

/** A step as a code says it: ShellNote's own may say where it is, how large, and its colour. */
export interface CodeNode extends ChartNode {
  at?: Point
  size?: { w: number; h: number }
  color?: AnyColor
}
export interface CodeLink extends ChartLink {
  path?: 'straight' | 'curved'
}
export interface CodeArea {
  name: string
  x: number
  y: number
  w: number
  h: number
}

/** The chart a code means. */
export interface CodeChart {
  flow: Flow
  nodes: readonly CodeNode[]
  links: readonly CodeLink[]
  /** The code says everything a flowchart holds (ShellNote's own): what it leaves out is not there. Mermaid leaves a step's colour and place, a link's path and the areas as they are. */
  whole?: true
  areas?: readonly CodeArea[]
}

/** What the code shown has on the board: the step each name stands for, and where the code itself put a step, as long as nobody moved it. */
export interface CodeSteps {
  ids: ReadonlyMap<string, Id>
  put: ReadonlyMap<Id, Point>
}

export const NO_STEPS: CodeSteps = { ids: new Map(), put: new Map() }

/**
 * The operations that make a board's flowchart the one a code means, none when it is that already, and what the code has
 * on the board after them. Steps the code never showed (`steps` has no name for them: made meanwhile) are left alone.
 * `turned`: the way it runs was changed in the code, so the whole is laid out again.
 */
export function codeOps(doc: Doc, pageId: Id, chart: CodeChart, steps: CodeSteps, newId: () => Id, options: { turned?: boolean; near?: Point } = {}): { ops: Op[]; steps: CodeSteps } {
  const there = new Map(nodesOn(doc, pageId).map((node) => [node.id, node]))
  const ids = sameSteps(chart, steps.ids, there)
  const stay = new Set(ids.values())
  const shown = new Set(steps.ids.values())
  const going = new Set([...shown].filter((id) => there.has(id) && !stay.has(id)))
  for (const { key } of chart.nodes) if (!ids.has(key)) ids.set(key, newId())

  const linksOf = new Map<string, CodeLink[]>()
  for (const link of chart.links) linksOf.set(link.from, [...(linksOf.get(link.from) ?? []), link])

  // What each step that stays is changed to, and which are to be placed: the new ones, and those the code put where they
  // are whose links changed since.
  const adds: Op[] = []
  const sets: Op[] = []
  const boxes = new Map<Id, { x: number; y: number; w: number; h: number }>()
  const place = new Map<Id, { w: number; h: number }>()
  const relinked = new Set<Id>()
  const links = new Map<Id, Link[]>()
  for (const { key } of chart.nodes) {
    const id = ids.get(key)!
    const old = there.get(id)?.to ?? []
    const to = linksTo(old, linksOf.get(key) ?? [], ids, shown, chart.whole === true)
    links.set(id, to)
    const [before, after] = [new Set(old.map((link) => link.node)), new Set(to.map((link) => link.node))]
    for (const other of [...before, ...after]) if (before.has(other) !== after.has(other)) relinked.add(id).add(other)
  }
  for (const node of chart.nodes) {
    const id = ids.get(node.key)!
    const old = there.get(id)
    if (!old) {
      const size = node.size ?? nodeSize(node.shape, node.md)
      if (node.at) boxes.set(id, { ...node.at, ...size })
      else place.set(id, size)
      continue
    }
    const words = lineOf(old.md) !== node.md
    const set: Record<string, unknown> = {}
    if (old.shape !== node.shape) set.shape = node.shape
    if (old.name !== node.key && !(old.name === undefined && /^s\d+$/u.test(node.key) && steps.ids.get(node.key) === id)) set.name = node.key
    if (chart.whole && old.color !== node.color) set.color = node.color ?? null
    const to = links.get(id)!
    if (!sameLinks(old.to ?? [], to)) set.to = to.length > 0 ? to : null
    if (words) sets.push(spliceFor(id, 'md', old.md, node.md))
    if (Object.keys(set).length > 0) sets.push({ op: 'update', id, set } as Op)

    const [fit] = words || old.shape !== node.shape ? fitOps(old, node.shape, node.md) : []
    const fitted = fit?.op === 'move' && 'page' in fit.to ? { x: fit.to.x, y: fit.to.y, w: fit.to.w ?? old.w, h: fit.to.h ?? old.h } : { x: old.x, y: old.y, w: old.w, h: old.h }
    const put = steps.put.get(id)
    if (!node.at && put?.x === old.x && put.y === old.y && relinked.has(id)) place.set(id, { w: fitted.w, h: fitted.h })
    else boxes.set(id, { ...fitted, ...(node.size ?? {}), ...(node.at ?? {}) })
  }

  // Where the new ones go: never on anything, the steps that stay where they are.
  const stays = new Map(boxes)
  for (const [id, node] of there) if (!shown.has(id) && !boxes.has(id) && !place.has(id)) stays.set(id, { x: node.x, y: node.y, w: node.w, h: node.h })
  const gone = [...going].map((id) => there.get(id)!)
  const corner = stays.size === 0 && gone.length > 0 ? { x: Math.min(...gone.map((node) => node.x)), y: Math.min(...gone.map((node) => node.y)) } : undefined
  const joins = chart.links.map((link) => ({ from: ids.get(link.from)!, to: ids.get(link.to)! }))
  const placed = placeNew(doc, pageId, [...place].map(([key, size]) => ({ key, ...size })), joins, chart.flow, stays, going, { ...(corner ? { corner } : {}), ...(options.near ? { near: options.near } : {}) })
  for (const [id, box] of placed) boxes.set(id, box)

  const moves: Op[] = []
  const put = new Map([...steps.put].filter(([id]) => stay.has(id)))
  for (const node of chart.nodes) {
    const id = ids.get(node.key)!
    const old = there.get(id)
    const box = boxes.get(id)!
    if (!old) {
      const to = links.get(id)!
      const block = { id, r: 0, type: 'node', page: pageId, ...box, shape: node.shape, md: node.md, name: node.key, ...(node.color === undefined ? {} : { color: node.color }), ...(to.length > 0 ? { to } : {}) }
      adds.push({ op: 'add', block: block as Block })
    } else if (old.x !== box.x || old.y !== box.y || old.w !== box.w || old.h !== box.h) moves.push({ op: 'move', id, to: { page: pageId, ...box } })
    if (place.has(id)) put.set(id, { x: box.x, y: box.y })
    else if (put.has(id) && (put.get(id)!.x !== old?.x || put.get(id)!.y !== old.y)) put.delete(id)
    else if (put.has(id)) put.set(id, { x: box.x, y: box.y })
  }
  let ops: Op[] = [...adds, ...sets, ...moves, ...[...going].map((id): Op => ({ op: 'remove', id })), ...(chart.areas ? areaOps(doc, pageId, chart.areas, newId) : [])]
  if (options.turned && !chart.whole && ops.length + there.size > 0) {
    const turned = tidyChartOps(ops.length > 0 ? apply(doc, ops).doc : doc, pageId, chart.flow)
    ops = [...ops, ...turned]
    put.clear()
  }
  return { ops, steps: { ids, put } }
}

/**
 * The steps that stay, by their names in the code: those the code shows under the same name, and those it shows under
 * another. A step is the same under another name when it says the same words, or, when it says only its name (A1
 * become A12 as it is typed), when it is joined to the same steps.
 */
function sameSteps(chart: CodeChart, known: ReadonlyMap<string, Id>, there: ReadonlyMap<Id, NodeBlock>): Map<string, Id> {
  const ids = new Map<string, Id>()
  const keys = new Set(chart.nodes.map((node) => node.key))
  for (const key of keys) {
    const id = known.get(key)
    if (id !== undefined && there.has(id)) ids.set(key, id)
  }
  const lost = [...known].filter(([key, id]) => !keys.has(key) && there.has(id))
  const found = chart.nodes.filter((node) => !ids.has(node.key))
  if (lost.length === 0 || found.length === 0) return ids

  const nodeOf = new Map(chart.nodes.map((node) => [node.key, node]))
  const near = new Map<string, Set<Id>>()
  const around = new Map<Id, Set<Id>>()
  const note = <K>(map: Map<K, Set<Id>>, key: K, id: Id): void => void map.set(key, (map.get(key) ?? new Set<Id>()).add(id))
  for (const { from, to } of chart.links) {
    if (ids.has(to)) note(near, from, ids.get(to)!)
    if (ids.has(from)) note(near, to, ids.get(from)!)
  }
  for (const node of there.values()) {
    for (const link of node.to ?? []) {
      note(around, node.id, link.node)
      note(around, link.node, node.id)
    }
  }
  const joinedNow = new Set(chart.links.flatMap(({ from, to }) => [from, to]))
  const likeness = (key: string, oldKey: string, id: Id): number => {
    const [now, was] = [nodeOf.get(key)!, there.get(id)!]
    const same = now.shape === was.shape ? 1 : 0
    const [bare, wasBare] = [now.md === key, lineOf(was.md) === oldKey]
    if (!bare && !wasBare) return now.md === lineOf(was.md) && now.md !== '' ? 4 + same : 0
    if (bare !== wasBare || !same) return 0
    const mates = around.get(id)
    if (!joinedNow.has(key) && !mates) return 2
    return [...(near.get(key) ?? [])].some((other) => mates?.has(other)) ? 3 : 0
  }
  const pairs = found.flatMap((node, i) => lost.map(([oldKey, id], j) => ({ key: node.key, id, like: likeness(node.key, oldKey, id), apart: Math.abs(i - j) }))).filter((pair) => pair.like > 0)
  pairs.sort((a, b) => b.like - a.like || a.apart - b.apart)
  const taken = new Set<Id>()
  for (const { key, id } of pairs) {
    if (ids.has(key) || taken.has(id)) continue
    ids.set(key, id)
    taken.add(id)
  }
  return ids
}

/** A step's links as the code has them: those there are in their order, what the code does not say of them kept, then the new ones. */
function linksTo(old: readonly Link[], said: readonly CodeLink[], ids: ReadonlyMap<string, Id>, shown: ReadonlySet<Id>, whole: boolean): Link[] {
  const want = new Map(said.map((link) => [ids.get(link.to)!, link]))
  const made = (node: Id, link: CodeLink, was?: Link): Link => {
    const label = was?.label !== undefined && lineOf(was.label) === link.label ? was.label : link.label
    const path = whole ? link.path : was?.path
    return { node, ...(label === undefined ? {} : { label }), ...(path === undefined ? {} : { path }), ...(link.line === undefined ? {} : { line: link.line }), ...(link.head === undefined ? {} : { head: link.head }) }
  }
  const out: Link[] = []
  for (const link of old) {
    const next = want.get(link.node)
    if (next) out.push(made(link.node, next, link))
    else if (!shown.has(link.node)) out.push(link)
    want.delete(link.node)
  }
  for (const [node, link] of want) out.push(made(node, link))
  return out.slice(0, MAX_LINKS)
}

const sameLinks = (a: readonly Link[], b: readonly Link[]): boolean =>
  a.length === b.length && a.every((link, i) => link.node === b[i]!.node && link.label === b[i]!.label && link.path === b[i]!.path && link.line === b[i]!.line && link.head === b[i]!.head)

/** The operations that make a board's areas the ones a code says: each the area of its name, else the next there is. */
function areaOps(doc: Doc, pageId: Id, areas: readonly CodeArea[], newId: () => Id): Op[] {
  const left = (doc.page[pageId]?.free ?? []).map((id) => doc.block.get(id)).filter((block): block is AreaBlock => block?.type === 'area')
  const take = (is: (area: AreaBlock) => boolean): AreaBlock | undefined => {
    const at = left.findIndex(is)
    return at < 0 ? undefined : left.splice(at, 1)[0]
  }
  const same = areas.map(({ name }) => take((area) => area.name === name))
  const ops: Op[] = []
  for (const [i, { name, x, y, w, h }] of areas.entries()) {
    const area = same[i] ?? take(() => true)
    if (!area) {
      ops.push({ op: 'add', block: { id: newId(), r: 0, type: 'area', page: pageId, x, y, w, h, name } as Block, at: 0 })
      continue
    }
    if (area.name !== name) ops.push({ op: 'update', id: area.id, set: { name } })
    if (area.x !== x || area.y !== y || area.w !== w || area.h !== h) ops.push({ op: 'move', id: area.id, to: { page: pageId, x, y, w, h } })
  }
  return [...ops, ...left.map((area): Op => ({ op: 'remove', id: area.id }))]
}
