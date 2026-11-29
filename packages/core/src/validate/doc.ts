import { Blocks } from '../blocks.js'
import { docOf, type Doc } from '../schema/doc.js'
import { migrate } from '../schema/migrate.js'
import { isRecord } from '../util.js'
import { ValidationError } from './errors.js'
import { structureProblems } from './refs.js'
import { checkDocShape } from './shape.js'

/**
 * Check a whole document: its shape (layer 1), then its structure (layer 2). It comes as data (its blocks one plain
 * object), and goes back as a note in the app; or it is a note in the app already (its blocks in parts), given back
 * as it is.
 */
export function validateDoc(value: unknown): Doc {
  const inApp = isRecord(value) && value.block instanceof Blocks
  const doc = checkDocShape(inApp ? { ...value, block: (value.block as Blocks).toJSON() } : value)
  const problems = structureProblems(doc)
  if (problems.length > 0) {
    const more = problems.length > 1 ? `, and ${problems.length - 1} more` : ''
    throw new ValidationError('bad_doc', `The document is inconsistent: ${problems[0]}${more}.`, { problems })
  }
  return inApp ? (value as Doc) : docOf(doc)
}

/** Read a document from parsed JSON: migrate it to the current version, then check it. */
export function parseDoc(value: unknown): Doc {
  return validateDoc(migrate(value))
}
