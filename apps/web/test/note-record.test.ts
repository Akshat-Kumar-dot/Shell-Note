// A note as the browser's storage keeps it: read back it is always exactly the note last written, its blocks' order
// too, through any run of changes, another tab writing in between, and writes that come to nothing; and of a big note
// only what a change touched is written.
import { Blocks, createDoc, docOf, forWriting, parseDoc, type Block, type Doc, type PlainDoc } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { NoteRecords, WHOLE, type NoteStores } from '../src/library/noteRecord.js'

/** The two stores, in memory: what goes in is copied as the browser copies it. */
class Kept implements NoteStores {
  docs = new Map<string, unknown>()
  blocks = new Map<string, Map<number | string, unknown>>()
  /** How many blocks were written, all told. */
  written = 0

  get = (id: string): Promise<unknown> => Promise.resolve(structuredClone(this.docs.get(id)))
  put = (record: object, id: string): void => void this.docs.set(id, structuredClone(record))
  mark = (id: string): Promise<unknown> => Promise.resolve(this.blocks.get(id)?.get('mark'))
  lists = (id: string): Promise<unknown[]> => Promise.resolve([...(this.blocks.get(id) ?? [])].filter((one): one is [number, unknown] => typeof one[0] === 'number').sort((a, b) => a[0] - b[0]).map(([, list]) => structuredClone(list)))
  putBlocks = (value: unknown, id: string, at: number | 'mark'): void => {
    if (Array.isArray(value)) this.written += value.length
    const its = this.blocks.get(id) ?? new Map<number | string, unknown>()
    this.blocks.set(id, its.set(at, structuredClone(value)))
  }
  drop = (id: string, from: number): void => {
    if (from === 0) this.blocks.delete(id)
    else for (const at of [...(this.blocks.get(id)?.keys() ?? [])]) if (typeof at === 'number' && at >= from) this.blocks.get(id)!.delete(at)
  }

  /** As it is now, to go back to: a transaction that came to nothing. */
  copy(): () => void {
    const [docs, blocks] = [new Map(this.docs), new Map([...this.blocks].map(([id, its]) => [id, new Map(its)]))]
    return () => void Object.assign(this, { docs, blocks })
  }
}

const node = (id: string, md: string): Block => ({ id, r: 0, type: 'node', page: 'p', x: 0, y: 0, w: 3000, h: 1500, shape: 'box', md }) as Block

/** A flowchart of so many steps, some with ids that are whole numbers, which come first. */
function board(count: number): Doc {
  const doc = createDoc({ board: true })
  const page = doc.pages[0]!
  const blocks = Array.from({ length: count }, (_, i) => ({ ...node(i % 97 === 0 ? String(i) : `n${i}`, `Step ${i}`), page }) as Block)
  return { ...doc, page: { [page]: { ...doc.page[page]!, free: blocks.map((block) => block.id) } }, block: Blocks.from(blocks) }
}

/** The note with other blocks: its page lists what there is. */
function changed(doc: Doc, change: (blocks: Blocks) => void): Doc {
  const block = doc.block.edit()
  change(block)
  const now = block.freeze()
  const page = doc.pages[0]!
  return { ...doc, rev: doc.rev + 1, page: { [page]: { ...doc.page[page]!, free: now.ids() } }, block: now }
}

/** The same numbers every run, from a seed. */
function numbers(seed: number): (below: number) => number {
  let s = seed
  return (below) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return Math.floor((s / 4294967296) * below)
  }
}

const same = async (records: NoteRecords, kept: Kept, doc: Doc): Promise<void> => {
  const read = await records.read(kept, doc.id)
  expect(JSON.stringify(read!.doc)).toBe(JSON.stringify(forWriting(doc)))
}

describe('a note in the browser’s storage', () => {
  it('is, read back, the note last written, through changes, other tabs and writes that came to nothing', { tags: ['slow'] }, async () => {
    for (let seed = 1; seed <= 60; seed++) {
      const random = numbers(seed * 7919)
      const kept = new Kept()
      // Three tabs, each with what it wrote last.
      const tabs = [new NoteRecords(), new NoteRecords(), new NoteRecords()]
      let doc = board(WHOLE - 40 + random(440))
      const page = doc.pages[0]!
      const before = [doc]
      await tabs[0]!.write(kept, doc, undefined)
      let there = doc
      let n = 0
      for (let steps = 1 + random(12); steps > 0; steps--) {
        const [kind, at, many, by, lost] = [random(10), random(3000), random(600), random(3), random(6)]
        const ids = doc.block.ids()
        const id = ids[at % ids.length]!
        if (kind < 4) doc = changed(doc, (blocks) => void blocks.set(id, { ...doc.block.get(id)!, md: `Said ${n++}` } as Block))
        else if (kind < 6) doc = changed(doc, (blocks) => void blocks.set(`m${n}`, { ...node(`m${n++}`, 'New'), page } as Block))
        else if (kind === 6) doc = changed(doc, (blocks) => void blocks.delete(id))
        else if (kind === 7) doc = changed(doc, (blocks) => ids.slice(at % ids.length, (at % ids.length) + Math.min(many, ids.length - 1)).forEach((one) => blocks.delete(one)))
        else if (kind === 8) doc = changed(doc, (blocks) => { for (let i = 0; i < many; i++) blocks.set(`m${n}`, { ...node(`m${n++}`, 'New'), page } as Block) })
        // An older version of the note, as after undo.
        else doc = before[at % before.length]!
        before.push(doc)
        const back = kept.copy()
        await tabs[by]!.write(kept, doc, undefined)
        if (lost === 0) back()
        else there = doc
        await same(tabs[(by + 1) % 3]!, kept, there)
      }
    }
  })

  it('writes, for one change to a big note, one list of its blocks', async () => {
    const [kept, records] = [new Kept(), new NoteRecords()]
    let doc = board(20_000)
    await records.write(kept, doc, undefined)
    expect(kept.written).toBe(20_000)
    kept.written = 0
    doc = changed(doc, (blocks) => void blocks.set('n12345', { ...doc.block.get('n12345')!, md: 'Changed' } as Block))
    await records.write(kept, doc, { name: 'a.shellnote', rev: 3, savedAt: 5 } as never)
    expect(kept.written).toBeLessThanOrEqual(64)
    await same(records, kept, doc)
    expect((await records.read(kept, doc.id))!.file).toEqual({ name: 'a.shellnote', rev: 3, savedAt: 5 })
    // Another tab wrote it since: all of it again.
    await new NoteRecords().write(kept, board(1500), undefined)
    kept.written = 0
    await new NoteRecords().write(kept, doc, undefined)
    expect(kept.written).toBe(20_000)
  })

  it('is one record while it is small, as it always was, and one again once a big one is made small', async () => {
    const [kept, records] = [new Kept(), new NoteRecords()]
    const small = board(WHOLE)
    await records.write(kept, small, undefined)
    expect(kept.docs.get(small.id)).toEqual({ doc: forWriting(small) })
    expect(kept.blocks.size).toBe(0)
    const big = changed(small, (blocks) => void blocks.set('more', { ...node('more', 'More'), page: small.pages[0]! } as Block))
    await records.write(kept, big, undefined)
    expect(kept.blocks.get(big.id)!.size).toBeGreaterThan(10)
    expect((parseDoc((await records.read(kept, big.id))!.doc)).block.size).toBe(WHOLE + 1)
    await records.write(kept, small, undefined)
    expect(kept.blocks.size).toBe(0)
    await same(records, kept, small)
    records.remove(kept, small.id)
    expect(docOf((await records.read(kept, small.id))!.doc as PlainDoc).block.size).toBe(WHOLE)
  })

  it('with a part of it missing is not opened as if it were whole', async () => {
    const [kept, records] = [new Kept(), new NoteRecords()]
    const doc = board(2000)
    await records.write(kept, doc, undefined)
    kept.blocks.get(doc.id)!.delete(3)
    await expect(records.read(kept, doc.id)).rejects.toThrow(/part of this note is missing/u)
  })
})
