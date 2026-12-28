// The document model. Every schema is defined once, here, in
// Zod: it gives the TypeScript types and the runtime checks. validate/shape.ts
// wraps these schemas to give errors with hints.
import { z } from 'zod'
import { Blocks } from '../blocks.js'
import { isWellFormed } from '../util.js'

/**
 * Schema version written into every document. Each change ships a migration
 * (schema/migrate.ts). Version 2, 10 October 2026: text may hold underline,
 * subscript, superscript, and a size or font on words (markdown/inline.ts).
 * Version 3, 13 October 2026 (the pen, phase 3): a stroke may have a pen kind,
 * a colour code, five widths, tilt and a snapped shape, and a note its own
 * pen switches. Version 4, 25 October 2026: other programs written beside.
 * Version 5, 15 November 2026: a note's kind, how its pages are shown, and its
 * cover picture. Version 6, 16 November 2026: the board, a note of one endless page; its nodes, each with the nodes
 * it points to; ink that belongs to a node. Version 7, 28 November 2026: a board's areas, each printing as one page.
 * Version 8, 6 December 2026: a note's one long page, its pages worked out from it; page breaks; space above a block
 * in a frame. Version 9, 23 December 2026: a thing on a note's long page fastened to the words of a text there.
 * Version 10, 23 December 2026: a table's row heights and the room at its left; a picture's width in a text and the side
 * it stands on there, and on a page a picture under the words, or one that stays in its place.
 * Version 11, 23 December 2026: the name a board's step has in its flowchart's code.
 * Version 12, 28 December 2026: what lies over words on a note's pages fastened to them, as on a long page.
 */
export const SCHEMA_VERSION = 12

/**
 * The most blocks a note holds. Every block of a note is checked as it is opened, so a file with very many (a small
 * file can hold hundreds of thousands) would hold the app for seconds or minutes, on every device that looks at the
 * folder it lies in: a file with more is refused, and a note is never grown past what its own file may hold. A
 * note of a thousand full pages is far below it.
 */
export const MAX_BLOCKS = 50_000

/** Any text field. It must be valid UTF-16, because saved files are UTF-8. */
const Str = z.string().refine(isWellFormed, {
  error: 'contains a broken character (half of an emoji on its own).',
})

/**
 * Ids of blocks, pages and documents. Generated ids are 8 random characters
 * (ids.ts); hand-written fixtures use shorter ones. Starting with a letter or
 * digit also rules out special object keys such as `__proto__`.
 */
export const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/, {
  error: 'Ids are 1 to 32 letters, digits, - or _, starting with a letter or digit.',
})
export type Id = z.infer<typeof Id>

/** Content hash of an asset, in lowercase hex. */
export const Hash = z.string().regex(/^[0-9a-f]{4,64}$/, {
  error: 'Asset hashes are 4 to 64 lowercase hex characters.',
})
export type Hash = z.infer<typeof Hash>

/** A position, in units of 0.01 mm. Whole numbers only: no floats in a saved file. */
const Pos = z.int()
/** A width or height, in units of 0.01 mm. */
const Len = z.int().nonnegative()

/** The named colours: the ones the AI chooses from, and the theme maps to real colours (with dark mode). */
export const Color = z.enum(['ink', 'gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple'])
export type Color = z.infer<typeof Color>

/** A colour a person picked, as #rrggbb in lowercase. It is shown as it is, also in dark mode. */
export const Hex = z.string().regex(/^#[0-9a-f]{6}$/, { error: 'A colour code is # and six lowercase hex digits, such as #e0563a.' })
/** A named colour, or a person's own colour code. */
export const AnyColor = z.union([Color, Hex])
export type AnyColor = z.infer<typeof AnyColor>

export const Role = z.enum(['p', 'h1', 'h2', 'h3', 'li', 'oli', 'todo', 'quote'])
export type Role = z.infer<typeof Role>

/**
 * A font style (sans, serif, mono, hand), or a font from the library bundled
 * with the app, by its id (fonts.ts). An id this app does not know is kept,
 * and drawn in sans, so a note from a newer app still opens.
 */
export const Font = z.union([
  z.enum(['sans', 'serif', 'mono', 'hand']),
  z.string().regex(/^[a-z][a-z0-9-]{1,39}$/, { error: 'A font is sans, serif, mono, hand, or a library font id such as lora.' }),
])

/** Style values are tokens from short lists. A theme maps them to real sizes and colours. */
export const Style = z.strictObject({
  size: z.enum(['s', 'm', 'l', 'xl']).optional(),
  color: AnyColor.optional(),
  font: Font.optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
})
export type Style = z.infer<typeof Style>

/** What a stroke was drawn with, besides the plain pen (version 3). The highlighter is drawn under ink, see-through. */
export const PenKind = z.enum(['pencil', 'fountain', 'marker', 'highlighter'])
export type PenKind = z.infer<typeof PenKind>

/** A stroke's width, as a token the pen kind turns into a size (version 3 adds xs and xl). */
export const StrokeWidth = z.enum(['xs', 's', 'm', 'l', 'xl'])
export type StrokeWidth = z.infer<typeof StrokeWidth>

/** The symbols corrected as the pen lifts (ink/symbols.ts): ( ) [ ] { } , and @. */
export const SymbolKind = z.enum(['paren', 'bracket', 'brace', 'comma', 'at'])
export type SymbolKind = z.infer<typeof SymbolKind>
/** The shapes a held stroke snaps to (ink/shapes.ts), and the symbols. */
export const ShapeKind = z.enum(['line', 'arrow', 'arc', 'curve', 'triangle', 'rect', 'square', 'rhombus', 'polygon', 'star', 'ellipse', 'circle', 'heart', 'cloud', 'bubble', ...SymbolKind.options])
export type ShapeKind = z.infer<typeof ShapeKind>

export const Stroke = z
  .strictObject({
    /** x, y, pressure, repeated. x and y are relative to the ink block; pressure is 0 to 255. */
    pts: z.custom<number[]>(isPointList, {
      error: 'pts holds x, y, pressure triples, whole numbers, with pressure from 0 to 255.',
    }),
    /** A named colour, or (version 3) a person's own colour code. */
    color: AnyColor,
    width: StrokeWidth,
    /** Missing: the plain pen. */
    tool: PenKind.optional(),
    /** For a pencil: how far the pen leant at each point, 0 (upright) to 90 degrees. */
    tilt: z.custom<number[]>((value) => Array.isArray(value) && value.every((v) => Number.isInteger(v) && v >= 0 && v <= 90), { error: 'tilt holds whole numbers from 0 to 90.' }).optional(),
    straight: z.literal(true).optional(),
    /** A stroke snapped to a shape keeps what it is and its key points, so it can be changed as that shape. */
    shape: z.strictObject({ kind: ShapeKind, key: z.array(z.int()) }).optional(),
    /**
     * Written beside a video: which of the note's videos (`media`) and where
     * it was, in tenths of a second, as the pen went down (`t`) and, when later, as it lifted (`e`), so a line shows
     * when it was written, from and to, and a tap goes back there.
     */
    vt: z
      .strictObject({ m: Id, t: z.int().nonnegative(), e: z.int().nonnegative().optional() })
      .refine((vt) => vt.e === undefined || vt.e > vt.t, { error: 'A stroke ends after it begins.' })
      .optional(),
    /**
     * Written beside another program (version 4, 25 October 2026): which of the note's programs
     * (`programs`), when (milliseconds since 1970), its place then, and a small picture's asset when its view had changed
     * since the last kept, so a tap goes back to the place, or shows the picture.
     */
    pm: z.strictObject({ m: Id, at: z.int().nonnegative(), place: z.lazy(() => Place).optional(), pic: z.lazy(() => Hash).optional() }).optional(),
  })
  .refine((stroke) => stroke.tilt === undefined || !Array.isArray(stroke.pts) || stroke.tilt.length * 3 === stroke.pts.length, {
    error: 'tilt holds one value for each point of pts.',
  })
export type Stroke = z.infer<typeof Stroke>

// Checked in one pass, without copying: an ink block can hold thousands of strokes, and Zod checking
// each number on its own made adding or opening one about ten times slower.
function isPointList(pts: unknown): boolean {
  if (!Array.isArray(pts) || pts.length === 0 || pts.length % 3 !== 0) return false
  for (let i = 0; i < pts.length; i++) {
    const value: unknown = pts[i]
    if (!Number.isSafeInteger(value)) return false
    if (i % 3 === 2 && ((value as number) < 0 || (value as number) > 255)) return false
  }
  return true
}

// Every block has an id and `r`, the `rev` of the transaction that last changed it.
const base = { id: Id, r: z.int().nonnegative() }
// A free block is placed on a page with a position and size.
const free = { page: Id, x: Pos, y: Pos, w: Len, h: Len }
// A child block sits in a frame. Its position is its index in the frame's `kids`. `above` (version 8): room left
// above it in its frame, as where a page's foot was kept when a note's pages were joined into one long page.
const child = { parent: Id, above: Len.optional() }

/**
 * What a thing on a note's long page is fastened to (version 9): a paragraph of a text there, or a table, a picture, a
 * formula or a diagram in one, and where it lies from it. It lies over a word, beside a line, or below the paragraph; on
 * a note's pages (version 12), over a word only, and on the page the word is on, whichever page its text begins on.
 * `char` is the letter the word begins with, counted in the words as they are shown, and `word` the word itself, to
 * find it again when both are changed apart. `dx` is how far right it lies from the word (over) or from the text's left
 * edge (beside, below); `dy`, how far down from the top of the line, or from the paragraph's foot (below). Its `x` and
 * `y` are where that came to on the device that last wrote the note, each device works them out for itself
 * (tie/place.ts), so they are never a change of their own.
 */
export const Tie = z
  .strictObject({
    text: Id,
    at: z.enum(['over', 'beside', 'below']),
    char: z.int().nonnegative().optional(),
    word: Str.min(1).max(40).optional(),
    dx: Pos,
    dy: Pos,
  })
  .refine((tie) => tie.at !== 'below' || (tie.char === undefined && tie.word === undefined), { error: 'Below a paragraph, a thing hangs on no letter: leave out char and word.' })
export type Tie = z.infer<typeof Tie>
/** Fastened to a text's words, on a note's long page (version 9) or, over them, on its pages (version 12). */
const fastened = { tie: Tie.optional() }

/** The paper a page is drawn on. */
const Paper = z.enum(['blank', 'ruled', 'grid', 'dots'])

const mathContent = { tex: Str, value: Str.optional() }
/** alt: a plain description for screen readers and the AI. caption: shown under the picture, as inline Markdown. */
const imageContent = { asset: Hash, alt: Str.optional(), caption: Str.optional() }
/** The narrowest a picture in a text is, in thousandths of the text's width. */
export const MIN_PICTURE = 50
/** The most of its text's width a picture with words beside it takes when it gives no width of its own. */
export const BESIDE_WIDTH = 400
/**
 * A picture in a text (version 10): `width`, its width as a share of the text's, in thousandths (missing: its own size,
 * at most as wide as the text); and `wrap`, the side it stands on with the words beside it (missing: on a line of its own).
 */
const pictureInText = { width: z.int().min(MIN_PICTURE).max(1000).optional(), wrap: z.enum(['left', 'right']).optional() }
/** A picture on a page (version 10): `behind`, drawn under the words there; `fixed`, it stays in its place, fastened to no words. */
const pictureOnPage = { behind: z.literal(true).optional(), fixed: z.literal(true).optional() }
const diagramContent = { lang: z.literal('mermaid'), src: Str }

/** The most nodes one node points to, and the most characters a link's words hold. */
export const MAX_LINKS = 64
export const MAX_LABEL = 200

/** A side of a card. */
export const Side = z.enum(['top', 'right', 'bottom', 'left'])
export type Side = z.infer<typeof Side>

/**
 * A link, kept on the node it leaves (version 6): the node it points to, and its words if it has any. Its path is
 * never kept: it is drawn from the two nodes each time (board/route.ts), in right angles unless `path` says
 * otherwise, as an arrow unless `head` says none, as a plain line unless `line` says dotted or thick.
 */
export const Link = z.strictObject({
  node: Id,
  label: Str.min(1)
    .max(MAX_LABEL)
    .refine((label) => !/[\r\n]/u.test(label), { error: "A link's words are one line." })
    .optional(),
  path: z.enum(['straight', 'curved']).optional(),
  line: z.enum(['dotted', 'thick']).optional(),
  head: z.literal('none').optional(),
  /** On a canvas (version 11): the side of the card it leaves, the side it comes to, and where they are the nearest ones, neither. */
  from: Side.optional(),
  at: Side.optional(),
  /** An arrow at both its ends, and its own colour: on a canvas. */
  both: z.literal(true).optional(),
  color: AnyColor.optional(),
}).refine((link) => link.both === undefined || link.head === undefined, { error: 'An arrow at both ends (both) is not one without an arrow (head: none).' })
export type Link = z.infer<typeof Link>

const NO_WAY_OUT = 'What points nowhere has no "to": leave it out.'
const TO_ITSELF = { error: 'A block does not point to itself.' }
const TWICE = { error: 'A block points to another once: one link for each pair.' }
interface Pointing {
  id: string
  to?: Link[] | undefined
}
const notItself = (block: Pointing): boolean => !Array.isArray(block.to) || block.to.every((link) => link?.node !== block.id)
const oncePerPair = (block: Pointing): boolean => !Array.isArray(block.to) || new Set(block.to.map((link) => link?.node)).size === block.to.length
const Links = z.array(Link).min(1, { error: NO_WAY_OUT }).max(MAX_LINKS)

/**
 * What everything placed on a canvas has besides (version 11), but ink: its colour, and the arrows that leave it, kept
 * on it as a step's are.
 */
const onCanvas = { color: AnyColor.optional(), to: Links.optional() }

const frame = z
  .strictObject({
    ...base,
    type: z.literal('frame'),
    ...free,
    kids: z.array(Id),
    next: Id.optional(),
    /** A card of a canvas (version 11): how tall it is at least, however few its words. */
    least: Len.optional(),
    ...fastened,
    ...onCanvas,
  })
  .refine(notItself, TO_ITSELF)
  .refine(oncePerPair, TWICE)
const text = z
  .strictObject({
    ...base,
    type: z.literal('text'),
    ...child,
    role: Role,
    indent: z.int().min(0).max(8),
    md: Str,
    style: Style.optional(),
    /** A ticked to-do item. */
    done: z.literal(true).optional(),
  })
  .refine((block) => block.done === undefined || block.role === 'todo', {
    error: 'done is only for to-do items (role todo).',
  })
const mathFree = z.strictObject({ ...base, type: z.literal('math'), ...free, ...mathContent, ...fastened, ...onCanvas }).refine(notItself, TO_ITSELF).refine(oncePerPair, TWICE)
const mathChild = z.strictObject({ ...base, type: z.literal('math'), ...child, ...mathContent })
const imageFree = z
  .strictObject({ ...base, type: z.literal('image'), ...free, ...imageContent, ...pictureOnPage, ...fastened, ...onCanvas })
  .refine(notItself, TO_ITSELF)
  .refine(oncePerPair, TWICE)
  .refine((block) => block.fixed === undefined || block.tie === undefined, { error: 'A picture that stays in its place (fixed) is fastened to no words: leave out tie.' })
const imageChild = z.strictObject({ ...base, type: z.literal('image'), ...child, ...imageContent, ...pictureInText })
const diagramFree = z.strictObject({ ...base, type: z.literal('diagram'), ...free, ...diagramContent, ...fastened, ...onCanvas }).refine(notItself, TO_ITSELF).refine(oncePerPair, TWICE)
const diagramChild = z.strictObject({ ...base, type: z.literal('diagram'), ...child, ...diagramContent })
const ink = z.strictObject({
  ...base,
  type: z.literal('ink'),
  ...free,
  strokes: z.array(Stroke),
  text: Str.optional(),
  /** The node of a board this ink was written on (version 6), or the card of a canvas (version 11): it moves with it, and goes when it does. */
  on: Id.optional(),
  ...fastened,
})

/**
 * The shapes a board's node may have (version 6): the fourteen a Mermaid flowchart writes with a pair of brackets
 * (board/shape.ts has each one's brackets), so a flowchart written in Mermaid is kept as it was written.
 */
export const NodeShape = z.enum(['box', 'round', 'pill', 'subroutine', 'cylinder', 'circle', 'double-circle', 'flag', 'diamond', 'hexagon', 'slant', 'slant-back', 'trapezoid', 'trapezoid-down'])
export type NodeShape = z.infer<typeof NodeShape>

/** A step's name in the code of its flowchart: A, step-1, 開始. Letters, digits and _, joined by a hyphen or a dot. */
export const MAX_STEP_NAME = 64
export const StepName = Str.max(MAX_STEP_NAME).regex(/^[\p{L}\p{M}\p{N}_]+(?:[-.][\p{L}\p{M}\p{N}_]+)*$/u, { error: "A step's name in the code is letters, digits and _, which a hyphen or a dot may join: A, step-1." })

/**
 * A node of a board (version 6): a shape with words in it, placed on the board's page, and the nodes it points to.
 * A node with no way out has no `to`. Its words are inline Markdown, as a paragraph's.
 */
const node = z
  .strictObject({
    ...base,
    type: z.literal('node'),
    ...free,
    shape: NodeShape,
    md: Str,
    color: AnyColor.optional(),
    /** Its name in the flowchart's code (version 11), so that A is still A there tomorrow. Missing: it is given one there, s1, s2… */
    name: StepName.optional(),
    to: Links.optional(),
  })
  .refine(notItself, TO_ITSELF)
  .refine(oncePerPair, TWICE)

/** The most characters an area's name holds. */
export const MAX_AREA_NAME = 80

/**
 * An area of a board (version 7): a rectangle on the board's page, named, that prints as one page. It holds nothing
 * and joins nothing: what lies inside it is what it prints, and moving it never moves that. On a canvas (version 11) it
 * is a group: a named box round the cards in it, with a colour and arrows as a card has.
 */
const area = z
  .strictObject({
    ...base,
    type: z.literal('area'),
    ...free,
    name: Str.max(MAX_AREA_NAME).refine((name) => !/[\r\n]/u.test(name), { error: "An area's name is one line." }),
    ...onCanvas,
  })
  .refine(notItself, TO_ITSELF)
  .refine(oncePerPair, TWICE)
  .refine((block) => block.w > 0 && block.h > 0, { error: 'An area has a width and a height: it prints what lies inside it.' })

/** The most characters the name of a card's note or file holds. */
export const MAX_EMBED_NAME = 200

/**
 * A card of a canvas (version 11) that shows something kept elsewhere: a note of the library, by its id, as it is now
 * and never a copy of it; or a file kept with the note, as a picture's bytes are. `name` is the note's title when it was
 * put there, said when the note is not to be found, or the file's own name.
 */
const embed = z
  .strictObject({
    ...base,
    type: z.literal('embed'),
    ...free,
    note: Id.optional(),
    asset: Hash.optional(),
    name: Str.max(MAX_EMBED_NAME).refine((name) => !/[\r\n]/u.test(name), { error: "A card's name is one line." }),
    ...onCanvas,
  })
  .refine((block) => (block.note === undefined) !== (block.asset === undefined), { error: 'A card shows a note (note) or a file (asset): one of them.' })
  .refine(notItself, TO_ITSELF)
  .refine(oncePerPair, TWICE)

/**
 * A page break on a note's long page (version 8): a new page starts at its height, on paper of this size and style
 * where it gives them (else on the paper before it). It shows nothing on the long page, and lies across it (x 0, the
 * paper's width, no height) so that it moves down with what lies below a text that grows.
 */
const pageBreak = z
  .strictObject({
    ...base,
    type: z.literal('break'),
    ...free,
    paper: z.strictObject({ w: z.int().positive(), h: z.int().positive() }).optional(),
    bg: Paper.optional(),
  })
  .refine((block) => block.x === 0 && block.h === 0, { error: 'A page break lies across the page at a height: x is 0, and h is 0.' })

/** One cell of a table: inline Markdown, like a text block's md, on one line. */
const Cell = Str.refine((cell) => !/[\r\n]/u.test(cell), { error: 'A table cell is one line: it holds no line breaks.' })
/** A table's cells, row by row. Every row has the same number of cells. */
const Rows = z
  .array(z.array(Cell).min(1, { error: 'A table row has at least one cell.' }))
  .min(1, { error: 'A table has at least one row.' })
  .refine((rows) => rows.every((row) => row.length === rows[0]!.length), { error: 'Every row of a table has the same number of cells.' })
/** How a table is drawn, besides the grid it has when this is missing (version 2). */
export const TableLook = z.enum(['lines', 'banded', 'header'])
export type TableLook = z.infer<typeof TableLook>
/** Shares are in thousandths: whole numbers, so a saved file holds no floats. */
const SHARES = 1000
/** The tallest a table's row is made: 1 m, in 0.01 mm. */
export const MAX_ROW_HEIGHT = 100_000

/**
 * A table sits in a frame. head: the first row is a header. alt and caption
 * as on a picture. From version 2, a person may size and style it, as in Word; from version 10, its rows too.
 */
const table = z
  .strictObject({
    ...base,
    type: z.literal('table'),
    ...child,
    rows: Rows,
    head: z.literal(true).optional(),
    alt: Str.optional(),
    caption: Str.optional(),
    /** Each column's share of the table's width, in thousandths, adding up to 1000. Equal columns when missing. */
    cols: z.array(z.int().min(1)).optional(),
    /** The table's width as a share of its frame's, in thousandths, from 200 to 1000. The frame's whole width when missing. */
    width: z.int().min(200).max(SHARES).optional(),
    look: TableLook.optional(),
    /** Each row's least height, in 0.01 mm: 0 for a row as tall as its words. Every row as its words when missing. */
    heights: z.array(z.int().min(0).max(MAX_ROW_HEIGHT)).optional(),
    /** The room at the table's left, as a share of its frame's width, in thousandths. None when missing. */
    left: z.int().min(1).max(800).optional(),
  })
  .refine((block) => block.cols === undefined || !Array.isArray(block.rows) || (block.cols.length === block.rows[0]?.length && block.cols.reduce((sum, share) => sum + share, 0) === SHARES), {
    error: 'cols holds one share for each column, in thousandths, adding up to 1000.',
  })
  .refine((block) => block.heights === undefined || !Array.isArray(block.heights) || !Array.isArray(block.rows) || (block.heights.length === block.rows.length && block.heights.some((height) => height > 0)), {
    error: 'heights holds one height for each row, in 0.01 mm, 0 for a row as tall as its words: leave it out when every row is.',
  })
  .refine((block) => block.left === undefined || block.left + (block.width ?? SHARES) <= SHARES, { error: "left and width together are at most 1000, the whole of the frame's width: give a table with room at its left a width." })

/**
 * Any block. Math, image and diagram blocks can be free or children, so they
 * have two variants each. (Zod's discriminated unions cannot hold those
 * pairs, so this is a plain union; validate/shape.ts picks the variant.)
 */
export const Block = z.union([
  frame,
  text,
  mathFree,
  mathChild,
  imageFree,
  imageChild,
  diagramFree,
  diagramChild,
  ink,
  table,
  node,
  area,
  embed,
  pageBreak,
])
export type Block = z.infer<typeof Block>
export type BlockType = Block['type']
export type FreeBlock = Extract<Block, { page: string }>
export type ChildBlock = Extract<Block, { parent: string }>
export type Frame = z.infer<typeof frame>
export type TextBlock = z.infer<typeof text>
export type TableBlock = z.infer<typeof table>
export type InkBlock = z.infer<typeof ink>
export type NodeBlock = z.infer<typeof node>
export type AreaBlock = z.infer<typeof area>
export type EmbedBlock = z.infer<typeof embed>
export type BreakBlock = z.infer<typeof pageBreak>
/** What a link may leave and come to: a step of a flowchart; on a canvas, everything placed on it but ink. */
export type LinkedBlock = Extract<FreeBlock, { to?: Link[] | undefined }>
/** What has a colour and arrows on a canvas: its cards and its groups. */
export type CanvasBlock = Exclude<LinkedBlock, NodeBlock>
/** The blocks that may be fastened to a text's words: what a person writes, draws or puts on a page. */
export type FastenedBlock = Extract<FreeBlock, { tie?: Tie | undefined }>

/** What a block is fastened to; none for one that is not, or never is (a board's node, a page break). */
export function tieOf(block: Block | undefined): Tie | undefined {
  return block !== undefined && 'tie' in block ? block.tie : undefined
}

/** The links that leave a block: a step's, or those of a canvas's cards and groups. */
export function linksOf(block: Block | undefined): readonly Link[] {
  return (block !== undefined && 'to' in block ? block.to : undefined) ?? []
}

const JOINED: ReadonlySet<BlockType> = new Set(['frame', 'math', 'image', 'diagram', 'area', 'embed'])
/** Whether links join a block, on a canvas or on a flowchart: a card or a group there, a step here. */
export function isLinked(block: Block | undefined, canvas: boolean): block is LinkedBlock {
  return block !== undefined && 'page' in block && (canvas ? JOINED.has(block.type) : block.type === 'node')
}

/** Whether ink written on a block belongs to it: a step's or a card's does, a group's does not. */
export function holdsInk(block: Block | undefined, canvas: boolean): block is LinkedBlock {
  return isLinked(block, canvas) && block.type !== 'area'
}

/** The kept file a block shows, by its hash: a picture's, or a card's. */
export function assetOf(block: Block): string | undefined {
  return block.type === 'image' || block.type === 'embed' ? block.asset : undefined
}

/** The schema for each block type, by placement. A missing entry means "not allowed". */
export const BLOCK_SHAPES: Record<BlockType, { free?: z.ZodType; child?: z.ZodType }> = {
  frame: { free: frame },
  text: { child: text },
  math: { free: mathFree, child: mathChild },
  image: { free: imageFree, child: imageChild },
  diagram: { free: diagramFree, child: diagramChild },
  ink: { free: ink },
  table: { child: table },
  node: { free: node },
  area: { free: area },
  embed: { free: embed },
  break: { free: pageBreak },
}

/** A page with a size: every page but a board's. */
export const SizedPage = z
  .strictObject({
    id: Id,
    w: z.int().positive(),
    h: z.int().positive(),
    bg: Paper,
    /** Free blocks on this page, back to front. */
    free: z.array(Id),
    /**
     * A note's one long page (version 8): endless downward, as long as what lies on it. `w` and `h` are the paper it
     * prints on; its pages are worked out from it whenever they are wanted, never stored.
     */
    long: z.literal(true).optional(),
    /** A long page that is endless across too: as wide as what lies on it, never narrower than its paper. */
    wide: z.literal(true).optional(),
  })
  .refine((page) => page.wide === undefined || page.long === true, { error: 'Only a long page (long: true) can be wide.' })
export type SizedPage = z.infer<typeof SizedPage>

/**
 * A board's page (version 6): endless every way, so it has no width and no height, and its blocks sit at any whole
 * number of 0.01 mm, below zero too.
 */
export const EndlessPage = z.strictObject({
  id: Id,
  endless: z.literal(true),
  bg: Paper,
  /** Free blocks on this page, back to front. */
  free: z.array(Id),
})
export type EndlessPage = z.infer<typeof EndlessPage>

export const Page = z.union([SizedPage, EndlessPage])
export type Page = z.infer<typeof Page>

/** Whether a page is a board's: endless, with no size. */
export function isEndless(page: Page): page is EndlessPage {
  return 'endless' in page
}

/** A note's one long page (version 8). */
export type LongPage = SizedPage & { long: true }

/** Whether a page is a note's long page (version 8). */
export function isLong(page: Page | undefined): page is LongPage {
  return page !== undefined && !isEndless(page) && page.long === true
}

/** A note's long page, when it is made of one (version 8). */
export function longPageOf(doc: Pick<PlainDoc, 'pages' | 'page'>): LongPage | undefined {
  const page = doc.pages.length === 1 ? doc.page[doc.pages[0]!] : undefined
  return isLong(page) ? page : undefined
}

/** A page with a size, or none: for a page that may not be there, or is a board's. */
export function sizedPage(page: Page | undefined): SizedPage | undefined {
  return page !== undefined && !isEndless(page) ? page : undefined
}

/** A page's size. An endless page has none: code that lays out by a page's edges is never given one. */
export function sized(page: Page): SizedPage {
  if (isEndless(page)) throw new Error(`Page ${page.id} is a board's endless page: it has no width or height.`)
  return page
}

/** Metadata of an image. The bytes live outside the JSON, keyed by content hash. */
export const Asset = z.strictObject({
  mime: z.string().regex(/^[a-z]+\/[a-z0-9.+-]+$/, { error: 'mime must look like image/png.' }),
  w: z.int().positive().optional(),
  h: z.int().positive().optional(),
  bytes: z.int().nonnegative(),
})
export type Asset = z.infer<typeof Asset>

/**
 * The pen's switches: each person's
 * defaults are kept in their browser, and a note may override any of them;
 * the overrides travel with the note's file (`Doc.pen`).
 */
export const PenSettings = z.strictObject({
  /** Fingers never draw once a pen is seen (auto), never (always), or draw too (off). */
  penOnly: z.enum(['auto', 'always', 'off']),
  /** Straight lines, and arrows: by holding the pen still at the end, or also on their own as the pen lifts, when clearly one. */
  lines: z.enum(['off', 'hold', 'auto']),
  /** Shapes by holding the pen still at the end. */
  shapes: z.enum(['off', 'hold']),
  /** How much a stroke is smoothed. It never makes the ink late (ink/smooth.ts). */
  smoothing: z.int().min(0).max(3),
  /**
   * Tidy handwriting (stage 2;, 17 October 2026): off; only with the Tidy button (demand); each word as the
   * next one starts (word); and each line levelled as the next one starts too (line).
   */
  neaten: z.enum(['off', 'demand', 'word', 'line']),
  /**
   * Tidy: the line a finished line's words are put on: its first word's, the
   * one most of its words sit on, or its last word's.
   */
  anchor: z.enum(['first', 'most', 'last']),
  /**
   * Tidy: the gap a finished line's words are spaced to: the line's usual gap,
   * its first gap, a little tighter or wider than usual, or the gaps as written (only words written over each other
   * moved apart).
   */
  wordGap: z.enum(['usual', 'first', 'tighter', 'wider', 'written']),
  /** Handwriting to text: on demand, or live (only with a fast recogniser). */
  toText: z.enum(['off', 'demand', 'live']),
  /** A zigzag over strokes deletes them. */
  scratch: z.boolean(),
  /** A loop drawn and held becomes a lasso. */
  circleLasso: z.boolean(),
  /** The symbols corrected as the pen lifts; none, to correct none. */
  symbols: z.array(SymbolKind),
  /** How hard a press makes a line full width; off, an even width, as a mouse draws. */
  pressure: z.enum(['off', 'soft', 'normal', 'firm']),
})
export type PenSettings = z.infer<typeof PenSettings>

/** The switches a note sets for itself. */
export const PenOverrides = PenSettings.partial()
export type PenOverrides = z.infer<typeof PenOverrides>

/** A YouTube video's id: 11 letters, digits, - and _. */
const YouTubeId = z.string().regex(/^[A-Za-z0-9_-]{11}$/, { error: 'A YouTube video id is 11 letters, digits, - or _.' })
/** A crop of a video, in thousandths of its width and height from its top left. */
const Crop = z
  .strictObject({ x: z.int().min(0).max(999), y: z.int().min(0).max(999), w: z.int().min(1).max(1000), h: z.int().min(1).max(1000) })
  .refine((c) => c.x + c.w <= 1000 && c.y + c.h <= 1000, { error: 'A crop stays inside the video.' })

/**
 * A video's transcript: its lines, each from a time in tenths of a second, in
 * order; pasted by the person (from YouTube's own "Show transcript", or a subtitle file), kept with the note.
 */
export const Transcript = z
  .array(z.strictObject({ t: z.int().nonnegative(), text: Str }))
  .max(50_000)
  .refine((lines) => lines.every((line, i) => i === 0 || line.t >= lines[i - 1]!.t), { error: 'A transcript runs in time order.' })

/**
 * A program's place (version 4; stage 4 of other programs inside ShellNote): a slide of
 * PowerPoint (its stable id, and its number then), a page of a PDF, a browser's address, a file and line of VS Code.
 */
export const Place = z.union([
  z.strictObject({ slide: z.int().nonnegative(), n: z.int().positive(), deck: Str.optional() }),
  z.strictObject({ page: z.int().positive(), file: Str.optional() }),
  z.strictObject({ address: Str }),
  z.strictObject({ file: Str, line: z.int().positive().optional() }),
])
export type Place = z.infer<typeof Place>

/**
 * A video beside the note: a YouTube video, played in YouTube's own
 * player and never stored, or a video file of the person's own, kept with the note as an asset, which may be cropped.
 * Either may keep a transcript.
 */
export const Media = z.union([
  z.strictObject({ id: Id, kind: z.literal('youtube'), video: YouTubeId, title: Str.optional(), transcript: Transcript.optional() }),
  z.strictObject({ id: Id, kind: z.literal('file'), asset: Hash, name: Str.optional(), crop: Crop.optional(), transcript: Transcript.optional() }),
])
export type Media = z.infer<typeof Media>

/**
 * Another program written beside (version 4; stage 4 of other programs inside ShellNote): its file and title, and the
 * words of each place seen, each place once, as a video's transcript is kept. A list of its own beside the videos.
 */
export const ProgramSource = z.strictObject({
  id: Id,
  program: Str,
  title: Str.optional(),
  places: z.array(z.strictObject({ place: Place, words: Str })).max(10_000).optional(),
})
export type ProgramSource = z.infer<typeof ProgramSource>

/**
 * A part of a video marked in the note (yv1's ▶ marks): which video, from and to, in tenths of a second, and where it
 * sits, on which page, in the page's units.
 */
export const Clip = z
  .strictObject({ id: Id, media: Id, from: z.int().nonnegative(), to: z.int().nonnegative(), page: Id, x: z.int(), y: z.int(), note: Str.optional() })
  .refine((c) => c.to > c.from, { error: 'A clip ends after it starts.' })
export type Clip = z.infer<typeof Clip>

/**
 * What a note is for (version 5): typing (text), the pen (sketch), or both (mixed). It chooses the tools shown first,
 * the paper of new pages and the library's picture; it never changes what the note holds. A board (version 6) is
 * made as one and stays one: its one page is endless, where the others' pages have a size.
 */
export const NoteKind = z.enum(['text', 'sketch', 'mixed', 'board'])
export type NoteKind = z.infer<typeof NoteKind>

/**
 * How a note's pages are shown (version 5): one below another with a gap (pages), or as one sheet with no breaks
 * (seamless), the margins between two pages folded away. The pages are the same either way: a view, never a change.
 * A note of one long page (version 8) shows it as it is (seamless: Endless), or the pages worked out from it (pages).
 */
export const NoteView = z.enum(['pages', 'seamless'])
export type NoteView = z.infer<typeof NoteView>

/** The whole document. Use validateDoc() to check one: it gives clearer errors. */
export const Doc = z.strictObject({
  v: z.literal(SCHEMA_VERSION),
  id: Id,
  title: Str,
  /** What the note is for (version 5). Missing: mixed, as every note before. */
  kind: NoteKind.optional(),
  /** A board made as a canvas (version 11): cards, groups and arrows, where a flowchart has steps and links. It stays one. */
  canvas: z.literal(true).optional(),
  /** How its pages are shown (version 5). Missing: pages, as every note before. */
  view: NoteView.optional(),
  /** Its cover picture (version 5): one of its own assets, shown in the library. */
  cover: Hash.optional(),
  /** +1 for each applied transaction. */
  rev: z.int().nonnegative(),
  /** Page order. */
  pages: z.array(Id),
  page: z.record(Id, Page),
  /** Every block, flat: any block is one lookup away. */
  block: z.record(Id, Block),
  asset: z.record(Hash, Asset),
  /** The user's own notebook rules, one short line each. */
  rules: z.array(Str),
  /** The pen switches this note sets for itself (version 3). */
  pen: PenOverrides.optional(),
  /** The videos beside the note (version 3, 17 October 2026). */
  media: z.array(Media).optional(),
  /** Parts of those videos marked in the note. */
  clips: z.array(Clip).optional(),
  /** Other programs written beside (version 4). */
  programs: z.array(ProgramSource).max(1000).optional(),
})
/** A note as data, where it leaves the app or comes into it (a file, storage, JSON): its blocks one plain object. */
export type PlainDoc = z.infer<typeof Doc>
/** A note in the app: its blocks kept in parts (blocks.ts), so that a change copies only what it touches. */
export type Doc = Omit<PlainDoc, 'block'> & { block: Blocks }

/** A note from its plain form: its blocks put in parts, in their order. */
export function docOf(plain: PlainDoc): Doc {
  return { ...plain, block: Blocks.of(plain.block) }
}

/** A note's plain form, for where it leaves the app as data: its blocks one object again, in their order. */
export function plainOf(doc: Doc): PlainDoc {
  return { ...doc, block: doc.block.toJSON() }
}

/** The document-level fields that `update` may set. */
export const DocFields = Doc.pick({ title: true, kind: true, view: true, cover: true, rules: true, pen: true, media: true, clips: true, programs: true })

/** Whether a block holds something only version 10 has. */
function needsTen(block: Block): boolean {
  if (block.type === 'table') return block.heights !== undefined || block.left !== undefined
  if (block.type !== 'image') return false
  return 'page' in block ? block.behind !== undefined || block.fixed !== undefined : block.width !== undefined || block.wrap !== undefined
}

/**
 * The version a note is written as when it leaves the app (its file, the library's copies): the lowest that holds
 * everything in it. Version 7 adds only a board's areas, and version 8 only a note's long page, its page breaks and the
 * room above a block, so a note with none of these is written as version 6, and an app of version 6 on another device
 * still opens it; version 9 adds only what is fastened to words, and version 10 only a table's row heights and room at its
 * left, and how a picture lies in its text or under it; version 11 only canvases, and the names of a board's steps; and
 * version 12 only what is fastened to words on pages. Read again, it is brought up to the current version as any older note is.
 */
export function writtenVersion(doc: Doc | PlainDoc): number {
  const long = doc.pages.some((id) => isLong(doc.page[id]))
  let version = doc.canvas ? 11 : long ? 8 : 6
  // eslint-disable-next-line no-restricted-syntax -- a note as data: its blocks one plain object
  const lists = doc.block instanceof Blocks ? doc.block.lists() : [Object.values(doc.block)]
  for (const list of lists) {
    const held = heldIn(list)
    version = Math.max(version, held.version, held.tied && !long ? 12 : 0)
  }
  return version
}

/** Whether anything in a note is fastened to words. */
export function holdsTies(blocks: Blocks): boolean {
  for (const list of blocks.lists()) if (heldIn(list).tied) return true
  return false
}

/** The lowest version that holds a block. */
function blockVersion(block: Block): number {
  if (block.type === 'node' && block.name !== undefined) return 11
  if (needsTen(block)) return 10
  if (tieOf(block) !== undefined) return 9
  if (block.type === 'break' || ('above' in block && block.above !== undefined)) return 8
  return block.type === 'area' ? 7 : 6
}

/** The same for one of the lists a note's blocks are kept in, and whether anything in it is fastened to words, looked at once: a list never changes. */
const versions = new WeakMap<readonly (Block | undefined)[], { version: number; tied: boolean }>()
function heldIn(list: readonly (Block | undefined)[]): { version: number; tied: boolean } {
  let held = versions.get(list)
  if (!held) {
    held = { version: 6, tied: false }
    for (const block of list) {
      if (block === undefined) continue
      held.version = Math.max(held.version, blockVersion(block))
      held.tied ||= tieOf(block) !== undefined
    }
    versions.set(list, held)
  }
  return held
}

/** A note as it is written, as data: `writtenVersion` its version, its blocks one plain object, the rest as it is. */
export function forWriting(doc: Doc): Omit<PlainDoc, 'v'> & { v: number } {
  return { ...plainOf(doc), v: writtenVersion(doc) }
}
