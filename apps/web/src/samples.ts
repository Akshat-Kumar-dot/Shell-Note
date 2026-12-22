// Sample notes, for development and the end-to-end tests: ?sample=… in the
// address opens one of core's sample notes. A sample is not kept in the
// browser, so it never takes the place of the note being worked on.
import { apply, createDoc, estimatedLines, joinPages, MARGIN, parseDoc, sized, type Block, type Doc, type Frame, type Id, type Op } from '@shellnote/core'
import mixed from '../../../packages/core/test/fixtures/mixed.json' with { type: 'json' }
import physics from '../../../packages/core/test/fixtures/physics.json' with { type: 'json' }

/** The sample the address asks for, or undefined. */
export function sampleDoc(search: string): Doc | undefined {
  switch (new URLSearchParams(search).get('sample')) {
    case 'mixed':
      return parseDoc(mixed)
    case 'physics':
      return parseDoc(physics)
    case 'long':
      return manyPages(30)
    case 'parts':
      return twoPages()
    case 'endless':
      return joinPages(twoPages())
    default:
      return undefined
  }
}

/** A note of many pages, each with a heading, built through core's operations. */
function manyPages(count: number): Doc {
  let doc = createDoc({ title: `${count} pages` })
  const first = doc.pages[0]!
  const { w, h } = sized(doc.page[first]!)
  const heading = (id: string, parent: string, n: number): Op => ({
    op: 'add',
    block: { id, r: 0, type: 'text', parent, role: 'h1', indent: 0, md: `Page ${n}` } as Block,
    at: 0,
  })
  const ops: Op[] = [heading('t1', doc.page[first]!.free[0]!, 1)]
  for (let n = 2; n <= count; n++) {
    ops.push(
      { op: 'page', add: { id: `p${n}`, w, h, bg: 'blank', free: [] } },
      { op: 'add', block: { id: `f${n}`, r: 0, type: 'frame', page: `p${n}`, x: MARGIN, y: MARGIN, w: w - 2 * MARGIN, h: 0, kids: [] } as Block },
      heading(`t${n}`, `f${n}`, n),
    )
  }
  doc = apply(doc, ops).doc
  return doc
}

/**
 * A note that ran over two pages as older versions wrote it: its text in two boxes, the one on page 1 continued by the
 * one on page 2, where a long paragraph that did not fit the room left at the foot of page 1 was moved whole. Each
 * text box's height is the one the editor's sizes give (core's estimate), as the editor writes it. Joined into one
 * long sheet it is the Endless sample.
 */
function twoPages(): Doc {
  let doc = createDoc({ title: 'Two pages' })
  const first = doc.pages[0]!
  const frame = doc.page[first]!.free[0]!
  const { w, h } = sized(doc.page[first]!)
  const line = (n: number, parent: Id, at: number, md = `Line ${n}: the words of a note that ran over two pages.`): Op => ({
    op: 'add',
    block: { id: `t${n}`, r: 0, type: 'text', parent, role: 'p', indent: 0, md } as Block,
    at,
  })
  const height = (note: Doc, id: Id): number => estimatedLines(note)(note.block.get(id) as Frame).at(-1)?.bottom ?? 0
  // Page 1: lines while they fit its writing area with 15 mm to spare.
  let lines = 0
  for (;;) {
    const more = apply(doc, [line(lines + 1, frame, lines)]).doc
    if (height(more, frame) > h - 2 * MARGIN - 1500) break
    doc = more
    lines++
  }
  const moved = 'A paragraph too long for the room left at the foot of page 1, so it went whole onto page 2, as a paragraph that does not fit is moved. Its words run on over three lines or so, to show where page 1 ended.'
  doc = apply(doc, [
    { op: 'update', id: frame, set: { h: height(doc, frame) } },
    { op: 'page', add: { id: 'p2', w, h, bg: 'blank', free: [] } },
    { op: 'add', block: { id: 'f2', r: 0, type: 'frame', page: 'p2', x: MARGIN, y: MARGIN, w: w - 2 * MARGIN, h: 0, kids: [] } as Block },
    { op: 'update', id: frame, set: { next: 'f2' } },
    line(lines + 1, 'f2', 0, moved),
    ...Array.from({ length: 20 }, (_, i) => line(lines + 2 + i, 'f2', i + 1)),
  ]).doc
  return apply(doc, [{ op: 'update', id: 'f2', set: { h: height(doc, 'f2') } }]).doc
}
