import { parseInline, serializeInline } from '../markdown/inline.js'
import { isRecord } from '../util.js'
import { ValidationError } from '../validate/errors.js'
import { SCHEMA_VERSION } from './doc.js'

type RawDoc = Record<string, unknown>

/**
 * MIGRATIONS[n] turns a version-n document into version n + 1. Every schema
 * change adds one entry and raises SCHEMA_VERSION.
 */
const MIGRATIONS: Partial<Record<number, (doc: RawDoc) => RawDoc>> = {
  // eslint-disable-next-line no-restricted-syntax -- a note of version 1 as data: its blocks one plain object
  1: (doc) => (isRecord(doc.block) ? { ...doc, block: Object.fromEntries(Object.entries(doc.block).map(([id, block]) => [id, upgradeBlock(block)])) } : doc),
  // Version 2 to 3 (the pen): everything version 2 holds means the same in version 3.
  2: (doc) => doc,
  // Version 3 to 4 (other programs' places, stage 4): only new, optional fields; version 3 means the same.
  3: (doc) => doc,
  // Version 4 to 5 (a note's kind, view and cover): only new, optional fields. A note without them is a mixed note
  // shown as pages with no cover, which is what every version 4 note is.
  4: (doc) => doc,
  // Version 5 to 6 (the board): a new kind of note, of block and of page, and optional fields. No version 5 note is
  // a board or holds a node, so each means in version 6 what it meant.
  5: (doc) => doc,
  // Version 6 to 7 (a board's areas): a new kind of block. No version 6 note holds an area, so each means in version 7
  // what it meant; and a note with no area is written as version 6 still (writtenVersion).
  6: (doc) => doc,
  // Version 7 to 8 (a note's long page, page breaks, room above a block): a new kind of block and optional fields. No
  // version 7 note holds them, so each means in version 8 what it meant; its pages are joined into a long page only
  // when the app is asked to (pages/join.ts), and a note without these is written as version 6 or 7 still.
  7: (doc) => doc,
  // Version 8 to 9 (a thing fastened to words): only a new, optional field. Nothing in a version 8 note is fastened,
  // so each lies where it lay; and a note with nothing fastened is written as version 8 or lower still.
  8: (doc) => doc,
  // Version 9 to 10 (row heights; pictures beside, under and fixed): only new, optional fields. No version 9 note holds
  // them, so its tables and pictures are drawn as they were; and a note without them is written as version 9 or lower still.
  9: (doc) => doc,
  // Version 10 to 11 (a step's name in the code): only a new, optional field. No version 10 note holds one, and a note
  // without one is written as version 10 or lower still.
  10: (doc) => doc,
  // Version 11 to 12 (what lies over words on pages goes with them): a field that was there already may now be held by a
  // thing on a page of paper. Nothing on the pages of a version 11 note is fastened, so each thing lies where it lay; and
  // a note whose pages hold none is written as version 11 or lower still.
  11: (doc) => doc,
}

/**
 * Version 1 to 2: words may now be underlined, written small below or above
 * the line, or given their own size or font, in spans such as
 * [words]{.underline} that version 1 read as plain text. Text that only looks
 * like such a span keeps reading as text: it is written again, which escapes
 * its brackets. Every other piece of text keeps its own form.
 */
function upgradeBlock(block: unknown): unknown {
  if (!isRecord(block)) return block
  const out: Record<string, unknown> = { ...block }
  if (block.type === 'text') out.md = upgradeMd(block.md)
  if ((block.type === 'image' || block.type === 'table') && block.caption !== undefined) out.caption = upgradeMd(block.caption)
  if (block.type === 'table' && Array.isArray(block.rows)) out.rows = block.rows.map((row: unknown) => (Array.isArray(row) ? row.map(upgradeMd) : row))
  return out
}

/** Version 1's words, unchanged in meaning under version 2's grammar. */
export function upgradeMd(md: unknown): unknown {
  if (typeof md !== 'string' || !md.includes(']{')) return md
  const old = parseInline(md, { version: 1 })
  return JSON.stringify(old) === JSON.stringify(parseInline(md)) ? md : serializeInline(old)
}

/** Bring a parsed document file up to the current schema version. */
export function migrate(raw: unknown): unknown {
  if (!isRecord(raw) || typeof raw.v !== 'number' || !Number.isInteger(raw.v) || raw.v < 1) {
    throw new ValidationError('bad_doc', 'This is not a notes document: it has no schema version "v".')
  }
  if (raw.v > SCHEMA_VERSION) {
    throw new ValidationError(
      'too_new',
      `This document uses schema version ${raw.v}, and this app reads up to version ${SCHEMA_VERSION}. Update the app to open it.`,
    )
  }
  let doc: RawDoc = raw
  for (let v = raw.v; v < SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v]
    if (!step) throw new ValidationError('bad_doc', `There is no migration from schema version ${v}.`)
    doc = { ...step(doc), v: v + 1 }
  }
  return doc
}
