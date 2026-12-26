// What a note is kept as in a folder, made at the other end of a port: the same to the byte as made here, through any
// run of changes to several notes; and made here whenever the other end fails, stops, or never answers.
import { apply, Blocks, contentId, createDoc, difference, forWriting, hashBytes, pack, sameContent, unpack, type Block, type Doc, type Lineage, type Op } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { MadeElsewhere, madeHere, Maker, type ToMaker } from '../src/making.js'
import { MemoryFiles } from '../src/files.js'
import { FolderLibrary } from '../src/library.js'
import { Clock } from './devices.js'

const LINEAGE: Lineage = { v: 1, by: 'AAAAAAAA', at: 5, id: 'x', seen: { AAAAAAAA: 3 } }

/** A port to a maker, each message copied as a browser copies it, and answered a little later. */
function joined(patience?: number): { making: MadeElsewhere; told: ToMaker[]; maker: Maker } {
  const maker = new Maker()
  const told: ToMaker[] = []
  const making = new MadeElsewhere(
    {
      post: (message) => {
        const copied = structuredClone(message)
        told.push(copied)
        void maker.take(copied).then((answer) => {
          if (answer) setTimeout(() => making.answered(structuredClone(answer)), 0)
        })
      },
    },
    patience,
  )
  return { making, told, maker }
}

const step = (id: string, page: string, md: string): Block => ({ id, r: 1, type: 'node', page, x: 0, y: 0, w: 3000, h: 1500, shape: 'box', md }) as Block

/** A flowchart of so many steps, some with ids that are whole numbers. */
function board(count: number, title = 'Plan'): Doc {
  const doc = createDoc({ board: true, title })
  const page = doc.pages[0]!
  const blocks = Array.from({ length: count }, (_, i) => step(i % 91 === 0 ? String(i) : `n${i}`, page, `Step ${i}`))
  return { ...doc, rev: 1, page: { [page]: { ...doc.page[page]!, free: blocks.map((block) => block.id) } }, block: Blocks.from(blocks) }
}

const random = (seed: number): ((below: number) => number) => {
  let s = seed
  return (below) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return Math.floor((s / 4294967296) * below)
  }
}

describe('what a note is kept as, made elsewhere', () => {
  it('is the same to the byte as made here, through changes to several notes', { tags: ['slow'] }, async () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { making, told } = joined()
      const next = random(seed * 7919)
      const picture = new Uint8Array([137, 80, 78, 71, seed])
      const hash = await hashBytes(picture)
      const docs = [board(300, 'One'), board(500, 'Two'), createDoc({ title: 'Three' })]
      let n = 0
      for (let i = 0; i < 14; i++) {
        const at = next(docs.length)
        const doc = docs[at]!
        const page = doc.pages[0]!
        const steps = doc.block.list().filter((block) => block.type === 'node')
        const some = steps[next(Math.max(1, steps.length))]
        const kind = next(6)
        const ops: Op[] = []
        if (some && kind === 0) ops.push({ op: 'update', id: some.id, set: { md: `Changed ${n++}` } })
        else if (some && kind === 1) ops.push({ op: 'remove', id: some.id })
        else if (some && kind === 2) ops.push({ op: 'add', block: step(`x${n++}`, page, 'New') })
        else if (some && kind === 3) ops.push(...steps.slice(0, next(steps.length)).map((block): Op => ({ op: 'remove', id: block.id })))
        else if (kind === 4 && !doc.asset[hash]) ops.push({ op: 'asset', hash, meta: { mime: 'image/png', bytes: 5, w: 1, h: 1 } } as Op, { op: 'update', id: doc.id, set: { cover: hash } })
        else ops.push({ op: 'update', id: doc.id, set: { title: `Title ${n++}` } })
        docs[at] = apply(doc, ops).doc
        const now = docs[at]!
        const assets = now.asset[hash] ? { [hash]: picture } : {}
        // All asked at once, as well as one after another.
        const [print, copy, file] = await Promise.all([making.fingerprint(now), making.copy(now), making.file(now, assets, LINEAGE)])
        expect(print).toBe(await contentId(now))
        expect(Buffer.from(copy).equals(Buffer.from(JSON.stringify(forWriting(now))))).toBe(true)
        expect(Buffer.from(file).equals(Buffer.from(pack(now, assets, LINEAGE)))).toBe(true)
      }
      // A picture is given once, however often the note it is in is made again.
      expect(told.filter((message) => message.say === 'picture').length).toBeLessThanOrEqual(1)
    }
  })

  it('is told of one change by one list of the note', async () => {
    const { making, told } = joined()
    let doc = board(20_000)
    await making.fingerprint(doc)
    doc = apply(doc, [{ op: 'update', id: 'n12345', set: { md: 'Changed' } }]).doc
    told.length = 0
    expect(await making.fingerprint(doc)).toBe(await contentId(doc))
    await making.file(doc, {}, LINEAGE)
    expect(told.map((message) => message.say)).toEqual(['note', 'make', 'make'])
    expect(told[0]!.say === 'note' && told[0]!.lists.length).toBe(1)
  })

  it('is made here when the other end cannot, with the reason as it is here', async () => {
    const { making } = joined()
    const picture = await hashBytes(new Uint8Array([1]))
    const doc = createDoc({ title: 'A' })
    const shown = { ...doc, asset: { [picture]: { mime: 'image/png', bytes: 1, w: 1, h: 1 } }, media: [{ id: 'm1', kind: 'file', asset: picture, title: 'Film' }] } as unknown as Doc
    await expect(making.file(shown, {}, LINEAGE)).rejects.toThrow(/no bytes to save/u)
    // And it goes on being asked after that.
    expect(await making.fingerprint(doc)).toBe(await contentId(doc))
  })

  it('is made here when the other end stops, never answers, or refuses what it is given', async () => {
    const doc = board(200)
    const right = await contentId(doc)
    const silent = new MadeElsewhere({ post: () => {} }, 20)
    expect(await silent.fingerprint(doc)).toBe(right)
    const refusing = new MadeElsewhere({
      post: () => {
        throw new Error('It could not be copied.')
      },
    })
    expect(await refusing.copy(doc)).toEqual(await madeHere.copy(doc))
    const posted: ToMaker[] = []
    const stopping = new MadeElsewhere({ post: (message) => void posted.push(message) })
    const asked = Promise.all([stopping.fingerprint(doc), stopping.file(doc, {}, LINEAGE)])
    stopping.broke()
    expect(await asked).toEqual([right, pack(doc, {}, LINEAGE)])
    // Not asked again.
    posted.length = 0
    expect(await stopping.fingerprint(doc)).toBe(right)
    expect(posted).toEqual([])
  })
})

describe('a note kept in a folder again and again', () => {
  it('is always what the screen gave, whatever changed, here or on another device', { tags: ['slow'], timeout: 60_000 }, async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const clock = new Clock()
      const next = random(seed * 104729)
      const shared = new MemoryFiles(clock.now)
      const own = new MemoryFiles(clock.now)
      const one = new FolderLibrary({ shared, local: own, now: clock.now, making: joined().making })
      const two = new FolderLibrary({ shared, local: new MemoryFiles(clock.now), now: clock.now })
      const { id } = await one.newNote(null, { doc: board(120), assets: new Map() })
      let since = (await one.open(id)).doc
      let doc = since
      const page = doc.pages[0]!
      const wrote = new Map<string, string>()
      let n = 0
      // Whether the other device wrote what this one has not looked at yet.
      let unseen = false
      for (let i = 0; i < 25; i++) {
        const steps = doc.block.list().filter((block) => block.type === 'node')
        const some = steps[next(steps.length)]!
        const kind = next(8)
        if (kind < 3) {
          doc = apply(doc, [{ op: 'update', id: some.id, set: { md: `Here ${n}` } }]).doc
          wrote.set(some.id, `Here ${n++}`)
        } else if (kind === 3) {
          doc = apply(doc, [{ op: 'add', block: step(`h${n}`, page, `Here ${n}`) }]).doc
          wrote.set(`h${n}`, `Here ${n++}`)
        } else if (kind === 4) {
          doc = apply(doc, [{ op: 'move', id: some.id, to: { page, x: next(9000), y: next(9000) } }]).doc
        } else if (kind === 5) {
          // The other device adds a step of its own.
          await two.sync()
          const there = await two.open(id)
          const more = apply(there.doc, [{ op: 'add', block: step(`t${n}`, page, `There ${n}`) }]).doc
          await two.exchange({ doc: more, since: there.doc, blob: () => undefined })
          wrote.set(`t${n}`, `There ${n++}`)
          unseen = next(2) === 0
          if (!unseen) await one.sync()
        } else if (kind === 6) {
          await one.sync()
          unseen = false
        }
        if (next(3) > 0) {
          const kept = await one.exchange({ doc, since, blob: () => undefined })
          if (kept.merged) doc = kept.merged.doc
          since = doc
          const copy = await one.read(id)
          expect(sameContent(copy, doc)).toBe(true)
          // Its file holds the same, and says so, unless the other device's is still to be looked at.
          const file = unpack(shared.peek((await one.list()).notes[0]!.file!.name)!)
          if (!unseen || file.lineage?.id === (await contentId(copy))) {
            expect(difference(file.doc, copy)).toEqual([])
            expect(file.lineage?.id).toBe(await contentId(copy))
          }
          // And so does this device's copy, as an app started again reads it.
          if (!unseen) expect(sameContent(await new FolderLibrary({ shared, local: own, now: clock.now }).read(id), doc)).toBe(true)
        }
      }
      await one.exchange({ doc, since, blob: () => undefined })
      await one.sync()
      await two.sync()
      const last = await two.read(id)
      expect(sameContent(last, await one.read(id))).toBe(true)
      for (const [block, md] of wrote) expect(last.block.get(block), block).toMatchObject({ md })
    }
  })
})
