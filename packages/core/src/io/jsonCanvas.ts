// A canvas read from a JSON Canvas file and written as one (jsoncanvas.org, version 1.0, published under the MIT
// licence): the open format other programs keep a canvas in, a `.canvas` file. It holds nodes, each a text, a file, a
// web link or a group, and edges between them; here they are cards, groups and arrows.
//
// A file is another program's data: every field is checked, nothing in it is run or fetched, and what cannot be kept is
// left out and said in words. It holds no pictures or files itself, only their paths, so whoever reads one is asked for
// what each path shows (`Shown`), and whoever writes one is told which files go beside it. A canvas with files is one
// zip: the `.canvas` file and the files it names.
import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { apply } from '../apply.js'
import { embedOp, LEAST_CARD, sidesBetween } from '../board/canvas.js'
import { cardSize, wordCardOps } from '../board/cards.js'
import { cardMarkdown, cardWords, type CardWords } from '../board/cardText.js'
import { createDoc } from '../create.js'
import { newId } from '../ids.js'
import { parseInline, plainText, serializeInline } from '../markdown/inline.js'
import { linksOf, MAX_AREA_NAME, MAX_BLOCKS, MAX_LABEL, MAX_LINKS, Side, type AnyColor, type Asset, type Block, type Color, type Doc, type Frame, type FreeBlock, type Id, type Link } from '../schema/doc.js'
import type { Op } from '../schema/ops.js'
import { isRecord, isWellFormed } from '../util.js'
import { ValidationError } from '../validate/errors.js'

/** A pixel of the format in units of 0.01 mm: its usual grid of 20 pixels is then a canvas's dots, 5 mm apart. */
const PIXEL = 25
/** How far from the middle a node may lie, in pixels: farther is a slip, and is brought to here. */
const FAR = 4_000_000
/** The longest a file's text may be, and the most a zip of one may hold. */
const MAX_TEXT = 64 * 2 ** 20
const MAX_ZIP = { files: 2000, total: 2 ** 30 }

/** The format's six colours. Its programs choose their own shade of each; there is no cyan among a note's named ones. */
const CYAN = '#0e8a9c'
const PRESETS: Readonly<Record<string, AnyColor>> = { '1': 'red', '2': 'orange', '3': 'yellow', '4': 'green', '5': CYAN, '6': 'purple' }
/** The two named colours it has no number for, as a note shows them. */
const CODES: Partial<Record<Color, string>> = { blue: '#1f5fbf', gray: '#6b7079' }

type Box = { x: number; y: number; w: number; h: number }

/** A node, checked: its place in pixels, and what it holds. */
type CanvasNode = { id: string; box: Box; color?: AnyColor } & ({ type: 'text'; text: string } | { type: 'file'; path: string } | { type: 'link'; url: string } | { type: 'group'; label: string })
interface CanvasEdge {
  from: string
  to: string
  link: Omit<Link, 'node'>
}

/** A canvas file, read and checked. */
export interface CanvasData {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  /** What is left out, in words for the person. */
  left: string[]
}

/** What a path in a canvas file shows: a picture or another file kept by its bytes' hash, a note of the library, or a text file's words. */
export type Shown = { kind: 'asset'; hash: string; meta: Asset; name: string } | { kind: 'note'; id: Id; title: string } | { kind: 'words'; markdown: string }

const counted = (n: number, one: string, many: string): string => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

/** Text as a note may hold it: every broken character (half of an emoji) taken out. */
const whole = (text: string): string => (isWellFormed(text) ? text : Array.from(text).filter(isWellFormed).join(''))

/** Text on one line, at most `most` long, never cutting a character in two. */
function short(text: string, most: number): string {
  let out = ''
  for (const char of whole(text).replace(/\s+/gu, ' ').trim()) {
    if (out.length + char.length > most) break
    out += char
  }
  return out.trim()
}

function colourOf(value: unknown): AnyColor | undefined {
  if (typeof value !== 'string') return undefined
  if (Object.hasOwn(PRESETS, value)) return PRESETS[value]
  const code = value.trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/u.test(code)) return `#${[...code.slice(1)].map((digit) => digit + digit).join('')}`
  return /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/u.test(code) ? code.slice(0, 7) : undefined
}

/** A node's place, brought within reach; undefined when it has none. */
function boxOf(node: Record<string, unknown>): Box | undefined {
  const { x, y, width, height } = node
  if (![x, y, width, height].every((side) => typeof side === 'number' && Number.isFinite(side))) return undefined
  const near = (value: unknown): number => Math.max(-FAR, Math.min(FAR, value as number))
  return { x: near(x), y: near(y), w: Math.max(1, near(width)), h: Math.max(1, near(height)) }
}

/** What a node holds, by its type; undefined for one that says none the format has, or lacks what its type needs. */
function insideOf(node: Record<string, unknown>): { type: 'text'; text: string } | { type: 'file'; path: string } | { type: 'link'; url: string } | { type: 'group'; label: string } | undefined {
  switch (node.type) {
    case 'text':
      return typeof node.text === 'string' ? { type: 'text', text: whole(node.text) } : undefined
    case 'file':
      return typeof node.file === 'string' && node.file.trim() !== '' ? { type: 'file', path: whole(node.file) } : undefined
    case 'link':
      return typeof node.url === 'string' && node.url.trim() !== '' ? { type: 'link', url: whole(node.url).trim() } : undefined
    case 'group':
      return { type: 'group', label: typeof node.label === 'string' ? short(node.label, MAX_AREA_NAME) : '' }
    default:
      return undefined
  }
}

/** Read a `.canvas` file's text. Refuses what is no canvas file; a node or an edge that does not read is left out, and said. */
export function readJsonCanvas(text: string): CanvasData {
  if (text.length > MAX_TEXT) throw new ValidationError('bad_doc', 'This canvas file is too large to open safely.')
  let raw: unknown
  try {
    const plain = text.startsWith(String.fromCharCode(0xfeff)) ? text.slice(1) : text
    // A canvas with nothing on it yet may be an empty file.
    raw = plain.trim() === '' ? {} : JSON.parse(plain)
  } catch {
    throw new ValidationError('bad_doc', 'This is not a canvas file: it is not valid JSON.')
  }
  if (!isRecord(raw) || (raw.nodes !== undefined && !Array.isArray(raw.nodes)) || (raw.edges !== undefined && !Array.isArray(raw.edges))) {
    throw new ValidationError('bad_doc', 'This is not a canvas file: it has no list of nodes and edges.')
  }
  const listed = { nodes: (raw.nodes ?? []) as unknown[], edges: (raw.edges ?? []) as unknown[] }
  if (listed.nodes.length > MAX_BLOCKS) throw new ValidationError('bad_doc', `This canvas is too large to open: it holds more than ${MAX_BLOCKS.toLocaleString('en')} cards.`)

  const nodes: CanvasNode[] = []
  const ids = new Set<string>()
  let unread = 0
  let backgrounds = 0
  let parts = 0
  for (const node of listed.nodes) {
    const box = isRecord(node) ? boxOf(node) : undefined
    const inside = isRecord(node) ? insideOf(node) : undefined
    if (!isRecord(node) || typeof node.id !== 'string' || ids.has(node.id) || !box || !inside) {
      unread++
      continue
    }
    ids.add(node.id)
    if (inside.type === 'group' && node.background !== undefined) backgrounds++
    if (inside.type === 'file' && typeof node.subpath === 'string' && node.subpath !== '') parts++
    const color = colourOf(node.color)
    nodes.push({ id: node.id, box, ...(color === undefined ? {} : { color }), ...inside })
  }

  const edges: CanvasEdge[] = []
  const pairs = new Set<string>()
  const pairOf = (from: string, to: string): string => JSON.stringify([from, to])
  let astray = 0
  let twice = 0
  for (const edge of listed.edges) {
    if (!isRecord(edge) || typeof edge.fromNode !== 'string' || typeof edge.toNode !== 'string' || !ids.has(edge.fromNode) || !ids.has(edge.toNode) || edge.fromNode === edge.toNode) {
      astray++
      continue
    }
    const sides = { from: Side.safeParse(edge.fromSide).data, at: Side.safeParse(edge.toSide).data }
    // No arrow where it starts and one where it ends, unless the edge says otherwise.
    const [start, end] = [edge.fromEnd === 'arrow', edge.toEnd !== 'none']
    const same = start === end
    // An arrow only where it starts is one the other way; one alike at both ends may be kept either way.
    let back = start && !end
    if (same && pairs.has(pairOf(edge.fromNode, edge.toNode))) back = true
    const [from, to] = back ? [edge.toNode, edge.fromNode] : [edge.fromNode, edge.toNode]
    if (pairs.has(pairOf(from, to))) {
      twice++
      continue
    }
    pairs.add(pairOf(from, to))
    const label = typeof edge.label === 'string' ? short(edge.label, MAX_LABEL) : ''
    const color = colourOf(edge.color)
    const [out, into] = back ? [sides.at, sides.from] : [sides.from, sides.at]
    edges.push({
      from,
      to,
      link: {
        ...(label === '' ? {} : { label }),
        ...(same && !start ? { head: 'none' as const } : {}),
        ...(out === undefined ? {} : { from: out }),
        ...(into === undefined ? {} : { at: into }),
        ...(same && start ? { both: true as const } : {}),
        ...(color === undefined ? {} : { color }),
      },
    })
  }
  return {
    nodes,
    edges,
    left: [
      ...(unread > 0 ? [`${counted(unread, 'card', 'cards')} that could not be read`] : []),
      ...(astray > 0 ? [`${counted(astray, 'arrow', 'arrows')} to a card that is not there`] : []),
      ...(twice > 0 ? [`${counted(twice, 'arrow', 'arrows')} between two cards joined already`] : []),
      ...(backgrounds > 0 ? [`the picture behind ${counted(backgrounds, 'group', 'groups')}`] : []),
      ...(parts > 0 ? [`the one part that ${counted(parts, 'card shows', 'cards show')} of a file, which is shown whole`] : []),
    ],
  }
}

/** The files a canvas's cards show, by the paths it names them, each once. */
export const canvasPaths = (data: CanvasData): string[] => [...new Set(data.nodes.flatMap((node) => (node.type === 'file' ? [node.path] : [])))]

/** A path's last part: a file's own name. */
export const nameOf = (path: string): string => path.split(/[\\/]/u).filter((part) => part !== '').at(-1) ?? path

/** Words as they are, none of their signs read as Markdown. */
const said = (words: string): CardWords[] => [{ type: 'text', role: 'p', indent: 0, md: serializeInline([{ t: 'text', v: words.replace(/\s+/gu, ' ').trim() }]) }]

const WEB = /^https?:\/\/[^\s<>()[\]\\]+$/iu
/** A web address as a link in a card, which only a press opens; any other kind of address is only its words. */
const linkTo = (url: string): CardWords[] => (WEB.test(url) ? [{ type: 'text', role: 'p', indent: 0, md: serializeInline([{ t: 'link', href: url, c: [{ t: 'text', v: url }] }]) }] : said(url))

/** A Markdown file's words, without the block of settings some programs keep at its top. */
const withoutSettings = (markdown: string): string => markdown.replace(/^\uFEFF?---[ \t]*\r?\n(?:[^\r\n]*\r?\n)*?---[ \t]*(?:\r?\n|$)/u, '')

/** A picture's box within a node's, its shape kept. */
function fitted(box: Box, meta: Asset): Box {
  const { w, h } = meta as { w?: number; h?: number }
  if (!w || !h) return box
  const scale = Math.min(box.w / w, box.h / h)
  const [wide, tall] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))]
  return { x: box.x + Math.round((box.w - wide) / 2), y: box.y + Math.round((box.h - tall) / 2), w: wide, h: tall }
}

/** A note, a canvas, from a canvas file read, with what each of its paths shows; and what could not be kept, in words. */
export function docFromCanvas(data: CanvasData, options: { title?: string; shown?: ReadonlyMap<string, Shown> } = {}): { doc: Doc; left: string[] } {
  const empty = createDoc({ canvas: true, ...(options.title === undefined ? {} : { title: whole(options.title) }) })
  const page = empty.pages[0]!
  const taken = new Set<Id>([empty.id, page])
  const fresh = (): Id => {
    const id = newId((one) => taken.has(one))
    taken.add(id)
    return id
  }
  const ids = new Map(data.nodes.map((node) => [node.id, fresh()]))
  const ops: Op[] = []
  const kept = new Set<string>()
  const missing: string[] = []
  for (const node of data.nodes) {
    const id = ids.get(node.id)!
    const box = { x: Math.round(node.box.x * PIXEL), y: Math.round(node.box.y * PIXEL), w: Math.round(node.box.w * PIXEL), h: Math.round(node.box.h * PIXEL) }
    const shown = node.type === 'file' ? options.shown?.get(node.path) : undefined
    if (node.type === 'group') ops.push({ op: 'add', block: { id, r: 0, type: 'area', page, ...box, name: node.label } })
    else if (shown?.kind === 'note') ops.push(embedOp(page, atLeast(box), id, { note: shown.id }, shown.title))
    else if (shown?.kind === 'asset') {
      if (!kept.has(shown.hash)) ops.push({ op: 'asset', hash: shown.hash, meta: shown.meta })
      kept.add(shown.hash)
      const picture = shown.meta.mime.startsWith('image/') && 'w' in shown.meta
      ops.push(picture ? { op: 'add', block: { id, r: 0, type: 'image', page, ...fitted(box, shown.meta), asset: shown.hash } } : embedOp(page, atLeast(box), id, { asset: shown.hash }, shown.name))
    } else {
      if (node.type === 'file' && !shown) missing.push(nameOf(node.path))
      const words = node.type === 'text' ? cardWords(node.text) : node.type === 'link' ? linkTo(node.url) : shown ? cardWords(withoutSettings(whole(shown.markdown))) : said(nameOf(node.path))
      ops.push(...cardOps(page, box, id, words, fresh))
    }
    if (node.color !== undefined) ops.push({ op: 'update', id, set: { color: node.color } })
  }
  // The arrows once every card is there, all of a card's at once.
  const links = new Map<string, Link[]>()
  let over = 0
  for (const edge of data.edges) {
    const list = links.get(edge.from) ?? []
    links.set(edge.from, list)
    if (list.length < MAX_LINKS) list.push({ node: ids.get(edge.to)!, ...edge.link })
    else over++
  }
  for (const [from, to] of links) ops.push({ op: 'update', id: ids.get(from)!, set: { to } })
  const some = [...new Set(missing)]
  return {
    doc: ops.length === 0 ? empty : apply(empty, ops).doc,
    left: [
      ...data.left,
      ...(over > 0 ? [`${counted(over, 'arrow', 'arrows')} past the ${MAX_LINKS} that may leave one card`] : []),
      ...(some.length > 0 ? [`what ${counted(some.length, 'card shows', 'cards show')}, for the file was not beside the canvas: ${some.slice(0, 5).join(', ')}${some.length > 5 ? ` and ${some.length - 5} more` : ''}`] : []),
    ],
  }
}

/** A card's box, no smaller than a card is made. */
const atLeast = (box: Box): Box => ({ ...box, w: Math.max(LEAST_CARD.w, box.w), h: Math.max(LEAST_CARD.h, box.h) })

/** A text card as large as the file has it, taller when its words need it; a formula or a diagram by itself is its own card. */
function cardOps(page: Id, given: Box, id: Id, words: readonly CardWords[], fresh: () => Id): Op[] {
  const box = atLeast(given)
  const only = words.length === 1 ? words[0]! : undefined
  if (only?.type === 'math' || only?.type === 'diagram') return [{ op: 'add', block: { ...only, id, r: 0, page, ...box } as Block }]
  return wordCardOps(page, { ...box, h: Math.max(box.h, cardSize(words, box.w, 0).h) }, id, words, fresh, { least: box.h })
}

// ----- writing ----------------------------------------------------------------

/** A canvas as a JSON Canvas file, and what goes beside it. */
export interface CanvasFile {
  text: string
  /** The pictures and files its cards show, and the notes, by the names it gives them. */
  assets: { path: string; hash: string }[]
  notes: { path: string; id: Id }[]
  /** What the format has no place for, in words for the person. */
  left: string[]
}

const ENDINGS: Readonly<Record<string, string>> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif', 'application/pdf': '.pdf', 'video/mp4': '.mp4', 'video/webm': '.webm' }

/** Names for the files beside a canvas: none a folder or a web address could be read into, none twice whatever its capitals. */
function namer(): (name: string, ending: string) => string {
  const used = new Set<string>()
  return (name, ending) => {
    const plain = whole(name)
      .replace(/[\\/:*?"<>|#^[\]\p{Cc}\p{Cf}]/gu, ' ')
      .replace(/\s+/gu, ' ')
      .replace(/^[. ]+|[. ]+$/gu, '')
    const dot = ending === '' ? plain.lastIndexOf('.') : -1
    const [stem, end] = dot > 0 ? [plain.slice(0, dot).trimEnd(), plain.slice(dot)] : [plain, ending]
    const first = [...(stem === '' ? 'File' : stem)].slice(0, 100).join('')
    for (let n = 1; ; n++) {
      const made = `${first}${n === 1 ? '' : ` ${n}`}${end}`
      if (used.has(made.toLowerCase())) continue
      used.add(made.toLowerCase())
      return made
    }
  }
}

const presetOf = (color: AnyColor | undefined): string | undefined => {
  if (color === undefined || color === 'ink') return undefined
  const preset = Object.keys(PRESETS).find((key) => PRESETS[key] === color)
  return preset ?? CODES[color as Color] ?? color
}

/** A card that is one web address and no more, as linkTo makes one. */
function linkOn(doc: Doc, card: Frame): { type: 'link'; url: string } | undefined {
  const only = card.kids.length === 1 ? doc.block.get(card.kids[0]!) : undefined
  const words = only?.type === 'text' && only.role === 'p' ? parseInline(only.md) : []
  const [link] = words
  return words.length === 1 && link?.t === 'link' && WEB.test(link.href) && plainText(words) === link.href ? { type: 'link', url: link.href } : undefined
}

/** Write a canvas as a JSON Canvas file. `titleOf` gives a library note's title as it is now. */
export function writeJsonCanvas(doc: Doc, titleOf: (id: Id) => string | undefined = () => undefined): CanvasFile {
  if (!doc.canvas) throw new ValidationError('bad_doc', 'Only a canvas is saved as a canvas file.')
  const page = doc.page[doc.pages[0]!]!
  const name = namer()
  const assets = new Map<string, string>()
  const notes = new Map<Id, string>()
  const lost = { ink: 0, inside: 0, looks: 0 }
  // The file's first lies lowest: the groups, which are drawn under everything, then the rest from the lowest up.
  const groups: FreeBlock[] = []
  const cards: FreeBlock[] = []
  for (const id of page.free) {
    const block = doc.block.get(id)
    if (block?.type === 'ink') lost.ink++
    else if (block && 'page' in block) (block.type === 'area' ? groups : cards).push(block)
  }
  const placed = [...groups, ...cards]
  const inside = (block: FreeBlock): Record<string, unknown> | undefined => {
    switch (block.type) {
      case 'frame':
        lost.inside += block.kids.filter((kid) => doc.block.get(kid)?.type === 'image').length
        return linkOn(doc, block) ?? { type: 'text', text: cardMarkdown(doc, block, true) }
      case 'math':
        return { type: 'text', text: `$$\n${block.tex}\n$$` }
      case 'diagram':
        return { type: 'text', text: `\`\`\`mermaid\n${block.src}\n\`\`\`` }
      case 'area':
        return { type: 'group', ...(block.name === '' ? {} : { label: block.name }) }
      case 'image':
        return { type: 'file', file: fileFor(block.asset, 'Picture') }
      case 'embed': {
        if (block.asset !== undefined) return { type: 'file', file: fileFor(block.asset, block.name) }
        if (!notes.has(block.note!)) notes.set(block.note!, name(titleOf(block.note!) ?? block.name, '.md'))
        return { type: 'file', file: notes.get(block.note!)! }
      }
      default:
        return undefined
    }
  }
  const fileFor = (hash: string, called: string): string => {
    const had = assets.get(hash)
    if (had !== undefined) return had
    const ending = ENDINGS[doc.asset[hash]?.mime ?? ''] ?? ''
    const path = name(called, ending !== '' && !called.toLowerCase().endsWith(ending) ? ending : '')
    assets.set(hash, path)
    return path
  }
  const px = (value: number): number => Math.round(value / PIXEL)
  const nodes: Record<string, unknown>[] = []
  const boxes = new Map<Id, FreeBlock>()
  for (const block of placed) {
    const held = inside(block)
    if (!held) continue
    boxes.set(block.id, block)
    const color = 'color' in block ? presetOf(block.color) : undefined
    nodes.push({ id: block.id, ...held, x: px(block.x), y: px(block.y), width: Math.max(1, px(block.w)), height: Math.max(1, px(block.h)), ...(color === undefined ? {} : { color }) })
  }
  const edges = placed.flatMap((block) =>
    linksOf(block).flatMap((link): Record<string, unknown>[] => {
      const to = boxes.get(link.node)
      if (!to) return []
      if (link.path !== undefined || link.line !== undefined) lost.looks++
      const sides = sidesBetween(block, to, link.from, link.at)
      const color = presetOf(link.color)
      return [
        {
          id: `${block.id}-${to.id}`,
          fromNode: block.id,
          fromSide: sides.from,
          ...(link.both ? { fromEnd: 'arrow' } : {}),
          toNode: to.id,
          toSide: sides.at,
          ...(link.head === 'none' ? { toEnd: 'none' } : {}),
          ...(color === undefined ? {} : { color }),
          ...(link.label === undefined ? {} : { label: link.label }),
        },
      ]
    }),
  )
  const list = (entries: readonly Record<string, unknown>[]): string => (entries.length === 0 ? '[]' : `[\n${entries.map((entry) => `\t\t${JSON.stringify(entry)}`).join(',\n')}\n\t]`)
  return {
    text: `{\n\t"nodes":${list(nodes)},\n\t"edges":${list(edges)}\n}\n`,
    assets: [...assets].map(([hash, path]) => ({ path, hash })),
    notes: [...notes].map(([id, path]) => ({ path, id })),
    left: [
      ...(lost.ink > 0 ? [`${counted(lost.ink, 'piece', 'pieces')} of handwriting`] : []),
      ...(lost.inside > 0 ? [`${counted(lost.inside, 'picture', 'pictures')} among a card's words`] : []),
      ...(lost.looks > 0 ? [`the look of ${counted(lost.looks, 'arrow', 'arrows')} (straight, dotted or thick)`] : []),
    ],
  }
}

/** A canvas file and the files beside it, as one zip. */
export function zipCanvas(files: ReadonlyMap<string, Uint8Array | string>): Uint8Array {
  const zip: Zippable = {}
  // A picture, a PDF and a video are pressed already.
  for (const [path, bytes] of files) zip[path] = typeof bytes === 'string' ? strToU8(bytes) : [bytes, { level: 0 }]
  return zipSync(zip, { level: 6, mtime: new Date(2000, 0, 1) })
}

/** The files in a zip by their paths, for the one canvas file in it: folders and hidden files left out. Refuses a zip too large to open safely. */
export function unzipCanvas(bytes: Uint8Array): Map<string, Uint8Array> {
  let [count, total] = [0, 0]
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(bytes, {
      filter: (file) => {
        if (file.name.endsWith('/') || file.name.split('/').some((part) => part.startsWith('.') || part.startsWith('__'))) return false
        total += file.originalSize
        if (++count > MAX_ZIP.files || total > MAX_ZIP.total) throw new ValidationError('bad_doc', 'This file is too large to open safely.')
        return true
      },
    })
  } catch (error) {
    if (error instanceof ValidationError) throw error
    throw new ValidationError('bad_doc', 'This file could not be read as a zip archive.')
  }
  return new Map(Object.entries(entries))
}
