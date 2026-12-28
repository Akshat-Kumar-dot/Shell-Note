// Validation layer 2 for a whole document: every reference points at the right
// thing, and every block sits in exactly one place. apply() keeps these rules
// one operation at a time; this checks a document read from outside (a file,
// another program) and backs the property tests.
import { Blocks } from '../blocks.js'
import { assetOf, holdsInk, isEndless, isLinked, isLong, linksOf, tieOf, type Block, type Doc, type PlainDoc } from '../schema/doc.js'
import { tieProblem, tiesOn } from '../tie/check.js'
import { has } from '../util.js'

const MAX_PROBLEMS = 50

/**
 * Every structural problem in `note`, as short sentences. Empty means consistent. A note read from outside has its
 * blocks as one plain object, read by their keys, each checked against its id; one in the app has them in parts.
 */
export function structureProblems(note: Doc | PlainDoc): string[] {
  // eslint-disable-next-line no-restricted-syntax -- a note as data: its blocks one plain object, read by key
  const keyed: [string, Block][] = note.block instanceof Blocks ? note.block.pairs() : Object.entries(note.block)
  const doc = { ...note, block: note.block instanceof Blocks ? note.block : byKey(note.block) }
  const problems: string[] = []
  const problem = (text: string): void => {
    if (problems.length < MAX_PROBLEMS) problems.push(text)
  }

  // Keys match ids, and ids are unique across the document, its pages and blocks.
  if (has(doc.page, doc.id) || doc.block.has(doc.id)) problem(`the document id ${doc.id} is also used inside it`)
  for (const [key, page] of Object.entries(doc.page)) {
    if (page.id !== key) problem(`page key ${key} holds page ${page.id}`)
  }
  for (const [key, block] of keyed) {
    if (block.id !== key) problem(`block key ${key} holds block ${block.id}`)
    if (has(doc.page, key)) problem(`id ${key} is used by a page and a block`)
    if (block.r > doc.rev) problem(`block ${key} has r ${block.r}, later than the document rev ${doc.rev}`)
  }

  // The page order lists every page exactly once.
  if (doc.pages.length === 0) problem('a document has at least one page')
  const listed = new Set<string>()
  for (const id of doc.pages) {
    if (!has(doc.page, id)) problem(`pages lists ${id}, which does not exist`)
    if (listed.has(id)) problem(`pages lists ${id} twice`)
    listed.add(id)
  }
  for (const id of Object.keys(doc.page)) {
    if (!listed.has(id)) problem(`page ${id} is missing from pages`)
  }

  // Count where each block is listed: free blocks in page.free, children in frame.kids.
  const listedFree = new Map<string, number>()
  for (const page of Object.values(doc.page)) {
    for (const id of page.free) {
      const block = doc.block.get(id)
      if (!block) problem(`page ${page.id} lists ${id}, which does not exist`)
      else if (!('page' in block)) problem(`page ${page.id} lists ${id}, which sits in a frame`)
      else if (block.page !== page.id) problem(`page ${page.id} lists ${id}, which is on page ${block.page}`)
      listedFree.set(id, (listedFree.get(id) ?? 0) + 1)
    }
  }
  const listedKid = new Map<string, number>()
  for (const frame of doc.block.list()) {
    if (frame.type !== 'frame') continue
    for (const id of frame.kids) {
      const kid = doc.block.get(id)
      if (!kid) problem(`frame ${frame.id} lists ${id}, which does not exist`)
      else if (!('parent' in kid)) problem(`frame ${frame.id} lists ${id}, which is placed on a page`)
      else if (kid.parent !== frame.id) problem(`frame ${frame.id} lists ${id}, whose frame is ${kid.parent}`)
      listedKid.set(id, (listedKid.get(id) ?? 0) + 1)
    }
  }

  for (const block of doc.block.list()) {
    if ('page' in block) {
      if (!has(doc.page, block.page)) problem(`block ${block.id} is on page ${block.page}, which does not exist`)
      const n = listedFree.get(block.id) ?? 0
      if (n !== 1) problem(`block ${block.id} is listed ${n} times in its page's free list`)
    } else {
      const parent = doc.block.get(block.parent)
      if (parent?.type !== 'frame') problem(`block ${block.id} names ${block.parent} as its frame, which is not a frame`)
      const n = listedKid.get(block.id) ?? 0
      if (n !== 1) problem(`block ${block.id} is listed ${n} times in its frame's kids`)
    }
    const asset = assetOf(block)
    if (asset !== undefined && !has(doc.asset, asset)) problem(`${block.type} ${block.id} uses asset ${asset}, which does not exist`)
  }

  // A board (version 6) is one endless page, and only a board has one. A flowchart's nodes sit on it; a link joins two
  // nodes of the page; ink written on a node names one of its page. A canvas (version 11) is a board of cards and
  // groups, with no nodes: they are what its links join, and a card is what ink is written on.
  const endless = doc.pages.filter((id) => has(doc.page, id) && isEndless(doc.page[id]!))
  if (doc.kind === 'board' && (doc.pages.length !== 1 || endless.length !== 1)) problem('a board has one page, and it is endless')
  if (doc.kind !== 'board' && endless.length > 0) problem(`page ${endless[0]} is endless, and the note is not a board`)
  const canvas = doc.canvas === true
  if (canvas && doc.kind !== 'board') problem('the note says it is a canvas, and it is not a board')
  const on = (id: string, page: string): Block | undefined => {
    const target = doc.block.has(id) ? doc.block.get(id) : undefined
    return target && 'page' in target && target.page === page ? target : undefined
  }
  const [step, card] = canvas ? ['a card or a group', 'a card'] : ['a node', 'a node']
  for (const block of doc.block.list()) {
    if (!('page' in block)) continue
    if (block.type === 'node') {
      const page = has(doc.page, block.page) ? doc.page[block.page] : undefined
      if (page && !isEndless(page)) problem(`node ${block.id} is on page ${block.page}, which is not a board's endless page`)
      if (canvas) problem(`node ${block.id} is on a canvas, which holds cards`)
    } else if (!canvas && (block.type === 'embed' || (isLinked(block, true) && ['color', 'to', 'least'].some((field) => has(block, field))))) {
      problem(`${block.type} ${block.id} is a canvas's card, and the note is not a canvas`)
    } else if (block.type === 'ink' && block.on !== undefined && !holdsInk(on(block.on, block.page), canvas)) {
      problem(`ink ${block.id} is on ${block.on}, which is not ${card} of its page`)
    }
    for (const link of linksOf(block)) {
      if (!isLinked(on(link.node, block.page), canvas)) problem(`${block.type} ${block.id} points to ${link.node}, which is not ${step} of its page`)
      if (!canvas && (link.from ?? link.at ?? link.both ?? link.color) !== undefined) problem(`${block.type} ${block.id} has a link drawn as a canvas's, and the note is not a canvas`)
    }
  }

  // A note's long page (version 8) is its only page (a board's is endless, so never long). A text on it grows rather
  // than continuing in another frame; a page break sits on it; room above a block is kept in a frame on it.
  const long = doc.pages.find((id) => has(doc.page, id) && isLong(doc.page[id]))
  if (long !== undefined && doc.pages.length !== 1) problem(`page ${long} is a long page, and the note has other pages`)
  const onLong = (page: string): boolean => has(doc.page, page) && isLong(doc.page[page])
  for (const block of doc.block.list()) {
    if (block.type === 'break' && !onLong(block.page)) problem(`break ${block.id} is on page ${block.page}, which is not a long page`)
    else if (block.type === 'frame' && block.next !== undefined && long !== undefined) problem(`frame ${block.id} continues in ${block.next}, and the note is one long page`)
    else if ('parent' in block && block.above !== undefined) {
      const frame = doc.block.get(block.parent)
      if (frame?.type === 'frame' && !onLong(frame.page)) problem(`block ${block.id} keeps room above it, and its frame is not on a long page`)
    }
  }

  // A thing fastened to words (version 9) lies on the long page with the text it names, or on pages over its words (version 12), and never goes round.
  for (const block of doc.block.list()) {
    const wrong = tieOf(block) && 'page' in block ? tieProblem(block, tieOf(block)!, doc.block, tiesOn(has(doc.page, block.page) ? doc.page[block.page] : undefined)) : undefined
    if (wrong) problem(`block ${block.id} is fastened to ${tieOf(block)!.text}, ${wrong.what}`)
  }

  // The cover (version 5) is one of the note's own pictures.
  if (doc.cover !== undefined && !has(doc.asset, doc.cover)) problem(`the cover is asset ${doc.cover}, which does not exist`)

  // The note's videos and their marks, and the programs written beside (version 4): ids new to the document, a file's
  // asset there, a mark on a video and a page.
  const mediaIds = new Set<string>()
  for (const item of [...(doc.media ?? []), ...(doc.clips ?? []), ...(doc.programs ?? [])]) {
    if (mediaIds.has(item.id) || item.id === doc.id || has(doc.page, item.id) || doc.block.has(item.id)) problem(`the id ${item.id} of a video, a mark or a program is used twice`)
    mediaIds.add(item.id)
  }
  for (const item of doc.media ?? []) {
    if (item.kind === 'file' && !has(doc.asset, item.asset)) problem(`video ${item.id} uses asset ${item.asset}, which does not exist`)
  }
  for (const clip of doc.clips ?? []) {
    if (!(doc.media ?? []).some((m) => m.id === clip.media)) problem(`mark ${clip.id} is of video ${clip.media}, which the note does not have`)
    if (!has(doc.page, clip.page)) problem(`mark ${clip.id} is on page ${clip.page}, which does not exist`)
  }

  // A line written beside a program: its program there, and its picture.
  for (const block of doc.block.list()) {
    if (block.type !== 'ink') continue
    for (const stroke of block.strokes) {
      if (!stroke.pm) continue
      if (!(doc.programs ?? []).some((source) => source.id === stroke.pm!.m)) problem(`a stroke of block ${block.id} was written beside program ${stroke.pm.m}, which the note does not have`)
      if (stroke.pm.pic !== undefined && !has(doc.asset, stroke.pm.pic)) problem(`a stroke of block ${block.id} keeps asset ${stroke.pm.pic} as its picture, which does not exist`)
    }
  }

  // Continuation frames (`next`) form simple chains: no branches, no loops.
  const continuedFrom = new Set<string>()
  for (const frame of doc.block.list()) {
    if (frame.type !== 'frame' || frame.next === undefined) continue
    const target = doc.block.get(frame.next)
    if (frame.next === frame.id) problem(`frame ${frame.id} continues in itself`)
    else if (target?.type !== 'frame') problem(`frame ${frame.id} continues in ${frame.next}, which is not a frame`)
    if (continuedFrom.has(frame.next)) problem(`two frames continue in ${frame.next}`)
    continuedFrom.add(frame.next)
  }
  const looped = new Set<string>()
  for (const start of doc.block.list()) {
    if (start.type !== 'frame' || looped.has(start.id)) continue
    const seen = new Set<string>()
    let at: Block | undefined = start
    while (at?.type === 'frame' && at.next !== undefined) {
      if (seen.has(at.id)) {
        problem(`frames continue in a loop through ${at.id}`)
        for (const id of seen) looped.add(id)
        break
      }
      seen.add(at.id)
      at = doc.block.get(at.next)
    }
  }

  return problems
}

/** A note’s blocks as a plain object, read as the note reads them in parts: by key, and in order. */
function byKey(plain: Readonly<Record<string, Block>>): Pick<Blocks, 'get' | 'has' | 'list'> {
  return {
    get: (id) => (has(plain, id) ? plain[id] : undefined),
    has: (id) => has(plain, id),
    list: () => Object.values(plain),
  }
}
