// A frame through the editor and back: opening a frame and reading it again
// must change nothing, so typing in one block never touches the others.
import { Blocks, apply, frameOps, type ChildBlock, type ChildDraft, type Doc, type TextBlock } from '@shellnote/core'
import { getSchema } from '@tiptap/core'
import { EditorState, TextSelection, type Command } from '@tiptap/pm/state'
import { addColumnAfter, deleteColumn } from '@tiptap/pm/tables'
import { describe, expect, it } from 'vitest'
import { FIXTURES, MIXED, PHYSICS } from '../../core/test/fixtures/index.js'
import { blockJSON, draftsOf, frameJSON, keepForms } from '../src/frame/convert.js'
import { frameExtensions } from '../src/frame/schema.js'
import { rowAbove, rowBelow } from '../src/frame/tableRows.js'

const schema = getSchema(frameExtensions({ takenElsewhere: () => false, newId: () => 'unused', assetUrl: () => undefined, asset: () => undefined }))

describe('a frame in the editor', () => {
  for (const [name, doc] of Object.entries(FIXTURES)) {
    it(`reads back as exactly what core holds: ${name}`, () => {
      for (const block of doc.block.list()) {
        if (block.type !== 'frame') continue
        const editor = schema.nodeFromJSON(frameJSON(doc, block.id))
        expect(frameOps(doc, block.id, keepForms(draftsOf(editor), doc)), block.id).toEqual([])
      }
    })
  }

  it('draws a link a note may not hold as plain words, and keeps its address in the note as written', () => {
    const md = '[run](javascript:alert(1)) and [read](https://example.com/page)'
    const doc: Doc = { ...PHYSICS, block: Blocks.of({ ...PHYSICS.block.toJSON(), t1: { ...(PHYSICS.block.get('t1') as ChildBlock), md } as ChildBlock }) }
    const editor = schema.nodeFromJSON(frameJSON(doc, 'f1'))
    expect(draftsOf(editor)[0]).toMatchObject({ md })
    const drawn = (href: string) => schema.marks.link!.spec.toDOM!(schema.marks.link!.create({ href }), true)
    expect(drawn('javascript:alert(1)')).toEqual(['span', 0])
    expect(drawn('data:text/html,<b>x</b>')).toEqual(['span', 0])
    expect(drawn('https://example.com/page')).toEqual(['a', { href: 'https://example.com/page', target: '_blank', rel: 'noopener noreferrer' }, 0])
  })

  it('reads the marks of file format version 2 back exactly: underline, subscript, superscript, ink, size and font', () => {
    const md = 'H[2]{.sub}O, x[2]{.sup}, [under]{.underline}, [big]{size=l} [serif]{font=serif} [lora]{font=lora} [ink]{color=ink} [**all**]{size=xl}'
    const doc: Doc = { ...PHYSICS, block: Blocks.of({ ...PHYSICS.block.toJSON(), t1: { ...(PHYSICS.block.get('t1') as ChildBlock), md } as ChildBlock }) }
    const editor = schema.nodeFromJSON(frameJSON(doc, 'f1'))
    expect(draftsOf(editor)[0]).toMatchObject({ md })
    expect(frameOps(doc, 'f1', keepForms(draftsOf(editor), doc))).toEqual([])
  })

  it('makes a draft once for each block shown, and again only for a block a change touched', () => {
    const shown = schema.nodeFromJSON(frameJSON(PHYSICS, 'f1'))
    const first = draftsOf(shown)
    draftsOf(shown).forEach((draft, i) => expect(draft).toBe(first[i]))
    // Typing at the start of the first block: a new node for it, every other node the very node it was.
    const state = EditorState.create({ schema, doc: shown })
    const typed = draftsOf(state.apply(state.tr.insertText('Newly ', 1)).doc)
    expect(typed[0]).toEqual({ ...first[0], md: `Newly ${(PHYSICS.block.get('t1') as TextBlock).md}` })
    typed.slice(1).forEach((draft, i) => expect(draft).toBe(first[i + 1]))
  })

  it('gives the same kept form for the same draft and block, and looks again once the block changes', () => {
    const doc: Doc = { ...PHYSICS, block: Blocks.of({ ...PHYSICS.block.toJSON(), t1: { ...(PHYSICS.block.get('t1') as ChildBlock), md: 'A [span]{.b} form' } as ChildBlock }) }
    const read = draftsOf(schema.nodeFromJSON(frameJSON(doc, 'f1')))
    const kept = keepForms(read, doc)
    expect(kept[0]).toMatchObject({ md: 'A [span]{.b} form' })
    keepForms(read, doc).forEach((draft, i) => expect(draft).toBe(kept[i]))
    // The block's words changed elsewhere: the editor's words, which no longer say the same, are taken.
    const elsewhere = apply(doc, [{ op: 'splice', id: 't1', field: 'md', at: 0, del: 1, ins: 'One' }]).doc
    expect(keepForms(read, elsewhere)[0]).toMatchObject({ md: 'A **span** form' })
  })

  it("keeps core's words for a block that looks the same, and takes the editor's once it changes", () => {
    const doc: Doc = { ...PHYSICS, block: Blocks.of({ ...PHYSICS.block.toJSON(), t1: { ...(PHYSICS.block.get('t1') as ChildBlock), md: 'A [span]{.b} form' } as ChildBlock }) }
    const read = draftsOf(schema.nodeFromJSON(frameJSON(doc, 'f1')))
    // The editor writes **span**, but the block looks the same, so core's form stays.
    expect(read[0]).toMatchObject({ md: 'A **span** form' })
    expect(keepForms(read, doc)[0]).toMatchObject({ md: 'A [span]{.b} form' })
    const changed = draftsOf(schema.nodeFromJSON({ type: 'doc', content: [blockJSON({ ...(doc.block.get('t1') as ChildBlock), md: 'A **spans** form' } as ChildBlock)] }))
    expect(keepForms(changed, doc)[0]).toMatchObject({ md: 'A **spans** form' })
  })

  it("reads a table back as written, header and caption too, keeping core's form of each cell", () => {
    const table = { id: 'tb', r: 0, type: 'table', parent: 'f1', rows: [['A', '[b]{.b}'], ['1', '']], head: true, caption: 'Ages' } as ChildBlock
    const doc = apply(PHYSICS, [{ op: 'add', block: table }]).doc
    const read = draftsOf(schema.nodeFromJSON(frameJSON(doc, 'f1')))
    expect(read.at(-1)).toEqual({ id: 'tb', type: 'table', rows: [['A', '**b**'], ['1', '']], head: true, caption: 'Ages' })
    expect(frameOps(doc, 'f1', keepForms(read, doc))).toEqual([])
  })

  it("reads a table's row heights and the room at its left, and how a picture lies in its text, back as written", () => {
    const table = { id: 'tb', r: 0, type: 'table', parent: 'f1', rows: [['A', 'B'], ['1', '2'], ['3', '4']], width: 600, heights: [0, 1200, 0], left: 200 } as ChildBlock
    const picture = { id: 'im', r: 0, type: 'image', parent: 'f1', asset: 'abcd1234', width: 400, wrap: 'right' } as ChildBlock
    const doc = apply(PHYSICS, [{ op: 'asset', hash: 'abcd1234', meta: { mime: 'image/png', bytes: 1 } }, { op: 'add', block: table }, { op: 'add', block: picture }]).doc
    const read = draftsOf(schema.nodeFromJSON(frameJSON(doc, 'f1')))
    expect(read.slice(-2)).toEqual([
      { id: 'tb', type: 'table', rows: [['A', 'B'], ['1', '2'], ['3', '4']], width: 600, heights: [0, 1200, 0], left: 200 },
      { id: 'im', type: 'image', asset: 'abcd1234', width: 400, wrap: 'right' },
    ])
    expect(frameOps(doc, 'f1', keepForms(read, doc))).toEqual([])
  })

  it('makes a new row as tall as the one it is put beside, and one of its words beside one of its words', () => {
    const block = { id: 'tb', r: 0, type: 'table', parent: 'f1', rows: [['A'], ['1'], ['2']], heights: [0, 1200, 0] } as ChildBlock
    const heightsAfter = (row: number, command: Command): number[] | undefined => {
      const doc = schema.node('doc', null, [schema.nodeFromJSON(blockJSON(block))])
      // Past the block, the grid, the rows before, the row and the cell.
      let at = 2
      for (let r = 0; r < row; r++) at += doc.child(0).child(0).child(r).nodeSize
      let state = EditorState.create({ doc, selection: TextSelection.create(doc, at + 2) })
      expect(command(state, (tr) => (state = state.apply(tr)))).toBe(true)
      return (draftsOf(state.doc)[0] as { heights?: number[] }).heights
    }
    expect(heightsAfter(1, rowBelow)).toEqual([0, 1200, 1200, 0])
    expect(heightsAfter(1, rowAbove)).toEqual([0, 1200, 1200, 0])
    expect(heightsAfter(0, rowBelow)).toEqual([0, 0, 1200, 0])
    expect(heightsAfter(2, rowBelow)).toEqual([0, 1200, 0, 0])
  })

  it("reads a table's column widths, width and look back as written", () => {
    const table = { id: 'tb', r: 0, type: 'table', parent: 'f1', rows: [['A', 'B'], ['1', '2']], cols: [700, 300], width: 600, look: 'banded' } as ChildBlock
    const doc = apply(PHYSICS, [{ op: 'add', block: table }]).doc
    const read = draftsOf(schema.nodeFromJSON(frameJSON(doc, 'f1')))
    expect(read.at(-1)).toEqual({ id: 'tb', type: 'table', rows: [['A', 'B'], ['1', '2']], cols: [700, 300], width: 600, look: 'banded' })
    expect(frameOps(doc, 'f1', keepForms(read, doc))).toEqual([])
  })

  it('keeps the other columns’ widths when a column is added or taken away, the new one getting the average', () => {
    const table = { id: 'tb', r: 0, type: 'table', parent: 'f1', rows: [['A', 'B'], ['1', '2']], cols: [700, 300] } as ChildBlock
    const doc = apply(PHYSICS, [{ op: 'add', block: table }]).doc
    const state = EditorState.create({ doc: schema.nodeFromJSON(frameJSON(doc, 'f1')) })
    let cell = 0
    state.doc.descendants((node, pos) => {
      if (cell === 0 && node.type.name === 'tableCell') cell = pos + 1
    })
    const inA = state.apply(state.tr.setSelection(TextSelection.create(state.doc, cell)))
    const after = (command: Command): ChildDraft | undefined => {
      let next = inA
      command(inA, (tr) => (next = inA.apply(tr)))
      return draftsOf(next.doc).find((draft) => draft.id === 'tb')
    }
    // 700, then the new column at the average of 700 and 300, then 300: as shares of 1500.
    expect(after(addColumnAfter)).toMatchObject({ rows: [['A', '', 'B'], ['1', '', '2']], cols: [467, 333, 200] })
    expect(after(deleteColumn)).toMatchObject({ rows: [['B'], ['2']], cols: [1000] })
  })

  it("gives a merged cell's words to its first spot, as core keeps one cell per spot", () => {
    const words = (text: string) => [{ type: 'text', text }]
    const pasted = schema.nodeFromJSON({
      type: 'doc',
      content: [
        {
          type: 'tableBlock',
          attrs: { id: 'tb' },
          content: [
            {
              type: 'table',
              content: [
                { type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 2 }, content: words('wide') }] },
                { type: 'tableRow', content: [{ type: 'tableCell', content: words('a') }, { type: 'tableCell', content: words('b') }] },
              ],
            },
            { type: 'tableCaption' },
          ],
        },
      ],
    })
    expect(draftsOf(pasted)).toEqual([{ id: 'tb', type: 'table', rows: [['wide', ''], ['a', 'b']] }])
  })

  it("reads a picture's caption back as written, keeping core's form of it", () => {
    const doc: Doc = { ...MIXED, block: Blocks.of({ ...MIXED.block.toJSON(), ic: { ...(MIXED.block.get('ic') as ChildBlock), caption: 'One [period]{.b}' } as ChildBlock }) }
    const read = draftsOf(schema.nodeFromJSON(frameJSON(doc, 'fa')))
    expect(read.find((draft) => draft.id === 'ic')).toMatchObject({ type: 'image', alt: 'Sine wave with the period marked', caption: 'One **period**' })
    expect(frameOps(doc, 'fa', keepForms(read, doc))).toEqual([])
  })
})
