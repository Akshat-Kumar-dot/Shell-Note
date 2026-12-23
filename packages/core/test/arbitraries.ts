// Random but valid operations, for property tests. fast-check generates plain
// numbers ("seeds"); planOp() turns a seed into an operation that is valid for
// the document as it is at that moment. Ids are counted, not random, so a
// failing case replays and shrinks the same way every time.
import fc from 'fast-check'
import { apply, assetOf, idTaken, isEndless, isLinked, isLong, type Block, type Doc, type Op } from '../src/index.js'
import { has, splitsCharacter } from '../src/util.js'

export interface Seed {
  kind: number
  a: number
  b: number
  c: number
  d: number
  flag: boolean
  text: string
}

export const seed: fc.Arbitrary<Seed> = fc.record({
  kind: fc.nat(),
  a: fc.nat(),
  b: fc.nat(),
  c: fc.nat(),
  d: fc.nat(),
  flag: fc.boolean(),
  // Whole characters, emoji included, so every string is valid UTF-16.
  text: fc.string({ unit: 'grapheme', maxLength: 12 }),
})

/** A list of transactions, each a list of 1 to 4 seeds. */
export const transactions = fc.array(fc.array(seed, { minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 20 })

const ROLES = ['p', 'h1', 'h2', 'h3', 'li', 'oli', 'todo', 'quote'] as const
const COLORS = ['ink', 'gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const
const SIZES = ['s', 'm', 'l', 'xl'] as const
const BGS = ['blank', 'ruled', 'grid', 'dots'] as const
const SHAPES = ['box', 'round', 'pill', 'subroutine', 'cylinder', 'circle', 'double-circle', 'flag', 'diamond', 'hexagon', 'slant', 'slant-back', 'trapezoid', 'trapezoid-down'] as const

function pick<T>(list: readonly T[], n: number): T | undefined {
  return list.length === 0 ? undefined : list[n % list.length]
}

/** Hands out ids and hashes that are new to the document. */
export class Namer {
  private count = 0

  /** `prefix`: the first letter of its ids, so two namers stand for two devices, whose ids never meet. */
  constructor(private readonly prefix = 'z') {}

  id(doc: Doc): string {
    for (;;) {
      const id = `${this.prefix}${this.count++}`
      if (!idTaken(doc, id)) return id
    }
  }

  hash(doc: Doc): string {
    for (;;) {
      const hash = ((this.prefix === 'z' ? 0xab000 : 0xcd000) + this.count++).toString(16)
      if (!has(doc.asset, hash)) return hash
    }
  }
}

const pos = (n: number) => (n % 31000) - 1000
const len = (n: number) => n % 20000
const strokeFrom = (s: Seed) => ({
  pts: [pos(s.a), pos(s.b), s.c % 256, pos(s.d), pos(s.a + 7), (s.c + 1) % 256],
  // Version 3: a colour code, five widths, a pen kind, tilt and a shape.
  color: s.c % 5 === 0 ? `#${(s.a % 0xffffff).toString(16).padStart(6, '0')}` : pick(COLORS, s.d)!,
  width: pick(['xs', 's', 'm', 'l', 'xl'] as const, s.b)!,
  ...(s.d % 4 === 1 ? { tool: pick(['pencil', 'fountain', 'marker', 'highlighter'] as const, s.c)!, tilt: [s.a % 91, s.b % 91] } : {}),
  ...(s.flag ? { straight: true as const, shape: { kind: 'line' as const, key: [pos(s.a), pos(s.b), pos(s.d), pos(s.a + 7)] } } : {}),
})

/** Positions in `text` that do not cut a character in two. */
function boundaries(text: string): number[] {
  const out: number[] = []
  for (let i = 0; i <= text.length; i++) if (!splitsCharacter(text, i)) out.push(i)
  return out
}

/** Turn a seed into an operation that is valid for `doc`, or undefined when none fits. */
export function planOp(namer: Namer, doc: Doc, s: Seed): Op | undefined {
  const blocks = doc.block.list()
  const frames = blocks.filter((b) => b.type === 'frame')
  const pages = doc.pages.map((id) => doc.page[id]!)
  const assets = Object.keys(doc.asset)
  const freePlace = () => {
    const page = pick(pages, s.a)!
    return { page: page.id, x: pos(s.b), y: pos(s.c), w: len(s.d), h: len(s.d + s.a) }
  }

  // A board's own: its endless page, and the nodes on it.
  const board = pages.find(isEndless)
  // A note of one long page (version 8): it takes page breaks and room above a block, and no second page or `next`.
  const long = pages.find(isLong)
  // What links join there: a flowchart's nodes, or a canvas's cards and groups (version 11).
  const canvas = doc.canvas === true
  const nodes = blocks.filter((b) => isLinked(b, canvas))
  const SIDES = ['top', 'right', 'bottom', 'left'] as const
  const holders = nodes.filter((b) => b.type !== 'area')
  /** Links from a seed to up to three other nodes, each once; a label, a path and a line on some. */
  const linksFrom = (self: string | undefined): Record<string, unknown>[] => {
    const others = nodes.filter((n) => n.id !== self)
    const chosen = [...new Set([s.a, s.b, s.c].slice(0, s.d % 4).map((n) => pick(others, n)?.id))].filter((id): id is string => id !== undefined)
    return chosen.map((id, i) => ({ node: id, ...(s.flag && i === 0 && s.text.trim() !== '' ? { label: s.text.replace(/[\r\n]/gu, ' ') } : {}), ...(i === 1 ? { path: s.c % 2 === 0 ? 'curved' : 'straight' } : {}), ...(i === 2 ? { line: 'dotted', head: 'none' } : {}), ...(canvas ? { from: pick(SIDES, s.a + i), ...(s.flag ? { at: pick(SIDES, s.b + i) } : {}), ...(i === 1 ? { both: true, color: pick(COLORS, s.c) } : {}) } : {}) }))
  }
  /** A canvas's card or group: a colour and arrows, on some. */
  const asCard = (): Record<string, unknown> => {
    const to = canvas ? linksFrom(undefined) : []
    return { ...(canvas && s.c % 3 === 0 ? { color: s.flag ? '#12ab9f' : pick(COLORS, s.d)! } : {}), ...(to.length > 0 ? { to } : {}) }
  }

  switch (s.kind % 19) {
    case 0: {
      const frame = pick(frames, s.a)
      if (!frame) return undefined
      const role = pick(ROLES, s.b)!
      const done = role === 'todo' && s.flag ? { done: true } : {}
      const block = { id: namer.id(doc), r: 0, type: 'text', parent: frame.id, role, indent: s.c % 9, md: s.text, ...done } as Block
      return { op: 'add', block, at: s.d % (frame.kids.length + 1) }
    }
    case 1: {
      const type = pick(['math', 'image', 'diagram', 'table'] as const, s.b)!
      const content =
        type === 'math'
          ? { tex: s.text }
          : type === 'diagram'
            ? { lang: 'mermaid', src: s.text }
            : type === 'table'
              ? { ...sizedRows(s), ...(s.flag ? { head: true } : {}) }
              : assets.length > 0
                ? { asset: pick(assets, s.c)!, ...(s.flag ? { alt: s.text } : {}) }
                : undefined
      if (!content) return undefined
      const frame = pick(frames, s.a)
      // A table sits only in a frame.
      if (type === 'table' && !frame) return undefined
      if (frame && (s.d % 2 === 0 || type === 'table')) {
        const block = { id: namer.id(doc), r: 0, type, parent: frame.id, ...content, ...(type === 'image' ? inTextFrom(s) : {}) } as Block
        return { op: 'add', block, at: s.c % (frame.kids.length + 1) }
      }
      return { op: 'add', block: { id: namer.id(doc), r: 0, type, ...freePlace(), ...content, ...(type === 'image' ? onPageFrom(s) : {}), ...(type === 'table' ? {} : asCard()) } as Block }
    }
    case 2:
      return { op: 'add', block: { id: namer.id(doc), r: 0, type: 'frame', ...freePlace(), kids: [], ...(canvas && s.flag ? { least: len(s.c) } : {}), ...asCard() } as Block }
    case 3: {
      const strokes = s.flag ? [strokeFrom(s)] : []
      return { op: 'add', block: { id: namer.id(doc), r: 0, type: 'ink', ...freePlace(), strokes } as Block }
    }
    case 4: {
      const block = pick(blocks, s.a)
      return block && { op: 'remove', id: block.id }
    }
    case 5: {
      const block = pick(blocks, s.a)
      if (!block) return undefined
      const set = pick([...fieldsFor(block, s, assets, long !== undefined), ...(canvas && isLinked(block, true) ? [{ color: s.flag ? null : pick(COLORS, s.d) }, ...(block.type === 'frame' ? [{ least: s.flag ? null : len(s.c) }] : [])] : [])], s.b)
      return set && { op: 'update', id: block.id, set }
    }
    case 6: {
      const page = pick(pages, s.a)!
      // An endless page has no size to set; a long page may be endless across.
      const set = isEndless(page) ? { bg: pick(BGS, s.c)! } : pick([{ bg: pick(BGS, s.c)! }, { w: 1 + len(s.c) }, { h: 1 + len(s.d) }, ...(isLong(page) ? [{ wide: s.flag ? null : true }] : [])], s.b)!
      return { op: 'update', id: page.id, set }
    }
    case 7:
      return { op: 'update', id: doc.id, set: s.flag ? { title: s.text } : { rules: s.text ? [s.text] : [] } }
    case 8: {
      const block = pick(
        blocks.filter((b) => b.type !== 'frame' && b.type !== 'ink' && b.type !== 'node' && b.type !== 'area' && b.type !== 'embed' && b.type !== 'break'),
        s.a,
      )
      const frame = pick(frames, s.b)
      if (!block || !frame) return undefined
      const room = frame.kids.length - ('parent' in block && block.parent === frame.id ? 1 : 0)
      return { op: 'move', id: block.id, to: { parent: frame.id, at: s.c % (room + 1) } }
    }
    case 9: {
      const block = pick(
        blocks.filter((b) => b.type !== 'text' && b.type !== 'table'),
        s.a,
      )
      const page = pick(pages, s.b)!
      if (!block) return undefined
      const room = page.free.length - ('page' in block && block.page === page.id ? 1 : 0)
      const at = s.d % 3 === 0 ? {} : { at: s.d % (room + 1) }
      // A page break lies across the page at a height: x 0, no height.
      if (block.type === 'break') return { op: 'move', id: block.id, to: { page: page.id, x: 0, y: pos(s.d), ...(s.flag ? { w: len(s.c), h: 0 } : {}), ...at } }
      // An area always has a size: it prints what lies inside it.
      const least = block.type === 'area' ? 1 : 0
      const size = 'parent' in block || s.flag ? { w: Math.max(least, len(s.c)), h: Math.max(least, len(s.d)) } : {}
      return { op: 'move', id: block.id, to: { page: page.id, x: pos(s.c), y: pos(s.d), ...size, ...at } }
    }
    case 10: {
      const targets: { id: string; field: 'md' | 'tex' | 'src' | 'caption' | 'title'; text: string }[] = [
        { id: doc.id, field: 'title', text: doc.title },
      ]
      for (const b of blocks) {
        if (b.type === 'text' || b.type === 'node') targets.push({ id: b.id, field: 'md', text: b.md })
        if (b.type === 'math') targets.push({ id: b.id, field: 'tex', text: b.tex })
        if (b.type === 'diagram') targets.push({ id: b.id, field: 'src', text: b.src })
        if (b.type === 'image' || b.type === 'table') targets.push({ id: b.id, field: 'caption', text: b.caption ?? '' })
      }
      const target = pick(targets, s.a)!
      const ends = boundaries(target.text)
      const at = pick(ends, s.b)!
      const end = pick(
        ends.filter((i) => i >= at),
        s.c,
      )!
      return { op: 'splice', id: target.id, field: target.field, at, del: end - at, ins: s.text }
    }
    case 11: {
      const ink = pick(
        blocks.filter((b) => b.type === 'ink'),
        s.a,
      )
      if (!ink || ink.type !== 'ink') return undefined
      if (s.flag && ink.strokes.length > 0) return { op: 'stroke', id: ink.id, at: s.c % ink.strokes.length, remove: true }
      return { op: 'stroke', id: ink.id, at: s.c % (ink.strokes.length + 1), add: strokeFrom(s) }
    }
    case 12: {
      const page = pick(pages, s.a)!
      switch (s.b % 3) {
        case 0: {
          // A board is one page, and so is a note of one long page.
          if (board || long) return undefined
          const added = { id: namer.id(doc), w: 21000, h: 29700, bg: pick(BGS, s.c)!, free: [] }
          return { op: 'page', add: added, at: s.d % (pages.length + 1) }
        }
        case 1:
          return pages.length > 1 ? { op: 'page', remove: page.id } : undefined
        default:
          return { op: 'page', move: page.id, to: s.c % pages.length }
      }
    }
    case 13: {
      const unused = assets.filter((hash) => !blocks.some((b) => assetOf(b) === hash))
      if (s.flag && unused.length > 0) return { op: 'asset', hash: pick(unused, s.a)!, meta: null }
      return { op: 'asset', hash: namer.hash(doc), meta: { mime: 'image/png', w: 1 + len(s.c), h: 1 + len(s.d), bytes: s.a } }
    }
    case 15: {
      // A node, added with its links: to nodes there already.
      if (!board) return undefined
      const to = linksFrom(undefined)
      if (canvas) {
        // A card that shows a note, or a file kept with this one.
        const shows = s.flag || assets.length === 0 ? { note: `note${s.a % 9}` } : { asset: pick(assets, s.a)! }
        return { op: 'add', block: { id: namer.id(doc), r: 0, type: 'embed', ...freePlace(), ...shows, name: s.text.replace(/[\r\n]/gu, ' '), ...asCard() } as Block }
      }
      const block = { id: namer.id(doc), r: 0, type: 'node', page: board.id, x: pos(s.b), y: pos(s.c), w: len(s.d), h: len(s.d + s.a), shape: pick(SHAPES, s.a)!, md: s.text, ...(s.c % 3 === 0 ? { color: pick(COLORS, s.d)! } : {}), ...(s.c % 4 === 0 ? { name: `S-${s.d % 5}` } : {}), ...(to.length > 0 ? { to } : {}) } as Block
      return { op: 'add', block }
    }
    case 16: {
      // A node's links, set whole: none takes them away.
      const node = pick(nodes, s.a)
      if (!node) return undefined
      const to = linksFrom(node.id)
      return { op: 'update', id: node.id, set: { to: to.length > 0 ? to : s.flag ? [] : null } }
    }
    case 17: {
      // Ink given to a node, or taken from it.
      const ink = pick(
        blocks.filter((b) => b.type === 'ink' && board !== undefined && b.page === board.id),
        s.a,
      )
      const node = pick(holders, s.b)
      if (!ink) return undefined
      return { op: 'update', id: ink.id, set: { on: node && !s.flag ? node.id : null } }
    }
    case 18: {
      // An area of the board (version 7), drawn behind everything; or one there renamed.
      if (!board) return undefined
      const area = pick(blocks.filter((b) => b.type === 'area'), s.a)
      if (area && s.flag) return { op: 'update', id: area.id, set: { name: `Area ${s.c}` } }
      return { op: 'add', block: { id: namer.id(doc), r: 0, type: 'area', page: board.id, x: pos(s.b), y: pos(s.c), w: 1 + len(s.d), h: 1 + len(s.a), name: s.flag ? '' : `Area ${s.d}`, ...asCard() } as Block, at: 0 }
    }
    default: {
      if (long) {
        // A text on a long page (version 8) grows as it fills, and never continues in another frame: a page break
        // there instead, sometimes onto other paper.
        const paper = s.c % 3 === 0 ? { paper: { w: 1 + len(s.c), h: 1 + len(s.d) } } : {}
        return { op: 'add', block: { id: namer.id(doc), r: 0, type: 'break', page: long.id, x: 0, y: pos(s.b), w: long.w, h: 0, ...paper, ...(s.flag ? { bg: pick(BGS, s.d)! } : {}) } as Block }
      }
      const frame = pick(frames, s.a)
      if (!frame || frame.type !== 'frame') return undefined
      if (frame.next !== undefined && s.flag) return { op: 'update', id: frame.id, set: { next: null } }
      const target = pick(
        frames.filter((f) => canContinue(doc, frame.id, f.id)),
        s.b,
      )
      return target && { op: 'update', id: frame.id, set: { next: target.id } }
    }
  }
}

/** True when frame `from` may continue in frame `to`: not itself, not already a continuation, no loop. */
function canContinue(doc: Doc, from: string, to: string): boolean {
  if (from === to) return false
  if (doc.block.list().some((b) => b.type === 'frame' && b.id !== from && b.next === to)) return false
  for (let at = doc.block.get(to); at?.type === 'frame' && at.next !== undefined; at = doc.block.get(at.next)) {
    if (at.next === from) return false
  }
  return true
}

function fieldsFor(block: Block, s: Seed, assets: string[], long: boolean): Record<string, unknown>[] {
  // Placed on a page, its size; in a frame on a long page, the room above it (version 8).
  const size = 'page' in block ? [{ w: len(s.c) }, { h: len(s.d) }] : long ? [{ above: s.flag ? null : len(s.c) }] : []
  const optional = (value: string) => (s.flag ? null : value)
  switch (block.type) {
    case 'frame':
      return size
    case 'text':
      return [
        ...size,
        { role: pick(ROLES, s.c) },
        { indent: s.c % 9 },
        { md: s.text },
        { style: s.flag ? null : { color: pick(COLORS, s.c), size: pick(SIZES, s.d) } },
        // Only a to-do can be ticked.
        ...(block.role === 'todo' ? [{ done: s.flag ? null : true }] : []),
      ]
    case 'math':
      return [...size, { tex: s.text }, { value: optional(s.text) }, { tex: s.text, value: '1' }]
    case 'image':
      return [
        ...size,
        { alt: optional(s.text) },
        { asset: pick(assets, s.c) },
        // Its width and side in a text; on a page, under the words or in its place (version 10).
        ...('page' in block ? [{ behind: s.flag ? null : true }, { fixed: s.flag ? null : true }] : [{ width: s.flag ? null : 50 + (s.c % 951) }, { wrap: s.flag ? null : s.c % 2 === 0 ? 'left' : 'right' }]),
      ]
    case 'diagram':
      return [...size, { src: s.text }]
    case 'ink':
      return [...size, { text: optional(s.text) }]
    case 'table':
      return [...size, { rows: cellsFrom(s) }, sizedRows(s), { heights: s.flag ? null : block.rows.map((_, i) => 1 + ((s.c + i) % 3000)) }, { width: s.flag ? null : 200 + (s.c % 300), left: s.flag ? null : 1 + (s.d % 500) }, { head: s.flag ? null : true }, { alt: optional(s.text) }, { caption: optional(s.text) }]
    case 'node':
      return [...size, { shape: pick(SHAPES, s.c) }, { md: s.text }, { color: s.flag ? null : pick(COLORS, s.d) }, { name: s.flag ? null : `S-${s.d % 5}` }]
    // An area is never sized to nothing.
    case 'area':
      return [{ w: 1 + len(s.c) }, { h: 1 + len(s.d) }, { name: `Area ${s.c}` }]
    case 'embed':
      return [...size, { name: s.text.replace(/[\r\n]/gu, ' ') }, block.note === undefined ? { asset: pick(assets, s.c) } : { note: `note${s.c % 9}` }]
    // A page break has no height; the paper from it on, its size and style.
    case 'break':
      return [{ w: len(s.c) }, { bg: s.flag ? null : pick(BGS, s.c) }, { paper: s.flag ? null : { w: 1 + len(s.c), h: 1 + len(s.d) } }]
  }
}

/** A table's rows from a seed, some with heights of their own (version 10). */
function sizedRows(s: Seed): { rows: string[][]; heights?: number[] } {
  const rows = cellsFrom(s)
  return { rows, ...(s.c % 3 === 0 ? { heights: rows.map((_, i) => (i === 0 ? 1 + (s.b % 3000) : 0)) } : {}) }
}

/** How a picture lies in a text, and on a page (version 10). */
const inTextFrom = (s: Seed): Record<string, unknown> => ({ ...(s.c % 2 === 0 ? { width: 50 + (s.b % 951) } : {}), ...(s.c % 3 === 0 ? { wrap: s.flag ? 'left' : 'right' } : {}) })
const onPageFrom = (s: Seed): Record<string, unknown> => ({ ...(s.c % 2 === 0 ? { behind: true } : {}), ...(s.c % 3 === 0 ? { fixed: true } : {}) })

/** Table cells from a seed: one to three rows of one to three cells, each on one line. */
function cellsFrom(s: Seed): string[][] {
  const cell = s.text.replace(/[\r\n]/gu, ' ')
  const width = 1 + (s.c % 3)
  return Array.from({ length: 1 + (s.d % 3) }, (_, r) => Array.from({ length: width }, (_, c) => ((r + c) % 2 === 0 ? cell : '')))
}

/**
 * Plan a transaction: each seed becomes an operation that is valid after the
 * ones before it. Returns the ops and the document they lead to.
 */
export function planTransaction(namer: Namer, doc: Doc, seeds: Seed[]): { ops: Op[]; after: Doc } {
  const ops: Op[] = []
  let after = doc
  for (const s of seeds) {
    const op = planOp(namer, after, s)
    if (!op) continue
    after = apply(after, [op]).doc
    ops.push(op)
  }
  return { ops, after }
}
