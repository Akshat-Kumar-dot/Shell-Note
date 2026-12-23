// A step's ways out, or a card's, as the words every reader of a board is given: the outline, a block read in full, the
// lines a model sees. Its line holds where it points, so a reader never has to look the links up in another list.
import { linksOf, type Block, type Link } from '../schema/doc.js'

/**
 * Where a block points, after its own words: " → n3 yes, n1 no". Empty for one that points nowhere. A link's words
 * are the note's: one line, cut short, and never able to pose as another link (no comma, no arrow).
 */
export function waysOut(block: Block | { to?: Link[] | undefined }): string {
  const links = 'type' in block ? linksOf(block) : (block.to ?? [])
  if (links.length === 0) return ''
  const one = (label: string): string => {
    const plain = label.replace(/[,→\s]+/gu, ' ').trim()
    return plain.length > 40 ? `${plain.slice(0, 39)}…` : plain
  }
  return ` → ${links.map((link) => (link.label === undefined ? link.node : `${link.node} ${one(link.label)}`)).join(', ')}`
}
