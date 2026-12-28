// apply(): the only way to change a document. The
// editor, the AI, undo and MCP all go through it, which is what makes every AI
// edit checkable and undoable with no extra code.
import { Draft } from './draft.js'
import { idTaken } from './ids.js'
import { heightsKept } from './rows.js'
import { assetOf, BLOCK_SHAPES, DocFields, holdsInk, holdsTies, isEndless, isLinked, isLong, linksOf, longPageOf, MAX_BLOCKS, tieOf, type Block, type BlockType, type Doc, type Frame, type FreeBlock, type Id, type InkBlock, type SizedPage, type Tie } from './schema/doc.js'
import { checkOp, type MoveTo, type Op, type OpOf } from './schema/ops.js'
import { carried, sameTie } from './tie/carry.js'
import { tieProblem, tiesOn } from './tie/check.js'
import { has, isWellFormed, splitsCharacter } from './util.js'
import { CONTENT_FIELDS, checkContent, type ContentField, type ContentValidators } from './validate/content.js'
import { ValidationError, type ErrorCode } from './validate/errors.js'
import { checkBlock, checkPage, parseWith } from './validate/shape.js'

export interface ApplyOptions {
  /** For AI and MCP edits: the rev the edit was prepared against. Touching a block changed since is `stale`. */
  baseRev?: number
  /** Layer 3 checks for Markdown, LaTeX and Mermaid, supplied by the host. */
  validators?: ContentValidators
}

export interface Applied {
  /** The new document. The input document is never modified. */
  doc: Doc
  /** Operations that undo this transaction, in the order to apply them. */
  inverse: Op[]
  /** Ids of the blocks and pages that changed, plus the document id for document-level changes. */
  changed: Id[]
}

/**
 * Apply a transaction: a list of operations applied together. Either all of
 * them succeed or none do, and the document's `rev` goes up by one. Throws a
 * ValidationError with a hint. The input must be a valid document (see
 * validateDoc); the output always is.
 */
export function apply(doc: Doc, ops: readonly Op[], options: ApplyOptions = {}): Applied {
  if (ops.length === 0) return { doc, inverse: [], changed: [] }
  // All or nothing comes from here: every change goes into this copy (draft.ts), and a throw simply leaves it behind.
  const draft = new Draft(doc, options.baseRev)
  const undo: Op[][] = []
  ops.forEach((op, index) => {
    try {
      checkOp(op)
      undo.push(run(draft, op))
    } catch (error) {
      throw error instanceof ValidationError && ops.length > 1 ? error.inOp(index) : error
    }
  })
  // Last, and once: a board's nodes, links and ink, then the fields set anywhere in the transaction, are checked as
  // they finally stand. So a chart's nodes may be added in any order, each with its links.
  checkBoard(draft)
  undo.push(carryFastened(draft))
  if (options.validators) checkContent(draft.doc, draft.edited, options.validators)
  // The last operation undone first: each inverse assumes the document as its own operation left it.
  return { doc: draft.finish(), inverse: undo.reverse().flat(), changed: [...draft.changed] }
}

/** Apply one operation to the draft. Returns the operations that undo it. */
function run(draft: Draft, op: Op): Op[] {
  switch (op.op) {
    case 'add':
      return add(draft, op)
    case 'remove': {
      const back = removeBlock(draft, op.id)
      return [...back.readd, ...back.relink]
    }
    case 'update':
      return update(draft, op)
    case 'move':
      return move(draft, op)
    case 'splice':
      return splice(draft, op)
    case 'stroke':
      return stroke(draft, op)
    case 'page':
      return page(draft, op)
    case 'asset':
      return asset(draft, op)
  }
}

// ----- add and remove -------------------------------------------------------

/** Whether a note holds as many blocks as it may. The draft keeps the count, so a change adding many counts once. */
function full(draft: Draft): boolean {
  return draft.blockCount() >= MAX_BLOCKS
}

function add(draft: Draft, op: OpOf<'add'>): Op[] {
  const block = op.block
  if (idTaken(draft.doc, block.id)) {
    fail('duplicate_id', `The id ${block.id} is already used in this document. Choose a new id.`, { got: block.id })
  }
  // A note never grows past what its own file may hold (MAX_BLOCKS): it could be saved, and never opened again.
  if (full(draft)) fail('bad_doc', `A note holds at most ${MAX_BLOCKS.toLocaleString('en')} blocks, and this one is full. Start another note for more.`)
  if (block.type === 'frame') {
    if (block.kids.length > 0) {
      fail('not_empty', `Frame ${block.id}: add a frame with empty kids, then add each child with its own add.`)
    }
    if (block.next !== undefined) checkContinuation(draft, block.id, block.next)
  }
  checkAssetThere(draft, block)
  if ('parent' in block) {
    const frame = needFrame(draft, block.parent)
    const at = op.at ?? frame.kids.length
    checkIndex(at, frame.kids.length, `Frame ${frame.id}`)
    draft.insert(frame.id, at, block.id)
  } else {
    const page = draft.page(block.page) ?? missing('page', block.page)
    const at = op.at ?? page.free.length
    checkIndex(at, page.free.length, `Page ${page.id}`)
    draft.insert(page.id, at, block.id)
  }
  draft.putBlock(block)
  if (tieOf(block)) draft.fastened.add(block.id)
  for (const field of CONTENT_FIELDS) if (has(block, field)) draft.markEdited(block.id, field)
  // A step or a card added after ink this transaction put on it: taken away, it would take that ink with it, ahead of
  // the ink's own undo. So its undo lets go of the ink first.
  const held = inkHeld(draft, block.id)
  return [...held.map((id): Op => ({ op: 'update', id, set: { on: null } })), { op: 'remove', id: block.id }]
}

/**
 * The ink on a block being added. Only ink put on it earlier in the same transaction can be there: other ink is on
 * blocks that are there.
 */
function inkHeld(draft: Draft, node: Id): Id[] {
  return [...(draft.inkOn.get(node) ?? [])].filter((id) => {
    const ink = draft.block(id)
    return ink?.type === 'ink' && ink.on === node
  })
}

/**
 * Remove a block; a frame takes its children with it. Returns the operations
 * that put everything back: `readd` re-adds the blocks, then `relink` restores
 * continuation links (`next`), which can only point at frames that exist.
 */
function removeBlock(draft: Draft, id: Id): { readd: Op[]; relink: Op[] } {
  const block = needBlock(draft, id)
  draft.checkFresh(id)
  // On a board, what belongs to a block goes with it: the ink written on it, and the links others had to it.
  const joined = 'page' in block && isEndless(draft.page(block.page)!) ? draft.belonging(id) : undefined
  if (joined && (joined.ink.length > 0 || joined.links.length > 0)) return removeJoined(draft, block as FreeBlock, joined)
  const at = indexIn(draft, block)
  if (block.type === 'frame') return removeFrame(draft, block, at)
  detach(draft, block, at)
  draft.dropBlock(id)
  return { readd: [{ op: 'add', block, at }], relink: [] }
}

/** Remove a frame, which lies at index `at` of its page, and its children with it: as removeBlock. */
function removeFrame(draft: Draft, block: Frame, at: number): { readd: Op[]; relink: Op[] } {
  const { id } = block
  detach(draft, block, at)
  draft.dropBlock(id)
  const { next, ...frame } = block
  const readd: Op[] = [{ op: 'add', block: { ...frame, kids: [] }, at }]
  const relink: Op[] = []
  block.kids.forEach((kidId, index) => {
    // A child changed since the edit was prepared stops the whole removal too.
    draft.checkFresh(kidId)
    readd.push({ op: 'add', block: needBlock(draft, kidId), at: index })
    draft.dropBlock(kidId)
  })
  if (next !== undefined) relink.push({ op: 'update', id, set: { next } })
  // A frame that continued in this one now ends where it is.
  for (const otherId of draft.continuing(id)) {
    const other = draft.block(otherId)
    if (other?.type === 'frame' && other.next === id) {
      const ended: Record<string, unknown> = { ...other }
      delete ended.next
      draft.putBlock(ended as Frame)
      relink.push({ op: 'update', id: other.id, set: { next: id } })
    }
  }
  return { readd, relink }
}

/**
 * Remove a step of a flowchart, or a card or a group of a canvas, with what belongs to it (asked of the draft, which
 * keeps it, rather than looked for among all the note's blocks each time): the ink written on it, and the links others
 * had to it. `readd` puts it and its ink back where they lay, front to back; `relink` gives the others their links
 * again.
 */
function removeJoined(draft: Draft, block: FreeBlock, { ink, links }: { ink: Id[]; links: Id[] }): { readd: Op[]; relink: Op[] } {
  const going: { block: Block; at: number }[] = [{ block, at: indexIn(draft, block) }]
  const relink = unlink(draft, block.id, links)
  for (const id of ink) {
    // Ink changed since the edit was prepared stops the whole removal, as a frame's child does.
    draft.checkFresh(id)
    const block = needBlock(draft, id)
    going.push({ block, at: indexIn(draft, block) })
  }
  // From the end of the page's list, so that each index still holds as the ones after it go, and putting them back in
  // list order restores every index.
  going.sort((a, b) => b.at - a.at)
  const readd: Op[] = []
  for (const { block, at } of going) {
    // A card with words in it takes them along, and its undo gives them back right after it.
    const back = block.type === 'frame' ? removeFrame(draft, block, at) : undefined
    if (!back) {
      detach(draft, block, at)
      draft.dropBlock(block.id)
    }
    readd.unshift(...(back?.readd ?? [{ op: 'add', block, at } as const]))
    relink.push(...(back?.relink ?? []))
  }
  return { readd, relink }
}

/** Take the links to block `id` off the blocks they leave (`from`). Returns the operations that give them back. */
function unlink(draft: Draft, id: Id, from: readonly Id[]): Op[] {
  const back: Op[] = []
  for (const each of from) {
    const other = needBlock(draft, each)
    if (!('to' in other) || !other.to) continue
    const kept = other.to.filter((link) => link.node !== id)
    const { to, ...rest } = other
    draft.putBlock((kept.length > 0 ? { ...rest, to: kept } : rest) as Block)
    back.push({ op: 'update', id: each, set: { to } })
  }
  return back
}

// ----- update ---------------------------------------------------------------

const BLOCK_FIELDS: Record<BlockType, readonly string[]> = {
  frame: ['next', 'least'],
  text: ['role', 'indent', 'md', 'style', 'done'],
  math: ['tex', 'value'],
  image: ['asset', 'alt', 'caption'],
  diagram: ['src'],
  ink: ['text', 'on'],
  table: ['rows', 'head', 'alt', 'caption', 'cols', 'width', 'look', 'heights', 'left'],
  node: ['shape', 'md', 'color', 'name', 'to'],
  area: ['name'],
  embed: ['note', 'asset', 'name'],
  break: ['paper', 'bg'],
}
/** What a picture has only in a text, and only on a page (version 10): it leaves them behind as it goes from one to the other. */
const PICTURE_IN_TEXT = ['width', 'wrap']
const PICTURE_ON_PAGE = ['behind', 'fixed']
/** What everything placed on a canvas has, but ink: it leaves them behind in a text. A step has its own. */
const ON_CANVAS = ['color', 'to']
/** What may be fastened to words, placed on a note's long page. */
const FASTENED: ReadonlySet<BlockType> = new Set(['frame', 'math', 'image', 'diagram', 'ink'])
/**
 * A page's paper, its size and style; and for a note's page, whether it is the note's one long page, and endless across
 * too. A note's pages become one long page, and it becomes pages again, in one change (checkBoard).
 */
const PAGE_FIELDS = ['w', 'h', 'bg', 'long', 'wide']
/** A board's endless page has no size to set. */
const ENDLESS_FIELDS = ['bg']
const DOC_FIELDS = ['title', 'kind', 'view', 'cover', 'rules', 'pen', 'media', 'clips', 'programs']

const MOVED = 'Use move to change where a block is.'
const BLOCK_ELSEWHERE: Record<string, string> = {
  page: MOVED,
  parent: MOVED,
  x: MOVED,
  y: MOVED,
  above: 'Room above a block is kept only for a block in a frame: a block on a page is placed by x and y.',
  tie: "Only what a person writes, draws or puts on a note's page (ink, a picture, a formula, a diagram, a frame) is fastened to words: not a block in a frame, which stays in its text already.",
  wrap: "The side a picture stands on in a text, for a picture in a frame: on a page, say whether it is drawn behind the words (behind).",
  behind: 'Drawn under the words, for a picture placed on a page: in a frame, say which side it stands on (wrap).',
  fixed: 'Fastened to no words, for a picture placed on a page: one in a frame stays with its text.',
  kids: "Use add, remove and move to change a frame's children.",
  strokes: 'Use stroke to add or remove strokes.',
  id: 'Ids never change.',
  type: 'A type never changes: remove the block and add a new one.',
  r: 'apply sets r.',
}
const PAGE_ELSEWHERE: Record<string, string> = {
  id: 'Ids never change.',
  endless: "A board's page is endless and every other page has a size: neither becomes the other.",
  long: "A board's page is endless every way: it is never a note's long page.",
  wide: "A board's page is endless every way already.",
  w: "A board's page is endless: it has no width.",
  h: "A board's page is endless: it has no height.",
  free: 'Use add, remove and move to change what is on a page.',
}
const DOC_ELSEWHERE: Record<string, string> = {
  v: 'The version changes only through migrations.',
  id: 'Ids never change.',
  rev: 'apply sets rev.',
  pages: 'Use page to add, remove or reorder pages.',
  page: 'Use page to add, remove or reorder pages.',
  block: 'Use the block operations: add, remove, update, move, splice, stroke.',
  asset: 'Use asset to add or remove assets.',
}

function update(draft: Draft, op: OpOf<'update'>): Op[] {
  // Checked here rather than in the schema: Zod's copy of `set` silently drops a
  // "__proto__" key, which checkFields must see in order to reject it.
  if (Object.keys(op.set).length === 0) fail('bad_shape', `update ${op.id}: set needs at least one field.`)
  if (op.id === draft.doc.id) {
    checkFields(op.set, DOC_FIELDS, DOC_ELSEWHERE, 'The document')
    // Fields it lacks are left out, not passed as undefined: `patch` would count them as there, and its undo could
    // not remove them again.
    const { title, kind, view, cover, rules, pen, media, clips, programs } = draft.doc
    const { next, undo } = patch(
      { title, ...(kind ? { kind } : {}), ...(view ? { view } : {}), ...(cover ? { cover } : {}), rules, ...(pen ? { pen } : {}), ...(media ? { media } : {}), ...(clips ? { clips } : {}), ...(programs ? { programs } : {}) },
      op.set,
    )
    const fields = parseWith(DocFields, next, 'The document')
    // A board's one page is endless and the other kinds' pages have a size, so a board is made as one and stays one.
    if ((fields.kind === 'board') !== (kind === 'board')) {
      fail('bad_field', kind === 'board' ? 'A board stays a board: its page is endless, and a note of another kind has pages with a size.' : 'A note does not become a board: a board is made as one, with its one endless page.')
    }
    checkMedia(draft, fields.media ?? [], fields.clips ?? [])
    // A cover is one of the note's own pictures, so it travels with the note.
    if (fields.cover !== undefined && !draft.asset(fields.cover)) missing('asset', fields.cover)
    draft.setDocFields({
      title: fields.title,
      kind: fields.kind ?? null,
      view: fields.view ?? null,
      cover: fields.cover ?? null,
      rules: fields.rules,
      pen: fields.pen ?? null,
      media: fields.media ?? null,
      clips: fields.clips ?? null,
      programs: fields.programs ?? null,
    })
    return [{ op: 'update', id: op.id, set: undo }]
  }

  const page = draft.page(op.id)
  if (page) {
    checkFields(op.set, isEndless(page) ? ENDLESS_FIELDS : PAGE_FIELDS, PAGE_ELSEWHERE, `Page ${page.id}`)
    const set = { ...op.set }
    // A long page made pages again stops being endless across with it.
    if (set.long === null && !has(set, 'wide') && isLong(page) && page.wide) set.wide = null
    const { next, undo } = patch(page, set)
    if (next.wide !== undefined && next.long === undefined) fail('bad_field', `Page ${page.id}: only a note's long page is endless across. Make it long too (long: true), in a note of one page.`)
    draft.putPage(checkPage(next))
    return [{ op: 'update', id: page.id, set: undo }]
  }

  const block = needBlock(draft, op.id)
  draft.checkFresh(block.id)
  const picture = block.type !== 'image' ? [] : 'page' in block ? PICTURE_ON_PAGE : PICTURE_IN_TEXT
  const allowed = [...BLOCK_FIELDS[block.type], ...picture, ...('page' in block ? ['w', 'h', ...(FASTENED.has(block.type) ? ['tie'] : []), ...(isLinked(block, true) ? ON_CANVAS : [])] : ['above'])]
  checkFields(op.set, allowed, BLOCK_ELSEWHERE, `Block ${block.id} (${block.type})`)
  const set = { ...op.set }
  // `value` caches the result of `tex`, so a new tex clears it unless a value comes with it.
  if (block.type === 'math' && has(set, 'tex') && !has(set, 'value') && block.value !== undefined) set.value = null
  // Only to-do items can be ticked, so a block that stops being one loses its tick.
  if (block.type === 'text' && block.done && has(set, 'role') && set.role !== 'todo' && !has(set, 'done')) set.done = null
  // Rows added or taken away with no word of their heights: those that stayed keep theirs.
  if (block.type === 'table' && block.heights !== undefined && Array.isArray(set.rows) && set.rows.length !== block.rows.length && !has(set, 'heights')) set.heights = heightsKept(block.heights, block.rows, set.rows) ?? null
  // A picture that stays in its place is fastened to nothing.
  if (block.type === 'image' && set.fixed === true && tieOf(block) !== undefined && !has(set, 'tie')) set.tie = null
  // What points nowhere has no `to`: an empty list takes it away.
  if (Array.isArray(set.to) && set.to.length === 0) set.to = null
  const { next, undo } = patch(block, set)
  // An ink block can hold thousands of strokes, which update cannot change: skip re-checking each point.
  checkBlock(block.type === 'ink' ? { ...next, strokes: [] } : next)
  const updated = next as Block
  if (updated.type === 'frame' && updated.next !== undefined && has(set, 'next')) {
    checkContinuation(draft, updated.id, updated.next)
  }
  checkAssetThere(draft, updated)
  draft.putBlock(updated)
  if (has(set, 'tie')) draft.fastened.add(block.id)
  for (const field of CONTENT_FIELDS) if (has(set, field) && set[field] !== null) draft.markEdited(block.id, field)
  return [{ op: 'update', id: block.id, set: undo }]
}

function checkFields(
  set: Record<string, unknown>,
  allowed: readonly string[],
  elsewhere: Record<string, string>,
  where: string,
): void {
  for (const [key, value] of Object.entries(set)) {
    if (!allowed.includes(key)) {
      const why = has(elsewhere, key) ? elsewhere[key] : `There is no field "${key}".`
      fail('bad_field', `${where}: cannot set ${key}. ${why} Fields you can set: ${allowed.join(', ')}.`, {
        got: key,
        valid: allowed,
      })
    }
    if (value === undefined) fail('bad_shape', `${where}: ${key} is undefined. Use null to remove a field.`)
  }
}

/** Apply `set` to a copy of `target`: null removes a field. Also returns the `set` that undoes it. */
function patch(target: object, set: Record<string, unknown>): { next: Record<string, unknown>; undo: Record<string, unknown> } {
  const before = target as Record<string, unknown>
  const next: Record<string, unknown> = { ...before }
  const undo: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(set)) {
    undo[key] = has(before, key) ? before[key] : null
    if (value === null) delete next[key]
    else next[key] = value
  }
  return { next, undo }
}

// ----- move -----------------------------------------------------------------

function move(draft: Draft, op: OpOf<'move'>): Op[] {
  const block = needBlock(draft, op.id)
  draft.checkFresh(block.id)
  const before = placeOf(draft, block)
  const index = indexIn(draft, block)
  const shapes = BLOCK_SHAPES[block.type]
  const to = op.to
  // Fastened to words, a thing moved lies as much further from them, and one put on another page lies there by itself; its
  // undo gives back exactly how far it lay.
  const tie = tieOf(block)
  const back: Op[] = [{ op: 'move', id: block.id, to: before }, ...(tie ? [{ op: 'update', id: block.id, set: { tie } } as const] : [])]

  if ('parent' in to) {
    if (!shapes.child) {
      fail('wrong_type', `Block ${block.id} has type ${block.type}, which is placed on a page. Move it with { page, x, y }.`)
    }
    needFrame(draft, to.parent)
    // In a text it stays with its words by being among them.
    const { rest, left } = 'page' in block ? without(retied(block, undefined), [...PICTURE_ON_PAGE, ...ON_CANVAS]) : { rest: block, left: undefined }
    const moved = checkedPlace(placed(rest, { parent: to.parent }))
    // A card put into another's words is a card no more: the arrows to it go, and the ink on it lies on nothing.
    const freed = 'page' in block && isEndless(draft.page(block.page)!) ? letGoOf(draft, block.id) : []
    detach(draft, block, index)
    const frame = needFrame(draft, to.parent) // read again: detaching may have changed it
    // `to.at` counts in the list without the block, as it now stands.
    checkIndex(to.at, frame.kids.length, `Frame ${frame.id}`)
    draft.insert(frame.id, to.at, block.id)
    draft.putBlock(moved)
    return [...back, ...(left ? [{ op: 'update', id: block.id, set: left } as const] : []), ...freed]
  } else {
    if (!shapes.free) {
      fail('wrong_type', `Block ${block.id} has type ${block.type}, which sits inside a frame. Move it with { parent, at }.`)
    }
    const w = to.w ?? ('w' in block ? block.w : undefined)
    const h = to.h ?? ('h' in block ? block.h : undefined)
    if (w === undefined || h === undefined) {
      fail('bad_shape', `Block ${block.id} comes out of a frame, so give its size too: { page, x, y, w, h }.`)
    }
    if (!draft.page(to.page)) missing('page', to.page)
    // What a block has only in a frame (room above it; a picture's width and side there) it leaves there, and its undo gives it back.
    const { rest, left } = 'parent' in block ? without(block, ['above', ...(block.type === 'image' ? PICTURE_IN_TEXT : [])]) : { rest: block, left: undefined }
    const further = tie && 'page' in block && block.page === to.page ? { ...tie, dx: tie.dx + to.x - block.x, dy: tie.dy + to.y - block.y } : undefined
    const moved = checkedPlace(placed(tie ? retied(rest, further) : rest, { page: to.page, x: to.x, y: to.y, w, h }))
    detach(draft, block, index)
    const page = draft.page(to.page)!
    const samePage = 'page' in block && block.page === to.page
    // On the same page a block keeps its place in the stacking order unless told otherwise.
    const at = to.at ?? (samePage ? index : page.free.length)
    checkIndex(at, page.free.length, `Page ${page.id}`)
    draft.insert(page.id, at, block.id)
    draft.putBlock(moved)
    if (left) return [...back, { op: 'update', id: block.id, set: left }]
  }
  return back
}

/** Take the links to block `id`, and the ink on it, off it. Returns the operations that give them back. */
function letGoOf(draft: Draft, id: Id): Op[] {
  const { ink, links } = draft.belonging(id)
  const back = unlink(draft, id, links)
  for (const each of ink) {
    const { on, ...rest } = needBlock(draft, each) as InkBlock
    draft.putBlock(rest)
    back.push({ op: 'update', id: each, set: { on } })
  }
  return back
}

/** A block without some of its fields, and those it had, to be given back; `left` undefined when it had none. */
function without(block: Block, fields: readonly string[]): { rest: Block; left: Record<string, unknown> | undefined } {
  const rest: Record<string, unknown> = { ...block }
  const left: Record<string, unknown> = {}
  for (const field of fields) {
    if (rest[field] === undefined) continue
    left[field] = rest[field]
    delete rest[field]
  }
  return { rest: rest as Block, left: Object.keys(left).length > 0 ? left : undefined }
}

/** A block fastened as `tie` says, or to nothing. */
function retied(block: Block, tie: Tie | undefined): Block {
  const out = { ...block } as Block & { tie?: Tie }
  if (tie === undefined) delete out.tie
  else out.tie = tie
  return out
}

/**
 * A block at its new place, checked as a file holds it, as update checks a block: an area moved to no size would
 * otherwise go into the note, and the note could not be saved. Handwriting's strokes, which a move never changes, are
 * not checked again, so a move costs the same however much is written.
 */
function checkedPlace(block: Block): Block {
  checkBlock(block.type === 'ink' ? { ...block, strokes: [] } : block)
  return block
}

const PLACEMENT = new Set(['id', 'r', 'type', 'page', 'x', 'y', 'w', 'h', 'parent'])

/** The block at a new place, keeping its fields in the order id, r, type, placement, content. */
function placed(block: Block, place: { parent: Id } | { page: Id; x: number; y: number; w: number; h: number }): Block {
  const content: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(block)) if (!PLACEMENT.has(key)) content[key] = value
  return { id: block.id, r: block.r, type: block.type, ...place, ...content } as Block
}

/** Where a block is now, in the form `move` takes, so a move can be undone exactly. */
function placeOf(draft: Draft, block: Block): MoveTo {
  const at = indexIn(draft, block)
  if ('parent' in block) return { parent: block.parent, at }
  return { page: block.page, x: block.x, y: block.y, w: block.w, h: block.h, at }
}

/** A block's index in its frame's kids, or in its page's free list. */
function indexIn(draft: Draft, block: Block): number {
  if ('parent' in block) return find(needFrame(draft, block.parent).kids, block.id)
  return find((draft.page(block.page) ?? missing('page', block.page)).free, block.id)
}

/** Take a block out of its frame's kids or its page's free list, where it is at index `at`. */
function detach(draft: Draft, block: Block, at: number): void {
  draft.takeOut('parent' in block ? block.parent : block.page, at)
}

/**
 * Where `id` is in `list`, looked for from both ends at once: a change that takes many blocks away front to back, or
 * back to front as the redo of such a change does, finds each at once.
 */
function find(list: readonly Id[], id: Id): number {
  for (let low = 0, high = list.length - 1; low <= high; low++, high--) {
    if (list[low] === id) return low
    if (list[high] === id) return high
  }
  return -1
}

// ----- splice and stroke ----------------------------------------------------

/** The text fields a splice can edit, by block type. A caption may be missing: it reads as empty. */
const TEXT_FIELDS: Partial<Record<BlockType, readonly ContentField[]>> = { text: ['md'], math: ['tex'], diagram: ['src'], image: ['caption'], table: ['caption'], node: ['md'] }

function splice(draft: Draft, op: OpOf<'splice'>): Op[] {
  let current: string
  let block: Block | undefined
  if (op.field === 'title') {
    if (op.id !== draft.doc.id) fail('wrong_type', `Only the document has a title. Use the document id, ${draft.doc.id}.`)
    current = draft.doc.title
  } else {
    block = needBlock(draft, op.id)
    draft.checkFresh(block.id)
    const fields = TEXT_FIELDS[block.type] ?? []
    if (!fields.includes(op.field as ContentField)) {
      fail(
        'wrong_type',
        fields.length > 0
          ? `Block ${block.id} has type ${block.type}: splice its ${fields.join(' or ')}, not ${op.field}.`
          : `Block ${block.id} has type ${block.type}, which has no text to splice. Use update.`,
      )
    }
    current = ((block as Record<string, unknown>)[op.field] as string | undefined) ?? ''
  }

  const where = block ? `Block ${block.id}` : 'The title'
  // Positions count UTF-16 units, as JavaScript's strings do: which is how a range can cut an emoji in two (below).
  if (op.at + op.del > current.length) {
    fail('bad_range', `${where}: cannot replace ${op.del} characters at ${op.at}; the text is ${current.length} long.`)
  }
  if (splitsCharacter(current, op.at) || splitsCharacter(current, op.at + op.del)) {
    fail('bad_range', `${where}: the range cuts a character in two (such as an emoji). Move its ends by one.`)
  }
  if (!isWellFormed(op.ins)) fail('bad_shape', `${where}: the inserted text has half of an emoji on its own.`)

  const removedText = current.slice(op.at, op.at + op.del)
  const text = current.slice(0, op.at) + op.ins + current.slice(op.at + op.del)
  const inverse: Op[] = [{ op: 'splice', id: op.id, field: op.field, at: op.at, del: op.ins.length, ins: removedText }]
  if (!block) {
    draft.setDocFields({ title: text })
    return inverse
  }
  const next: Record<string, unknown> = { ...block, [op.field]: text }
  // An emptied caption goes, as if it had never been set.
  if (op.field === 'caption' && text === '') delete next.caption
  // `value` caches the result of `tex`, so changing tex clears it.
  if (block.type === 'math' && block.value !== undefined) {
    delete next.value
    inverse.push({ op: 'update', id: block.id, set: { value: block.value } })
  }
  draft.putBlock(next as Block)
  draft.markEdited(block.id, op.field as ContentField)
  return inverse
}

function stroke(draft: Draft, op: OpOf<'stroke'>): Op[] {
  const block = needBlock(draft, op.id)
  if (block.type !== 'ink') fail('wrong_type', `Block ${block.id} has type ${block.type}; only ink blocks have strokes.`)
  draft.checkFresh(block.id)
  if (op.add) {
    checkIndex(op.at, block.strokes.length, `Ink ${block.id}`)
    draft.putBlock({ ...block, strokes: inserted(block.strokes, op.at, op.add) })
    return [{ op: 'stroke', id: block.id, at: op.at, remove: true }]
  }
  const old = block.strokes[op.at] ?? fail('bad_range', `Ink ${block.id} has ${block.strokes.length} strokes; there is no stroke ${op.at}.`)
  draft.putBlock({ ...block, strokes: removed(block.strokes, op.at) })
  return [{ op: 'stroke', id: block.id, at: op.at, add: old }]
}

// ----- pages and assets -----------------------------------------------------

function page(draft: Draft, op: OpOf<'page'>): Op[] {
  const pages = draft.doc.pages
  if (op.add) {
    const added = op.add
    if (idTaken(draft.doc, added.id)) {
      fail('duplicate_id', `The id ${added.id} is already used in this document. Choose a new id.`, { got: added.id })
    }
    if (added.free.length > 0) fail('not_empty', `Page ${added.id}: add a page with an empty free list, then add its blocks.`)
    if (draft.doc.kind === 'board') fail('bad_doc', 'A board is one endless page: it takes no second page. There is room on it in every direction.')
    if (isEndless(added)) fail('bad_doc', 'Only a board has an endless page, and a board is made with it: add a page with a width and a height.')
    if (longPageOf(draft.doc)) fail('bad_doc', 'This note is one long page: it takes no second page. A page break (a block of type break, on the long page) starts a new page where it lies.')
    if (isLong(added)) fail('bad_doc', "A long page is a note's only page: a note's pages become one when they are joined, never by adding a page.")
    const at = op.at ?? pages.length
    checkIndex(at, pages.length, 'The page list')
    draft.putPage(added)
    draft.setPages(inserted(pages, at, added.id))
    return [{ op: 'page', remove: added.id }]
  }

  if (op.remove !== undefined) {
    const gone = draft.page(op.remove) ?? missing('page', op.remove)
    if (pages.length === 1) fail('last_page', 'A document keeps at least one page. Add another page before removing this one.')
    const at = pages.indexOf(gone.id)
    const readd: Op[][] = []
    const relink: Op[] = []
    // Remove from the end of the free list, so that re-adding in list order restores every index.
    for (const id of [...gone.free].reverse()) {
      const back = removeBlock(draft, id)
      readd.unshift(back.readd)
      relink.push(...back.relink)
    }
    // A video's marks placed on this page go with it: a mark on a page the note lacks would make the note unreadable.
    const clips = draft.doc.clips ?? []
    const kept = clips.filter((clip) => clip.page !== gone.id)
    const marks: Op[] = kept.length < clips.length ? [{ op: 'update', id: draft.doc.id, set: { clips } }] : []
    if (marks.length > 0) draft.setDocFields({ clips: kept })
    draft.dropPage(gone.id)
    draft.setPages(removed(pages, at))
    // The page first, as its blocks and marks need it; then its blocks, the links (they point at frames that must be
    // back by then), and the marks.
    return [{ op: 'page', add: { ...gone, free: [] }, at }, ...readd.flat(), ...relink, ...marks]
  }

  const id = op.move!
  const to = op.to!
  if (!draft.page(id)) missing('page', id)
  const from = pages.indexOf(id)
  checkIndex(to, pages.length - 1, 'The page list')
  draft.setPages(inserted(removed(pages, from), to, id))
  return [{ op: 'page', move: id, to: from }]
}

function asset(draft: Draft, op: OpOf<'asset'>): Op[] {
  const old = draft.asset(op.hash)
  if (op.meta === null) {
    if (!old) missing('asset', op.hash)
    const user = draft.doc.block.list().find((b) => assetOf(b) === op.hash)
    if (user) fail('in_use', `${user.type === 'image' ? 'Image' : 'Card'} ${user.id} still uses asset ${op.hash}. Remove it, or give it another asset, first.`)
    const video = draft.doc.media?.find((m) => m.kind === 'file' && m.asset === op.hash)
    if (video) fail('in_use', `Video ${video.id} still uses asset ${op.hash}. Remove that video from the note first.`)
    if (draft.doc.block.list().some((b) => b.type === 'ink' && b.strokes.some((stroke) => stroke.pm?.pic === op.hash))) fail('in_use', `A line written beside a program keeps asset ${op.hash} as its picture. Take the places off that line first.`)
    if (draft.doc.cover === op.hash) fail('in_use', `Asset ${op.hash} is the note's cover. Take the cover off first.`)
    draft.dropAsset(op.hash)
  } else {
    draft.putAsset(op.hash, op.meta)
  }
  return [{ op: 'asset', hash: op.hash, meta: old ?? null }]
}

// ----- shared checks --------------------------------------------------------

/**
 * The rules of a board and of a long page, on what a transaction changed, as it finally stands: a node and an area sit
 * on an endless page; a node on a flowchart, and a card of a canvas on a canvas; a link names a step, or on a canvas a
 * card or a group, of the same page; ink written on a step or a card names one of its page; a page break
 * sits on a long page, and room above a block is kept in a frame on one. (A block pointing to itself or to another twice
 * is refused by its shape.) A page made the note's long page is its only page, with no text on it running on into
 * another (`next`); a long page made a page again keeps no page break and no room above a block.
 */
function checkBoard(draft: Draft): void {
  const canvas = draft.doc.canvas === true
  for (const id of draft.changed) {
    const page = draft.page(id)
    if (page && !isEndless(page) && isLong(page) !== isLong(has(draft.base.page, id) ? draft.base.page[id] : undefined)) checkLong(draft, page)
    const block = draft.block(id)
    if (block?.type === 'area') {
      const page = draft.page(block.page)
      if (!page || !isEndless(page)) fail('wrong_type', `Area ${id}: an area sits on a board's endless page, and prints as one page; page ${block.page} is a page already.`)
    } else if (block?.type === 'node') {
      const page = draft.page(block.page)
      if (!page || !isEndless(page)) fail('wrong_type', `Node ${id}: a node sits on a board's endless page, and page ${block.page} has a size. In a note of pages, a flowchart is a diagram.`)
      if (canvas) fail('wrong_type', `Node ${id}: this board is a canvas, which holds cards, not steps: a text box (a frame) with its words in it is one.`)
    } else if (block?.type === 'ink' && block.on !== undefined) {
      const target = needOn(draft, block.on, block.page, `Ink ${id} is on ${block.on}`, canvas ? "Ink belongs to a card of its own page, or to nothing: set on to a card's id, or to null." : INK_ON)
      if (!holdsInk(target, canvas)) fail('bad_ref', `Ink ${id} is on ${block.on}, which has type ${target.type}${canvas ? ": ink belongs to a card, never to a group. Set on to a card's id, or to null." : `, not node. ${INK_ON}`}`, { got: block.on })
    } else if (block?.type === 'embed' && !canvas) {
      fail('wrong_type', `Card ${id}: a card that shows a note or a file sits on a canvas. In another note, a picture is an image, and a note is named by its title.`)
    } else if (block?.type === 'break') {
      if (!isLong(draft.page(block.page))) fail('wrong_type', `Break ${id}: a page break sits on a note's long page, where it starts a new page; page ${block.page} is a page already. Add a page instead.`)
    } else if (block && 'parent' in block && block.above !== undefined) {
      const frame = draft.block(block.parent)
      if (frame?.type !== 'frame' || !isLong(draft.page(frame.page))) fail('wrong_type', `Block ${id}: room above a block (above) is kept in a frame on a note's long page, where its pages are worked out. Take it off, or leave a blank line.`)
    }
    if (block && 'page' in block) checkLinks(draft, block, canvas)
  }
}

/**
 * What the change did to the things fastened to words (version 9), once it stands: each follows its word, to another
 * paragraph too when one was split or joined; one whose paragraph is gone, its words with it, is fastened to the nearest
 * words left (tie/carry.ts), and one with none left lies where it lay, fastened to nothing. What the change itself
 * says a thing is fastened to stands, or is refused when it cannot. Returns the operations that undo it.
 */
function carryFastened(draft: Draft): Op[] {
  const undo: Op[] = []
  const long = longPageOf(draft.base)
  const any = holdsTies(draft.base.block)
  const seen = new Set<Id>()
  const look = (id: Id): void => {
    if (seen.has(id)) return
    seen.add(id)
    const thing = draft.block(id)
    const tie = tieOf(thing)
    if (!tie || !thing || !('page' in thing)) return
    const said = draft.fastened.has(id)
    let next = said ? tie : carried(tie, draft.base, { get: (block) => draft.block(block) })
    const wrong = next && tieProblem(thing, next, { get: (block) => draft.block(block) }, tiesOn(draft.page(thing.page)))
    if (wrong && said) fail(wrong.code, `Block ${id} is fastened to ${tie.text}, ${wrong.what}. ${wrong.fix}`, { got: tie.text })
    if (wrong) next = undefined
    if (next !== tie) draft.putBlock(retied(thing, next))
    // Undone, the words change back and it follows them back; where that would not come to the same letter, it is said.
    else if (said || sameTie(carried(tie, draft.doc, draft.base.block), tie)) return
    undo.push({ op: 'update', id, set: { tie } })
  }
  for (const id of [...draft.changed]) {
    if (tieOf(draft.block(id))) look(id)
    // With nothing fastened before, only what the change itself fastens is to be looked at.
    if (!any) continue
    const page = draft.page(id)
    // Pages again: only what lies over words is fastened on them.
    if (page && long?.id === id && !isLong(page)) for (const lying of page.free) look(lying)
    else if (!page) for (const thing of draft.fastenedTo(id)) look(thing)
  }
  return undo
}

/** A page that became the note's long page, or stopped being it, in this transaction: all it holds, as it stands. */
function checkLong(draft: Draft, page: SizedPage): void {
  if (isLong(page) && draft.doc.pages.length > 1) {
    fail('bad_doc', `Page ${page.id}: a long page is a note's only page. Move what lies on the others onto it and take them out, in the same change.`)
  }
  for (const id of page.free) {
    const block = draft.block(id)
    if (isLong(page)) {
      if (block?.type === 'frame' && block.next !== undefined) fail('bad_field', `Frame ${id}: on a note's long page a text grows down as it fills; it never continues in another frame (next). Move its parts' blocks into it, or set next to null.`)
    } else if (block?.type === 'break') {
      fail('wrong_type', `Break ${id}: a page break sits on a note's long page, and page ${page.id} is a page now. Take the break out, or add a page where it was.`)
    } else if (block?.type === 'frame') {
      for (const kid of block.kids) {
        const child = draft.block(kid)
        if (child && 'parent' in child && child.above !== undefined) fail('wrong_type', `Block ${kid}: room above a block (above) is kept in a frame on a note's long page, and page ${page.id} is a page now. Take it off.`)
      }
    }
  }
}

const INK_ON = 'Ink belongs to a node of its own page, or to none: set on to a node id, or to null.'

/** What a block has only on a canvas, and the links that leave it. */
function checkLinks(draft: Draft, block: FreeBlock, canvas: boolean): void {
  if (!canvas && isLinked(block, true)) {
    const field = ['color', 'to', 'least'].find((name) => has(block, name))
    if (field !== undefined) fail('bad_field', `Block ${block.id} (${block.type}): ${field} is for the cards and groups of a canvas. On a flowchart, links join steps (nodes); on a page, a text's colour is in its style.`, { got: field })
  }
  for (const link of linksOf(block)) {
    const what = `${canvas ? 'Block' : 'Node'} ${block.id} points to ${link.node}`
    const fix = canvas ? 'An arrow joins two cards or groups of the canvas: use the id of one.' : 'A link joins two nodes of the board: use a node id.'
    const target = needOn(draft, link.node, block.page, what, fix)
    if (!isLinked(target, canvas)) fail('bad_ref', `${what}, which has type ${target.type}${canvas ? '' : ', not node'}. ${fix}`, { got: link.node })
    if (!canvas && (link.from ?? link.at ?? link.both ?? link.color) !== undefined) fail('bad_field', `Node ${block.id}: the sides a link joins (from, at), an arrow at both its ends (both) and its colour (color) are for a canvas. On a flowchart a link finds its own way.`)
  }
}

/** A picture's or a card's kept file, which the note must have. */
function checkAssetThere(draft: Draft, block: Block): void {
  const hash = assetOf(block)
  if (hash !== undefined && !draft.asset(hash)) fail('bad_ref', `${block.type === 'image' ? 'Image' : 'Card'} ${block.id}: asset ${hash} does not exist. Add it with an asset operation first.`)
}

/** The block `id` on `page`, or a refusal that starts with what named it. */
function needOn(draft: Draft, id: Id, page: Id, what: string, fix: string): FreeBlock {
  const target = draft.block(id)
  if (!target) fail('unknown_id', `${what}, which does not exist. ${fix}`, { got: id })
  if (!('page' in target)) fail('bad_ref', `${what}, which has type ${target.type}${draft.doc.canvas ? '' : ', not node'}, and sits in a frame. ${fix}`, { got: id })
  if (target.page !== page) fail('bad_ref', `${what}, which is on another page. ${fix}`, { got: id })
  return target
}

/** The note's videos and their marks: ids unique and new to the document, a file's asset there, a mark on a video and a page that exist. */
function checkMedia(draft: Draft, media: readonly { id: Id; kind: string; asset?: string }[], clips: readonly { id: Id; media: Id; page: Id }[]): void {
  const seen = new Set<Id>()
  for (const item of [...media, ...clips]) {
    if (seen.has(item.id) || item.id === draft.doc.id || draft.page(item.id) || draft.block(item.id)) fail('duplicate_id', `The id ${item.id} is used twice.`)
    seen.add(item.id)
  }
  for (const item of media) {
    if (item.kind === 'file' && item.asset !== undefined && !draft.asset(item.asset)) missing('asset', item.asset)
  }
  for (const clip of clips) {
    if (!media.some((m) => m.id === clip.media)) fail('unknown_id', `Clip ${clip.id} is of video ${clip.media}, which the note does not have.`)
    if (!draft.page(clip.page)) missing('page', clip.page)
  }
}

/**
 * A frame may continue in another frame (`next`): never itself, never two into one, never in a loop; and never on a
 * long page, which has no page's foot for a text to run over: a text there grows as it fills.
 */
function checkContinuation(draft: Draft, frameId: Id, nextId: Id): void {
  if (longPageOf(draft.doc)) fail('bad_field', `Frame ${frameId}: this note is one long page, where a text grows down as it fills; it never continues in another frame (next).`)
  if (nextId === frameId) fail('bad_ref', `Frame ${frameId} cannot continue in itself.`)
  needFrame(draft, nextId)
  const other = draft.continuing(nextId).find((id) => id !== frameId)
  if (other !== undefined) fail('bad_ref', `Frame ${other} already continues in ${nextId}; a frame has one continuation at most.`)
  const seen = new Set<Id>()
  // Along the chain from the new target: reaching this frame would close a loop. `seen` stops a chain looping already.
  for (let at = draft.block(nextId); at?.type === 'frame' && at.next !== undefined; at = draft.block(at.next)) {
    if (at.next === frameId || seen.has(at.id)) {
      fail('bad_ref', `Frame ${frameId} cannot continue in ${nextId}: the frames would form a loop.`)
    }
    seen.add(at.id)
  }
}

function needBlock(draft: Draft, id: Id): Block {
  return draft.block(id) ?? missing('block', id)
}

function needFrame(draft: Draft, id: Id): Frame {
  const block = needBlock(draft, id)
  if (block.type !== 'frame') fail('bad_ref', `Block ${id} has type ${block.type}, not frame. Only frames hold other blocks.`)
  return block
}

function checkIndex(at: number, max: number, where: string): void {
  if (at > max) fail('bad_range', `${where}: index ${at} is past the end; the largest allowed is ${max}.`)
}

function inserted<T>(list: readonly T[], at: number, item: T): T[] {
  return [...list.slice(0, at), item, ...list.slice(at)]
}

function removed<T>(list: readonly T[], at: number): T[] {
  return [...list.slice(0, at), ...list.slice(at + 1)]
}

function missing(what: string, id: string): never {
  return fail('unknown_id', `There is no ${what} ${id}.`, { got: id })
}

function fail(code: ErrorCode, hint: string, details?: Record<string, unknown>): never {
  throw new ValidationError(code, hint, details)
}
