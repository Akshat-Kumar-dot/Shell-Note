// The app's own AI on a canvas, with a scripted model standing in for a real one: what the model is told and shown, what
// its replies make (cards joined to the one they follow, a map of cards, an arrow, a card's words written over, its
// colour), what the scope rule refuses, what code does there with no model at all, an edit by ids as an assistant sends
// it, and an answer put on the canvas.
import { describe, expect, it } from 'vitest'
import {
  answerOps,
  apply,
  askPrompt,
  cardCalled,
  createDoc,
  editById,
  heldBy,
  instantPreview,
  linksOf,
  makeAliases,
  parseReply,
  RULEBOOK,
  runEdit,
  sameContent,
  systemPrompt,
  userPrompt,
  validateDoc,
  type AreaBlock,
  type Caps,
  type CompleteRequest,
  type Doc,
  type Frame,
  type Id,
  type Model,
  type Scope,
  type Selection,
} from '../../src/index.js'
import { BOARD, CANVAS, PHYSICS } from '../fixtures/index.js'

/** A model that answers with the given replies in turn, and records what it was asked. */
function scripted(replies: string[], caps: Partial<Caps> = {}): Model & { asked: CompleteRequest[] } {
  const asked: CompleteRequest[] = []
  return {
    name: 'scripted',
    caps: { jsonSchema: true, inlineContent: false, vision: false, opSet: 'full', ...caps },
    asked,
    async complete(request) {
      asked.push(request)
      return { text: replies.shift() ?? '', tokensIn: 100, tokensOut: 10, ms: 1 }
    },
  }
}
const asked = (model: { asked: CompleteRequest[] }, n: number, message = 1): string => model.asked[n]!.messages[message]!.content as string

/** The words of a card, a line for each of its blocks. */
const words = (doc: Doc, id: Id): string[] =>
  (doc.block.get(id) as Frame).kids.map((kid) => {
    const block = doc.block.get(kid)!
    return block.type === 'text' ? `${block.role} ${block.md}` : block.type
  })
/** The cards an edit made, in the order they were made. */
const made = (before: Doc, after: Doc): Id[] => after.block.list().flatMap((block) => ('page' in block && !before.block.has(block.id) ? [block.id] : []))
const says = (doc: Doc, id: Id): string => cardCalled(doc, doc.block.get(id) as Frame)

async function edit(instruction: string, replies: string[], selection: Selection = { blocks: [] }, { doc = CANVAS, caps = {}, view }: { doc?: Doc; caps?: Partial<Caps>; view?: { x: number; y: number; w: number; h: number } } = {}) {
  const model = scripted(replies, caps)
  const out = await runEdit({ doc, selection, instruction, model, tier0: false, ...(view ? { view } : {}) })
  if (out.log.result === 'applied') {
    validateDoc(out.doc)
    // One undo gives it all back.
    expect(sameContent(apply(out.doc, out.inverse).doc, doc)).toBe(true)
  }
  return { ...out, model }
}

describe('what the model is told on a canvas', () => {
  const options = { set: 'full', shape: 'list', maxOps: 8, board: true, canvas: true } as const

  it('has the canvas’s rules, cards for steps, and nothing of a flowchart’s shapes', () => {
    const told = systemPrompt(options)
    expect(told).toContain(RULEBOOK.topics.canvas)
    expect(told).not.toContain(RULEBOOK.topics.board)
    expect(told).toMatch(/^- insert on a canvas: kind "card"/mu)
    expect(told).not.toMatch(/"shape"|diamond/u)
    expect(systemPrompt({ ...options, inline: true })).toContain(RULEBOOK.topics.card)
  })

  it('every example is a reply the canvas’s schema takes', () => {
    const scope: Scope = { set: 'full', selected: ['a'], refs: ['a', 'b', 'c'], here: true, maxOps: 8, inline: true, shape: 'list', board: true, canvas: true }
    const examples = systemPrompt({ ...options, inline: true }).split('\n').filter((line) => line.startsWith('ASK ')).map((line) => line.slice(line.indexOf('→ ') + 2))
    const own = examples.filter((reply) => /"card"|flowchart LR\\n {2}A\[Trip|"link","from"|green/u.test(reply))
    expect(own.length).toBe(4)
    for (const reply of own) expect(() => parseReply(reply, scope), reply).not.toThrow()
  })

  it('reads a reply that says step as a card, and refuses a shape and a card on a flowchart', () => {
    const scope: Scope = { set: 'full', selected: ['a'], refs: ['a'], here: true, maxOps: 8, inline: true, shape: 'list', board: true, canvas: true }
    expect(parseReply('{"op":"insert","at":"here","kind":"step","shape":"diamond","content":"x"}', scope)).toEqual([{ op: 'insert', at: 'here', kind: 'card', content: 'x' }])
    expect(() => parseReply('{"op":"style","ids":["a"],"set":[{"shape":"diamond"}]}', scope)).toThrow(/not a style change/u)
    expect(() => parseReply('{"op":"insert","at":"here","kind":"card"}', { ...scope, canvas: false })).toThrow(/A card goes on a canvas/u)
    expect(() => parseReply('{"op":"insert","at":"here","kind":"card"}', { ...scope, canvas: false, board: false })).toThrow(/go on a board/u)
  })
})

describe('what the model is shown of a canvas', () => {
  it('a card chosen whole with its words, and what is joined to it, with their arrows', () => {
    const selection = { blocks: ['f1'] }
    const aliases = makeAliases(CANVAS, selection)
    expect(aliases.selected).toEqual([{ alias: 'a', id: 'f1' }])
    expect(aliases.near.map((near) => near.id)).toEqual(['i1', 'e1'])
    expect(userPrompt({ doc: CANVAS, selection, aliases, instruction: 'add two more' })).toBe(
      ['CANVAS 9 blocks', 'SELECTED', 'a card ## Pack / - [x] Passport and *tickets* → b "looks like", c', 'HERE: where the person is looking on the canvas', 'NEAR', 'b image A mountain lake', 'c note "Hotel notes"', 'ASK', 'add two more'].join('\n'),
    )
  })

  it('words chosen in a card bring the card; a group says what it holds', () => {
    const inside = makeAliases(CANVAS, { blocks: ['t3'] })
    expect(inside.selected).toEqual([{ alias: 'a', id: 't3' }])
    expect(inside.near.map((near) => near.id)).toEqual(['f2', 'g1', 'e2'])
    const selection = { blocks: ['g1', 'f1'] }
    const shown = userPrompt({ doc: CANVAS, selection, aliases: makeAliases(CANVAS, selection), instruction: 'x' })
    expect(shown).toMatch(/^a group "Before we go" holds b, (?:[a-z], )*[a-z] → [a-z]$/mu)
    expect(shown).toContain('file "tickets.pdf"')
  })

  it('with nothing chosen, the cards in view; and a question reads a card’s words', () => {
    const view = { x: -1000, y: -2000, w: 9000, h: 5000 }
    expect(makeAliases(CANVAS, { blocks: [] }, view).near.map((near) => near.id).sort()).toEqual(['f1', 'g1'])
    expect(askPrompt(CANVAS, { blocks: ['f1'] }, 'What is left?')).toContain('a card ## Pack / - [x] Passport and *tickets*')
  })
})

describe('what a reply makes on a canvas', () => {
  it('new cards after one, each joined to it, none on another', async () => {
    const out = await edit('two things to pack', ['{"ops":[{"op":"insert","at":"after","ref":"a","kind":"card"}]}', '**Umbrella**\nIt rains in June.\n---\n# Money\n- cards\n- cash'], { blocks: ['f2'] })
    const [one, two] = made(CANVAS, out.doc)
    expect([words(out.doc, one!), words(out.doc, two!)]).toEqual([['p **Umbrella**\nIt rains in June.'], ['h1 Money', 'li cards', 'li cash']])
    expect(linksOf(out.doc.block.get('f2')).map((link) => link.node)).toEqual([one, two])
    const boxes = [one!, two!].map((id) => out.doc.block.get(id) as Frame)
    expect(boxes[0]!.x).toBeGreaterThan(24_000 + 6500)
    expect(boxes[1]!.y >= boxes[0]!.y + boxes[0]!.h || boxes[0]!.y >= boxes[1]!.y + boxes[1]!.h).toBe(true)
    // The writer was told how a card is written, and what stands next to it.
    expect(asked(out.model, 1, 0)).toBe(RULEBOOK.topics.card)
    expect(asked(out.model, 1)).toContain('NEXT TO: card Leave at six')
  })

  it('a card next to one that is only near: that one gets the arrow and nothing else changes', async () => {
    const out = await edit('x', ['{"ops":[{"op":"insert","at":"after","ref":"b","kind":"card","content":"New"}]}'], { blocks: ['f1'] }, { caps: { inlineContent: true } })
    expect(out.log.result).toBe('applied')
    expect(linksOf(out.doc.block.get('i1')).map((link) => says(out.doc, link.node))).toEqual(['New'])
  })

  it('a map of cards from a flowchart, where the person is looking', async () => {
    const view = { x: 60_000, y: 60_000, w: 20_000, h: 12_000 }
    const out = await edit('a map of a trip', ['{"ops":[{"op":"insert","at":"here","kind":"flowchart"}]}', 'flowchart LR\n  A[Trip to **Japan**] --> B[Tokyo]\n  A -->|then| C{Kyoto?}\n  C -.-> B'], { blocks: [] }, { view })
    const cards = made(CANVAS, out.doc)
    expect(cards.map((id) => says(out.doc, id))).toEqual(['Trip to Japan', 'Tokyo', 'Kyoto?'])
    expect(linksOf(out.doc.block.get(cards[0]!))).toEqual([{ node: cards[1] }, { node: cards[2], label: 'then' }])
    expect(linksOf(out.doc.block.get(cards[2]!))).toEqual([{ node: cards[1], line: 'dotted' }])
    const boxes = cards.map((id) => out.doc.block.get(id) as Frame)
    expect(boxes.every((box) => box.type === 'frame')).toBe(true)
    expect(Math.min(...boxes.map((box) => box.x))).toBeGreaterThan(50_000)
  })

  it('an arrow with its words, changed when sent again with what it had kept, and taken away', async () => {
    const drawn = await edit('x', ['{"ops":[{"op":"link","from":"a","to":"b","label":"at night","line":"dotted"}]}'], { blocks: ['f2', 'm1'] })
    expect(linksOf(drawn.doc.block.get('f2'))).toEqual([{ node: 'm1', label: 'at night', line: 'dotted' }])
    const again = await edit('x', ['{"ops":[{"op":"link","from":"a","to":"b","path":"straight"}]}'], { blocks: ['f2', 'm1'] }, { doc: drawn.doc })
    expect(linksOf(again.doc.block.get('f2'))).toEqual([{ node: 'm1', label: 'at night', line: 'dotted', path: 'straight' }])
    const gone = await edit('x', ['{"ops":[{"op":"link","from":"a","to":"b","on":false}]}'], { blocks: ['f2', 'm1'] }, { doc: again.doc })
    expect(linksOf(gone.doc.block.get('f2'))).toEqual([])
  })

  it('a card’s words written over whole, seen in full, its arrows and colour kept', async () => {
    const out = await edit('add socks', ['{"ops":[{"op":"rewrite","id":"a"}]}', '## Pack\n- [x] Passport and *tickets*\n- [ ] Socks'], { blocks: ['f1'] })
    expect(asked(out.model, 1)).toBe('CARD\n## Pack\n\n- [x] Passport and *tickets*\nASK\nadd socks')
    expect(words(out.doc, 'f1')).toEqual(['h2 Pack', 'todo Passport and *tickets*', 'todo Socks'])
    const [was, now] = [CANVAS.block.get('f1') as Frame, out.doc.block.get('f1') as Frame]
    expect([now.color, now.to, now.x, now.y]).toEqual([was.color, was.to, was.x, was.y])
  })

  it('a colour is the card’s, any other look its words’, and a group is renamed', async () => {
    const out = await edit('x', ['{"ops":[{"op":"style","ids":["a"],"set":[{"color":"blue"},{"align":"center"}]},{"op":"rewrite","id":"b"}]}', 'After we *come* back'], { blocks: ['f1', 'g1'] })
    // The group comes first, as it stands highest: a is the group, so this reply is refused, then asked again.
    expect(out.log.retries).toBeGreaterThan(0)
    const right = await edit('x', ['{"ops":[{"op":"style","ids":["b"],"set":[{"color":"blue"},{"align":"center"}]},{"op":"rewrite","id":"a"}]}', 'After we *come* back'], { blocks: ['f1', 'g1'] })
    expect((right.doc.block.get('f1') as Frame).color).toBe('blue')
    expect(right.doc.block.get('t1')).toMatchObject({ style: { align: 'center' } })
    expect((right.doc.block.get('g1') as AreaBlock).name).toBe('After we come back')
  })

  it('a card turned into a table keeps its place; a formula by itself becomes a card with its arrows; two cards become one', async () => {
    const table = await edit('x', ['{"ops":[{"op":"convert","ids":["a"],"into":"table"}]}', '| What | Ready |\n| --- | --- |\n| Passport | yes |'], { blocks: ['f1'] })
    expect(words(table.doc, 'f1')).toEqual(['table'])
    const joined = apply(CANVAS, [{ op: 'update', id: 'f2', set: { to: [{ node: 'm1', label: 'costs' }] } }]).doc
    const list = await edit('x', ['{"ops":[{"op":"convert","ids":["a"],"into":"list"}]}', 'two nights\n96 in all'], { blocks: ['m1'] }, { doc: joined })
    const [card] = made(joined, list.doc)
    expect(words(list.doc, card!)).toEqual(['li two nights', 'li 96 in all'])
    expect(list.doc.block.get(card!)).toMatchObject({ x: 24_000, y: 20_000, color: 'purple' })
    expect(linksOf(list.doc.block.get('f2'))).toEqual([{ node: card, label: 'costs' }])
    const one = await edit('x', ['{"ops":[{"op":"convert","ids":["a","b"],"into":"list"}]}', 'pack\nleave'], { blocks: ['f1', 'f2'] })
    expect(words(one.doc, 'f1')).toEqual(['li pack', 'li leave'])
    expect(one.doc.block.has('f2')).toBe(false)
  })

  it('a table, a diagram or words put here are cards; a paragraph after one in a card stays in it', async () => {
    const inline = { inlineContent: true }
    const view = { x: 60_000, y: 60_000, w: 20_000, h: 12_000 }
    const out = await edit('x', ['{"ops":[{"op":"insert","at":"here","kind":"table","content":"| a | b |\\n| --- | --- |\\n| 1 | 2 |"},{"op":"insert","at":"here","kind":"diagram","content":"pie\\n  \\"a\\" : 1"},{"op":"insert","at":"here","kind":"text","role":"h1","content":"Title"}]}'], { blocks: [] }, { caps: inline, view })
    const cards = made(CANVAS, out.doc)
    expect(cards.map((id) => out.doc.block.get(id)!.type)).toEqual(['frame', 'diagram', 'frame'])
    expect(words(out.doc, cards[2]!)).toEqual(['h1 Title'])
    const inside = await edit('x', ['{"ops":[{"op":"insert","at":"after","ref":"a","kind":"text","content":"By train"}]}'], { blocks: ['t3'] }, { caps: inline })
    expect(words(inside.doc, 'f2')).toEqual(['p Leave at six', 'p By train'])
  })

  it('a card deleted takes its arrows, a group deleted leaves its cards', async () => {
    const card = await edit('x', ['{"ops":[{"op":"delete","ids":["a"]}]}'], { blocks: ['f2'] })
    expect(card.doc.block.has('f2') || card.doc.block.has('t3')).toBe(false)
    expect(linksOf(card.doc.block.get('g1'))).toEqual([])
    const held = heldBy(CANVAS, CANVAS.block.get('g1') as AreaBlock)
    const group = await edit('x', ['{"ops":[{"op":"delete","ids":["a"]}]}'], { blocks: ['g1'] })
    expect(group.doc.block.has('g1')).toBe(false)
    expect(held.every((id) => group.doc.block.has(id))).toBe(true)
  })

  it('refuses what a canvas does not do, in words', async () => {
    for (const [reply, why] of [
      ['{"ops":[{"op":"move","id":"a","at":"after","ref":"b"}]}', /lies on the canvas where the person put it/u],
      ['{"ops":[{"op":"style","ids":["b"],"set":[{"size":"l"}]}]}', /is a formula: style changes only its color/u],
      ['{"ops":[{"op":"link","from":"a","to":"a"}]}', /does not point to itself/u],
    ] as const) {
      const out = await edit('x', [reply, reply], { blocks: ['f2', 'm1'] })
      expect([out.log.result, out.error]).toEqual(['failed', expect.stringMatching(why)])
    }
  })
})

describe('what code does on a canvas with no model', () => {
  const none: Model = { ...scripted([]), complete: () => Promise.reject(new Error('no model is asked')) }
  const instant = async (instruction: string, selection: Selection, view?: { x: number; y: number; w: number; h: number }): Promise<Doc> => {
    const out = await runEdit({ doc: CANVAS, selection, instruction, model: none, ...(view ? { view } : {}) })
    expect([out.tier, out.log.result]).toEqual([0, 'applied'])
    validateDoc(out.doc)
    return out.doc
  }

  it('colours what is chosen, and makes a card’s words bold', async () => {
    expect((await instant('make this card green', { blocks: ['f2'] })).block.get('f2')).toMatchObject({ color: 'green' })
    expect((await instant('make these purple', { blocks: ['g1', 'e1'] })).block.get('e1')).toMatchObject({ color: 'purple' })
    expect((await instant('bold', { blocks: ['f2'] })).block.get('t3')).toMatchObject({ md: '**Leave at six**' })
  })

  it('joins two cards named in words, from a card’s own words too', async () => {
    const view = { x: -1000, y: -2000, w: 40_000, h: 30_000 }
    const doc = await instant('link this to hotel notes', { blocks: ['t3'] }, view)
    expect(linksOf(doc.block.get('f2'))).toEqual([{ node: 'e1' }])
    const named = await instant('connect leave at six to the note hotel', { blocks: [] }, view)
    expect(linksOf(named.block.get('f2')).map((link) => link.node)).toContain('e1')
  })

  it('adds an empty card after one, joined, and says so before', async () => {
    expect(instantPreview({ doc: CANVAS, selection: { blocks: ['f2'] }, instruction: 'add a card after this' })?.summary).toBe('new card')
    const doc = await instant('add a card after this', { blocks: ['f2'] })
    const [card] = made(CANVAS, doc)
    expect(words(doc, card!)).toEqual(['p '])
    expect(linksOf(doc.block.get('f2')).map((link) => link.node)).toEqual([card])
  })

  it('takes a group away and leaves what it holds, and leaves a shape to the model', async () => {
    const doc = await instant('delete this group', { blocks: ['g1'] })
    expect(doc.block.has('f1')).toBe(true)
    expect(instantPreview({ doc: CANVAS, selection: { blocks: ['f2'] }, instruction: 'make this a diamond' })).toBeUndefined()
    expect(instantPreview({ doc: BOARD, selection: { blocks: ['n2'] }, instruction: 'make this a diamond' })?.summary).toBe('diamond')
  })
})

describe('an edit by ids on a canvas', () => {
  it('names a card whole: its colour, its words, an arrow, a card after it, a card at the end of another', () => {
    const out = editById({
      doc: CANVAS,
      baseRev: CANVAS.rev,
      ops: [
        { op: 'style', ids: ['f2'], set: [{ color: '#12ab34' }] },
        { op: 'rewrite', id: 'f2', content: '# Leaving\n\nAt six' },
        { op: 'link', from: 'f2', to: 'e1', label: 'then' },
        { op: 'insert', at: 'after', ref: 'e1', kind: 'card', content: 'Room 12' },
        { op: 'insert', at: 'here', ref: 'f1', kind: 'text', content: 'More' },
        { op: 'insert', at: 'here', kind: 'flowchart', content: 'flowchart TD\n  A[One] --> B[Two]' },
      ],
    })
    const doc = out.result!.doc
    validateDoc(doc)
    expect([doc.block.get('f2'), words(doc, 'f2')]).toEqual([expect.objectContaining({ color: '#12ab34', to: [{ node: 'e1', label: 'then' }] }), ['h1 Leaving', 'p At six']])
    expect(linksOf(doc.block.get('e1')).map((link) => says(doc, link.node))).toEqual(['Room 12'])
    expect(words(doc, 'f1').at(-1)).toBe('p More')
    expect(made(CANVAS, doc).map((id) => says(doc, id)).sort()).toEqual(['One', 'Room 12', 'Two'])
  })

  it('refuses a text column on a note of pages, and a card there', () => {
    const frame = PHYSICS.block.list().find((block) => block.type === 'frame')!
    expect(() => editById({ doc: PHYSICS, baseRev: PHYSICS.rev, ops: [{ op: 'delete', ids: [frame.id] }] })).toThrow(/text column/u)
    expect(() => editById({ doc: PHYSICS, baseRev: PHYSICS.rev, ops: [{ op: 'insert', at: 'here', kind: 'card', content: 'x' }] })).toThrow(/go on a board/u)
  })
})

describe('an answer put on a canvas', () => {
  let n = 0
  const fresh = (): string => `new${n++}`
  it('is one card with all its words, joined to the card chosen, or in the room given', () => {
    const answer = '# Kyoto\n\nTemples:\n\n- Kinkaku-ji\n- Ryoan-ji\n\n| Day | Where |\n| --- | --- |\n| 1 | East |'
    const doc = apply(CANVAS, answerOps(CANVAS, { blocks: ['f2'] }, answer, fresh)).doc
    const [card] = made(CANVAS, doc)
    expect(words(doc, card!)).toEqual(['h1 Kyoto', 'p Temples:', 'li Kinkaku-ji', 'li Ryoan-ji', 'table'])
    expect(linksOf(doc.block.get('f2')).map((link) => link.node)).toEqual([card])
    const empty = createDoc({ canvas: true })
    const put = apply(empty, answerOps(empty, { blocks: [], here: { page: empty.pages[0]!, x: 1000, y: 1000, w: 12_000, h: 6000 } }, 'Just this', fresh)).doc
    expect(made(empty, put).map((id) => says(put, id))).toEqual(['Just this'])
  })

  it('a flowchart is a map of cards, another diagram a card of its own, and in a card’s words it follows them', () => {
    const map = apply(CANVAS, answerOps(CANVAS, { blocks: ['f2'] }, '```mermaid\nflowchart TD\n  A[One] --> B[Two]\n```', fresh)).doc
    expect(made(CANVAS, map).map((id) => says(map, id))).toEqual(['One', 'Two'])
    const pie = apply(CANVAS, answerOps(CANVAS, { blocks: ['f2'] }, '```mermaid\npie\n  "a" : 1\n```', fresh)).doc
    expect(made(CANVAS, pie).map((id) => pie.block.get(id)!.type)).toEqual(['diagram'])
    const inside = apply(CANVAS, answerOps(CANVAS, { blocks: ['t3'] }, 'By train', fresh)).doc
    expect(words(inside, 'f2')).toEqual(['p Leave at six', 'p By train'])
  })
})
