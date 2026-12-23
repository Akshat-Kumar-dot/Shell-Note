// Canvas files (JSON Canvas 1.0): each kind of node and edge read, each thing a canvas holds written, what is written
// read back the same, and files that are broken, hostile or nonsense never harming a note: refused in words, or read
// with what does not fit left out and said.
import fc from 'fast-check'
import { zipSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  apply,
  cardCalled,
  cardMarkdown,
  createDoc,
  docFromCanvas,
  canvasPaths,
  linksOf,
  nameOf,
  parseInline,
  plainText,
  readJsonCanvas,
  unzipCanvas,
  validateDoc,
  writeJsonCanvas,
  zipCanvas,
  type Block,
  type Doc,
  type Frame,
  type Op,
  type Shown,
} from '../src/index.js'
import { BOARD, CANVAS } from './fixtures/index.js'

const file = (nodes: unknown, edges: unknown = []): string => JSON.stringify({ nodes, edges })
const card = (id: string, text = id, more: Record<string, unknown> = {}): Record<string, unknown> => ({ id, type: 'text', text, x: 0, y: 0, width: 250, height: 60, ...more })
const read = (text: string, shown: [string, Shown][] = []): { doc: Doc; left: string[]; on: (called: string) => Block } => {
  const out = docFromCanvas(readJsonCanvas(text), { title: 'Read', shown: new Map(shown) })
  validateDoc(out.doc)
  const on = (called: string): Block => out.doc.block.list().find((block) => 'page' in block && block.type !== 'ink' && cardCalled(out.doc, block as Frame) === called)!
  return { ...out, on }
}
const refusal = (text: string): string => {
  try {
    readJsonCanvas(text)
  } catch (error) {
    return (error as Error).message
  }
  throw new Error('it was read')
}

describe('a canvas file read', () => {
  it('makes a card of each text, its words as Markdown, a grid of 20 pixels the canvas’s dots', () => {
    const { doc, left, on } = read(file([card('a', '# Plan\n\n- [ ] Pack\n- [x] Book', { x: -40, y: 20, width: 300, height: 400, color: '4' })]))
    const made = on('Plan') as Frame
    expect(made).toMatchObject({ type: 'frame', x: -1000, y: 500, w: 7500, h: 10_000, least: 10_000, color: 'green' })
    expect(cardMarkdown(doc, made)).toBe('# Plan\n\n- [ ] Pack\n- [x] Book')
    expect([doc.canvas, doc.kind, doc.title, left]).toEqual([true, 'board', 'Read', []])
  })

  it('makes a card taller when its words need it, and a small one no smaller than a card is', () => {
    const { on } = read(file([card('long', 'word '.repeat(300)), card('b', 'b', { width: 1, height: 1 })]))
    expect((on('word '.repeat(300).trim()) as Frame).h).toBeGreaterThan(5000)
    expect(on('b')).toMatchObject({ w: 1500, least: 1000 })
  })

  it('groups, links, formulas and diagrams', () => {
    const { doc, on } = read(
      file([
        { id: 'g', type: 'group', label: 'Before\nwe go', x: 0, y: 0, width: 800, height: 600, color: '#0AF' },
        { id: 'n', type: 'group', x: 0, y: 0, width: 80, height: 60 },
        { id: 'l', type: 'link', url: 'https://example.com/a?b=c', x: 0, y: 0, width: 400, height: 400 },
        card('m', '$$\nx^2\n$$'),
        card('d', '```mermaid\npie\n  "a" : 1\n```'),
      ]),
    )
    expect(on('Before we go')).toMatchObject({ type: 'area', w: 20_000, h: 15_000, color: '#00aaff' })
    expect(on('')).toMatchObject({ type: 'area', name: '' })
    expect(cardMarkdown(doc, on('https://example.com/a?b=c') as Frame)).toBe('[https://example.com/a?b=c](https://example.com/a?b=c)')
    expect(doc.block.list().flatMap((block) => (block.type === 'math' ? [block.tex] : block.type === 'diagram' ? [block.src] : []))).toEqual(['x^2', 'pie\n  "a" : 1'])
  })

  it('files: a note of the library, a picture in its shape, a PDF, a text file’s words, and the name of one that is not there', () => {
    const at = { x: 0, y: 0, width: 400, height: 400 }
    const paths = ['Trips/Hotel.md', 'lake.png', 'plan.pdf', 'draft.md', 'gone/away_*x*.md']
    const text = file(paths.map((path, i) => ({ id: `n${i}`, type: 'file', file: path, ...at, ...(i === 0 ? { subpath: '#Rooms' } : {}) })))
    expect(canvasPaths(readJsonCanvas(text))).toEqual(paths)
    const { doc, left, on } = read(text, [
      ['Trips/Hotel.md', { kind: 'note', id: 'hotel1', title: 'Hotel' }],
      ['lake.png', { kind: 'asset', hash: 'aa11', meta: { mime: 'image/png', w: 800, h: 400, bytes: 9 }, name: 'lake.png' }],
      ['plan.pdf', { kind: 'asset', hash: 'bb22', meta: { mime: 'application/pdf', bytes: 9 }, name: 'plan.pdf' }],
      ['draft.md', { kind: 'words', markdown: '---\ntags: x\n---\n# Draft\n\nWords' }],
    ])
    expect(on('Hotel')).toMatchObject({ type: 'embed', note: 'hotel1', w: 10_000 })
    // The picture keeps its shape, in the middle of its node.
    expect(doc.block.list().find((block) => block.type === 'image')).toMatchObject({ asset: 'aa11', x: 0, y: 2500, w: 10_000, h: 5000 })
    expect(on('plan.pdf')).toMatchObject({ type: 'embed', asset: 'bb22' })
    expect(cardMarkdown(doc, on('Draft') as Frame)).toBe('# Draft\n\nWords')
    expect(on('away_*x*.md')).toMatchObject({ type: 'frame' })
    expect(left).toEqual(['the one part that 1 card shows of a file, which is shown whole', 'what 1 card shows, for the file was not beside the canvas: away_*x*.md'])
  })

  it('arrows: their sides, words and colour; an arrow at the end unless told, at both, at neither, or at the start, turned round', () => {
    const { doc, on } = read(
      file(
        ['a', 'b', 'c', 'd', 'e'].map((id, i) => card(id, id, { x: i * 400 })),
        [
          { id: '1', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left', label: 'then\nnext', color: '6' },
          { id: '2', fromNode: 'a', toNode: 'c', toEnd: 'none' },
          { id: '3', fromNode: 'a', toNode: 'd', fromEnd: 'arrow' },
          { id: '4', fromNode: 'a', fromSide: 'top', toNode: 'e', toSide: 'bottom', fromEnd: 'arrow', toEnd: 'none' },
          { id: '5', fromNode: 'b', toNode: 'c', fromSide: 'middle', color: '5' },
        ],
      ),
    )
    const id = (called: string): string => on(called).id
    expect(linksOf(on('a'))).toEqual([{ node: id('b'), label: 'then next', from: 'right', at: 'left', color: 'purple' }, { node: id('c'), head: 'none' }, { node: id('d'), both: true }])
    expect(linksOf(on('e'))).toEqual([{ node: id('a'), from: 'bottom', at: 'top' }])
    expect(linksOf(on('b'))).toEqual([{ node: id('c'), color: '#0e8a9c' }])
    expect(doc.block.size).toBe(10)
  })

  it('two edges between two cards: one each way, a plain line either way, any more left out and said', () => {
    const edge = (from: string, to: string, more = {}): Record<string, unknown> => ({ id: Math.random().toString(), fromNode: from, toNode: to, ...more })
    const { left, on } = read(file([card('a'), card('b')], [edge('a', 'b'), edge('b', 'a'), edge('a', 'b', { label: 'again' })]))
    expect([linksOf(on('a')).length, linksOf(on('b')).length, left]).toEqual([1, 1, ['1 arrow between two cards joined already']])
    const plain = read(file([card('a'), card('b')], [edge('a', 'b'), edge('a', 'b', { toEnd: 'none', label: 'also' })]))
    expect([linksOf(plain.on('a')), linksOf(plain.on('b')), plain.left]).toEqual([[{ node: plain.on('b').id }], [{ node: plain.on('a').id, label: 'also', head: 'none' }], []])
  })

  it('what lies behind stays behind: the order of the nodes', () => {
    const { doc } = read(file([card('one'), { id: 'g', type: 'group', label: 'two', x: 0, y: 0, width: 10, height: 10 }, card('three')]))
    expect(doc.page[doc.pages[0]!]!.free.map((id) => cardCalled(doc, doc.block.get(id) as Frame))).toEqual(['one', 'two', 'three'])
  })
})

describe('a file that is broken or hostile', () => {
  it('is refused in words when it is no canvas, and an empty one is a canvas with nothing on it', () => {
    for (const bad of ['{', 'nodes', '[]', '"x"', '3', 'null', '{"nodes":{}}', '{"nodes":[],"edges":"x"}']) expect(refusal(bad), bad).toMatch(/^bad_doc: This is not a canvas file|^This is not a canvas file/u)
    expect(refusal(file(Array.from({ length: 50_001 }, () => 0)))).toMatch(/too large to open/u)
    for (const none of ['', ' \n', '{}', '\uFEFF{"nodes":[]}']) expect(read(none).doc.block.size, none).toBe(0)
  })

  it('leaves out what does not read, and says how much', () => {
    const { doc, left } = read(
      file(
        [card('a'), card('a', 'twice'), 7, null, {}, { ...card('b'), x: '3' }, { ...card('c'), width: null }, { ...card('d'), type: 'video' }, { ...card('e'), text: 5 }, { id: 'f', type: 'file', x: 0, y: 0, width: 1, height: 1 }, { id: 'g', type: 'group', label: 4, background: 'x.png', x: 0, y: 0, width: 9, height: 9 }],
        [7, { id: 'x', fromNode: 'a', toNode: 'nobody' }, { id: 'y', fromNode: 'a', toNode: 'a' }, { id: 'z', fromNode: 'a' }],
      ),
    )
    expect(doc.block.size).toBe(3)
    expect(left).toEqual(['9 cards that could not be read', '4 arrows to a card that is not there', 'the picture behind 1 group'])
  })

  it('takes names that are special to JavaScript, places out of reach and broken characters', () => {
    const nodes = `[{"id":"__proto__","type":"text","text":"p","x":0,"y":0,"width":9,"height":9},{"id":"constructor","type":"text","text":"half \\ud83dof one","x":1e300,"y":-1e300,"width":1e300,"height":-5,"color":"__proto__"},{"id":"toString","type":"text","text":"q","x":1e999,"y":0,"width":9,"height":9}]`
    const { doc, left, on } = read(`{"nodes":${nodes},"edges":[{"id":"1","fromNode":"__proto__","toNode":"constructor","color":"constructor"}]}`)
    expect(doc.block.size).toBe(4)
    expect(left).toEqual(['1 card that could not be read'])
    expect(on('half of one')).toMatchObject({ x: 100_000_000, y: -100_000_000, w: 100_000_000, least: 1000 })
    expect(linksOf(on('p'))).toEqual([{ node: on('half of one').id }])
  })

  it('never makes a link of an address that is not the web’s, nor Markdown of one that hides some', () => {
    for (const url of ['javascript:alert(1)', 'file:///C:/x', 'https://a.b/)[x](javascript:alert(1)', 'data:text/html,<script>', ' https://a.b c ']) {
      const { doc } = read(file([{ id: 'l', type: 'link', url, x: 0, y: 0, width: 9, height: 9 }]))
      const [text] = doc.block.list().filter((block) => block.type === 'text')
      const { md } = text as { md: string }
      expect([plainText(parseInline(md)), parseInline(md).map((run) => run.t)], url).toEqual([url.trim(), ['text']])
    }
  })

  it('reads anything at all: a sound note, or a refusal in words', () => {
    const word = fc.oneof(fc.string({ maxLength: 12 }), fc.constantFrom('a', 'b', 'text', 'file', 'group', 'link', '1', '#fff', 'left', 'arrow', 'none', '__proto__'))
    const value = fc.oneof(word, fc.integer(), fc.double(), fc.boolean(), fc.constant(null))
    const node = fc.record({ id: word, type: fc.constantFrom('text', 'file', 'group', 'link', 'x'), x: value, y: fc.integer(), width: fc.integer(), height: fc.double(), text: value, file: value, url: value, label: value, color: value }, { requiredKeys: ['id', 'type'] })
    const edge = fc.record({ fromNode: word, toNode: word, fromSide: value, toSide: value, fromEnd: value, toEnd: value, label: value, color: value }, { requiredKeys: [] })
    fc.assert(
      fc.property(fc.record({ nodes: fc.array(fc.oneof({ weight: 9, arbitrary: node }, { weight: 1, arbitrary: value }), { maxLength: 8 }), edges: fc.array(fc.oneof({ weight: 9, arbitrary: edge }, { weight: 1, arbitrary: value }), { maxLength: 8 }) }), (data) => {
        validateDoc(docFromCanvas(readJsonCanvas(JSON.stringify(data))).doc)
      }),
      { numRuns: 400 },
    )
  })
})

describe('a canvas written as a file', () => {
  it('keeps which card lies over which, wherever they stand: the groups, then the cards from the lowest up', () => {
    const nodes = [card('right', 'right', { x: 300 }), card('left', 'left', { x: 100 }), { id: 'g', type: 'group', label: 'g', x: 0, y: 0, width: 900, height: 900 }, card('middle', 'middle', { x: 200 })]
    const again = JSON.parse(writeJsonCanvas(read(file(nodes)).doc).text) as { nodes: { text?: string; label?: string }[] }
    expect(again.nodes.map((node) => node.text ?? node.label)).toEqual(['g', 'right', 'left', 'middle'])
  })

  it('holds its groups, cards, files and arrows, one to a line, with what goes beside it and what has no place in it', () => {
    const out = writeJsonCanvas(CANVAS, (id) => (id === 'ph1' ? 'Hotel: notes' : undefined))
    const { nodes, edges } = JSON.parse(out.text) as { nodes: Record<string, unknown>[]; edges: Record<string, unknown>[] }
    expect(nodes[0]).toEqual({ id: 'g1', type: 'group', label: 'Before we go', x: -20, y: -60, width: 640, height: 360, color: '4' })
    const by = new Map(nodes.map((node) => [node.id, node]))
    expect(by.get('f1')).toEqual({ id: 'f1', type: 'text', text: '## Pack\n\n- [x] Passport and *tickets*', x: 0, y: 0, width: 260, height: 96, color: '1' })
    expect(by.get('i1')).toMatchObject({ type: 'file', file: 'Picture.png' })
    expect(by.get('e1')).toMatchObject({ type: 'file', file: 'Hotel notes.md' })
    expect(by.get('e2')).toMatchObject({ type: 'file', file: 'tickets.pdf', color: '2' })
    expect(by.get('m1')).toMatchObject({ type: 'text', text: '$$\n2 \\times 48 = 96\n$$', color: '6' })
    expect(edges).toContainEqual({ id: 'f1-i1', fromNode: 'f1', fromSide: 'right', toNode: 'i1', toSide: 'left', label: 'looks like' })
    expect(edges.find((edge) => edge.id === 'e2-f2')).toMatchObject({ toEnd: 'none' })
    expect(out.assets).toEqual([{ path: 'Picture.png', hash: 'aa11' }, { path: 'tickets.pdf', hash: 'bb22' }])
    expect(out.notes).toEqual([{ path: 'Hotel notes.md', id: 'ph1' }])
    expect(out.left).toEqual(['2 pieces of handwriting', 'the look of 1 arrow (straight, dotted or thick)'])
    expect(out.text.split('\n').filter((line) => line.startsWith('\t\t{'))).toHaveLength(nodes.length + edges.length)
  })

  it('names the files beside it so that none leads elsewhere, and none is written over another', () => {
    const empty = createDoc({ canvas: true })
    const page = empty.pages[0]!
    const names = ['../../etc/passwd', 'a:b*c?.txt', 'A B C.TXT', '...', 'NOTES#1|[x]^.pdf', '\u202Egnp.exe', 'x'.repeat(200)]
    const doc = apply(
      empty,
      names.flatMap((name, i): Op[] => [
        { op: 'asset', hash: `ab${i}${i}`, meta: { mime: name.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream', bytes: 1 } },
        { op: 'add', block: { id: `e${i}`, r: 0, type: 'embed', page, x: 0, y: i * 3000, w: 6500, h: 1500, asset: `ab${i}${i}`, name } as Block },
      ]),
    ).doc
    const paths = writeJsonCanvas(doc).assets.map((asset) => asset.path)
    expect(paths).toEqual(['etc passwd', 'a b c.txt', 'A B C 2.TXT', 'File', 'NOTES 1 x.pdf', 'gnp.exe', 'x'.repeat(100)])
  })

  it('reads back as it was written, whatever is on it', () => {
    // Ids are new each time a file is read: here each is where it comes in the file.
    const plain = (text: string): unknown => {
      const { nodes, edges } = JSON.parse(text) as { nodes: { id: string }[]; edges: { id: string; fromNode: string; toNode: string }[] }
      const at = new Map(nodes.map((node, i) => [node.id, i]))
      return { nodes: nodes.map((node, i) => ({ ...node, id: i })), edges: edges.map((edge) => ({ ...edge, id: 0, fromNode: at.get(edge.fromNode), toNode: at.get(edge.toNode) })) }
    }
    const words = fc.oneof(fc.string({ maxLength: 40 }), fc.constantFrom('# Plan\n\n- one\n  - two\n\n1. three', '| a | b |\n| --- | --- |\n| 1 | 2 |', '$$\nx\n$$', '**bold** and `code`', 'https://a.example/b'))
    const place = { x: fc.integer({ min: -900, max: 900 }), y: fc.integer({ min: -900, max: 900 }), width: fc.integer({ min: 60, max: 900 }), height: fc.integer({ min: 40, max: 900 }), color: fc.constantFrom(undefined, '1', '5', '6', '#1f5fbf', '#abcdef') }
    const node = fc.oneof(
      fc.record({ type: fc.constant('text'), text: words, ...place }),
      fc.record({ type: fc.constant('group'), label: words, ...place }),
      fc.record({ type: fc.constant('link'), url: fc.webUrl(), ...place }),
    )
    const edge = fc.record({ fromNode: fc.nat(7), toNode: fc.nat(7), fromSide: fc.constantFrom(undefined, 'top', 'left'), toSide: fc.constantFrom(undefined, 'right', 'bottom'), fromEnd: fc.constantFrom(undefined, 'arrow'), toEnd: fc.constantFrom(undefined, 'none'), label: words, color: place.color })
    fc.assert(
      fc.property(fc.array(node, { maxLength: 8 }), fc.array(edge, { maxLength: 10 }), (nodes, edges) => {
        const given = JSON.stringify({ nodes: nodes.map((one, i) => ({ ...one, id: String(i) })), edges: edges.map((one) => ({ ...one, fromNode: String(one.fromNode), toNode: String(one.toNode) })) })
        const once = writeJsonCanvas(docFromCanvas(readJsonCanvas(given)).doc).text
        const again = docFromCanvas(readJsonCanvas(once))
        expect(again.left).toEqual([])
        expect(plain(writeJsonCanvas(again.doc).text)).toEqual(plain(once))
      }),
      { numRuns: 300 },
    )
  })

  it('refuses a flowchart', () => {
    expect(() => writeJsonCanvas(BOARD)).toThrow(/Only a canvas/u)
  })
})

describe('a canvas and its files in one zip', () => {
  const bytes = (text: string): Uint8Array => strToU8(text)
  it('gives back what was put in it; folders, hidden files and what a Mac adds left out', () => {
    const made = zipCanvas(new Map<string, Uint8Array | string>([['Trip.canvas', '{}'], ['lake.png', bytes('picture')]]))
    expect([...unzipCanvas(made)].map(([path, inside]) => [path, new TextDecoder().decode(inside)])).toEqual([['Trip.canvas', '{}'], ['lake.png', 'picture']])
    const vault = zipSync({ 'vault/': new Uint8Array(), 'vault/Trip.canvas': bytes('{}'), 'vault/.obsidian/app.json': bytes('{}'), '__MACOSX/vault/._Trip.canvas': bytes('x'), 'vault/a/b.md': bytes('b') })
    expect([...unzipCanvas(vault).keys()]).toEqual(['vault/Trip.canvas', 'vault/a/b.md'])
  })

  it('refuses what is no zip, and one with too much in it', () => {
    expect(() => unzipCanvas(bytes('not a zip'))).toThrow(/could not be read as a zip/u)
    expect(() => unzipCanvas(zipSync(Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`f${i}`, new Uint8Array(1)]))))).toThrow(/too large to open/u)
  })

  it('knows a file by its last part, however its path is written', () => {
    expect(['a/b/c.md', 'a\\b\\c.md', 'c.md', 'a/b/'].map(nameOf)).toEqual(['c.md', 'c.md', 'c.md', 'b'])
  })
})
