// The app's own AI on a board (protocol v1.2), with a scripted model standing in for a real one: what the model is
// told and shown, and what its replies make. What is chosen comes with the steps linked to it, or with nothing chosen
// the steps in view, never more than BOARD_SHOWN, so a request reads the same on a board of 50 steps or 50,000. A
// whole flowchart goes where the person is looking; steps added after one keep their order; a link points where the
// reply says, with its words. On a note of pages, nothing of it is there. And what code does on a board with no model
// at all: a shape, a colour, a step taken away, a link between steps named in words, a new empty step.
import { describe, expect, it } from 'vitest'
import {
  apply,
  BOARD_SHOWN,
  createDoc,
  instantPreview,
  makeAliases,
  nodeSize,
  parseReply,
  preparePointers,
  RULEBOOK,
  runEdit,
  sameContent,
  systemPrompt,
  tier0,
  userPrompt,
  validateDoc,
  type AiOp,
  type Block,
  type Caps,
  type CompleteRequest,
  type Doc,
  type Link,
  type Model,
  type NodeBlock,
  type Op,
  type Scope,
} from '../../src/index.js'
import { BOARD, PHYSICS } from '../fixtures/index.js'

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

const node = (doc: Doc, id: string): NodeBlock => doc.block.get(id) as NodeBlock
/** The steps an edit made, in the order they were made. */
const added = (before: Doc, after: Doc): NodeBlock[] => after.block.list().filter((block): block is NodeBlock => block.type === 'node' && before.block.get(block.id) === undefined)
const byWords = (steps: readonly NodeBlock[], md: string): NodeBlock => steps.find((step) => step.md === md)!
/** The words of what the model was told (its system message) and asked (its user message) in call `n`. */
const told = (model: { asked: CompleteRequest[] }, n: number): string => model.asked[n]!.messages[0]!.content as string
const asked = (model: { asked: CompleteRequest[] }, n: number): string => model.asked[n]!.messages[1]!.content as string

/** One chart running down, `count` steps long, each linked to the next. */
function chain(count: number): Doc {
  const doc = createDoc({ board: true })
  const page = doc.pages[0]!
  const ops: Op[] = []
  for (let i = 0; i < count; i++) {
    const md = `Step ${i}`
    const size = nodeSize('box', md)
    ops.push({ op: 'add', block: { id: `n${i}`, r: 0, type: 'node', page, x: 0, y: i * 3600, w: size.w, h: size.h, shape: 'box', md, ...(i + 1 < count ? { to: [{ node: `n${i + 1}` }] as Link[] } : {}) } as Block })
  }
  return apply(doc, ops).doc
}

/** The fastest of five runs: a slow run or two, on a busy computer, decides nothing. */
function timed(run: () => void): number {
  let fastest = Infinity
  for (let i = 0; i < 5; i++) {
    const before = performance.now()
    run()
    fastest = Math.min(fastest, performance.now() - before)
  }
  return fastest
}

describe('what the model is told on a board', () => {
  const options = { set: 'full', shape: 'list', maxOps: 8 } as const

  it('the prefix adds the board’s rules, its operations and examples, and keeps every line a note of pages has', () => {
    const pages = systemPrompt(options)
    const board = systemPrompt({ ...options, board: true })
    expect(board).toContain(RULEBOOK.topics.board)
    expect(board).toMatch(/^- link: point a SELECTED step \("from"\)/mu)
    expect(board).toContain('ASK make this a decision → {"ops":[{"op":"style","ids":["a"],"set":[{"shape":"diamond"}]}]}')
    // The lines of a note of pages, all there, in their order.
    const lines = board.split('\n')
    let at = 0
    for (const line of pages.split('\n')) {
      at = lines.indexOf(line, at)
      expect(at, line).toBeGreaterThanOrEqual(0)
      at++
    }
    // And none of the board's on a note of pages.
    expect(pages).not.toContain(RULEBOOK.topics.board)
    expect(pages).not.toMatch(/"kind":"(?:step|flowchart)"|^- link:/mu)
    expect(systemPrompt({ ...options, board: true })).toBe(board)
  })

  it('a model that writes content in its reply is told how to write a flowchart and steps, and shown them written', () => {
    const inline = systemPrompt({ ...options, inline: true, board: true })
    expect(inline).toContain(RULEBOOK.topics.flowchart)
    expect(inline).toContain('"content":"Review\\nPublish"')
    expect(systemPrompt({ ...options, board: true })).not.toContain(RULEBOOK.topics.flowchart)
    expect(systemPrompt({ ...options, shape: 'flat', board: true })).toContain('{"op":"style","ids":["a"],"shape":"diamond"}')
  })

  it('every example of a board is a reply the board’s schema takes', () => {
    const scope: Scope = { set: 'full', selected: ['a'], refs: ['a', 'b', 'c'], here: true, maxOps: 8, inline: true, shape: 'list', board: true }
    const examples = systemPrompt({ ...options, inline: true, board: true })
      .split('\n')
      .filter((line) => line.startsWith('ASK '))
      .map((line) => line.slice(line.indexOf('→ ') + 2))
    expect(examples.length).toBeGreaterThan(7)
    for (const reply of examples.filter((reply) => /step|flowchart|link|shape/u.test(reply))) expect(() => parseReply(reply, scope), reply).not.toThrow()
  })
})

describe('what the model is shown of a board', () => {
  it('what is chosen, then the steps linked to it, nearest first, each with the steps it links to', () => {
    const selection = { blocks: ['n2'] }
    const aliases = makeAliases(BOARD, selection)
    expect(aliases.selected).toEqual([{ alias: 'a', id: 'n2' }])
    // Out first, then in: Passed? (it links to), Start (links to it), then Publish, two links away.
    expect(aliases.near.map((near) => near.id)).toEqual(['n3', 'n1', 'n4'])
    expect(userPrompt({ doc: BOARD, selection, aliases, instruction: 'add review after this' })).toBe(
      ['BOARD 6 blocks', 'SELECTED', 'a box Write the **draft** → b', 'HERE: where the person is looking on the board', 'NEAR', 'b diamond Passed? → d "yes", a "no"', 'c pill Start → a', 'd pill Publish', 'ASK', 'add review after this'].join('\n'),
    )
  })

  it('with nothing chosen, the steps in view, the nearest its middle first, and a link to a step not shown counted', () => {
    // Below Write the draft (which ends at 4,200), round Passed? and Publish.
    const view = { x: -2000, y: 4500, w: 8000, h: 7000 }
    const aliases = makeAliases(BOARD, { blocks: [] }, view)
    expect(aliases.selected).toEqual([])
    expect(aliases.near.map((near) => near.id)).toEqual(['n3', 'n4'])
    expect(userPrompt({ doc: BOARD, selection: { blocks: [] }, aliases, instruction: 'a flowchart of making tea' })).toBe(
      ['BOARD 6 blocks', 'HERE: where the person is looking on the board', 'NEAR', 'a diamond Passed? → b "yes", 1 not shown', 'b pill Publish', 'ASK', 'a flowchart of making tea'].join('\n'),
    )
    // With no view (a request from outside the board's screen), the board's size alone.
    expect(makeAliases(BOARD, { blocks: [] }).near).toEqual([])
    expect(userPrompt({ doc: createDoc({ board: true }), selection: { blocks: [] }, aliases: makeAliases(createDoc({ board: true }), { blocks: [] }), instruction: 'x' })).toMatch(/^BOARD empty\n/u)
  })

  it('a text column chosen on a board stands for its words', () => {
    expect(makeAliases(BOARD, { blocks: ['f1'] }).selected).toEqual([{ alias: 'a', id: 't1' }])
    expect(makeAliases(BOARD, { blocks: ['f1', 'n1'] }).selected.map((s) => s.id)).toEqual(['n1', 't1'])
  })

  it(`never more than ${BOARD_SHOWN} steps: the same request reads the same, and as quickly, on 100 steps or 50,000`, () => {
    const [small, big] = [chain(100), chain(50_000)]
    // As the board's screen does in a quiet moment, before any request.
    for (const doc of [small, big]) preparePointers(doc.block)
    const read = (doc: Doc, id: string): string => userPrompt({ doc, selection: { blocks: [id] }, aliases: makeAliases(doc, { blocks: [id] }), instruction: 'add a check after this' })
    const [few, many] = [read(small, 'n50'), read(big, 'n25000')]
    expect(makeAliases(big, { blocks: ['n25000'] }).near).toHaveLength(BOARD_SHOWN - 1)
    expect(many.split('\n')).toHaveLength(few.split('\n').length)
    expect(many.length).toBeLessThan(few.length * 1.2)
    timed(() => read(small, 'n50'))
    expect(timed(() => read(big, 'n25000'))).toBeLessThan(10 * Math.max(1, timed(() => read(small, 'n50'))))
  })
})

describe('what its replies make on a board', () => {
  it('a whole flowchart where the person is looking, its Mermaid written in a second call, one undo step', async () => {
    const mermaid = 'flowchart TD\n  A([Start]) --> B[Boil the water]\n  B --> C{Milk?}\n  C -->|yes| D[Add the milk]\n  C -->|no| E([Pour])\n  D --> E'
    const model = scripted(['{"ops":[{"op":"insert","at":"here","kind":"flowchart"}]}', mermaid])
    const view = { x: 40_000, y: 0, w: 20_000, h: 12_000 }
    const out = await runEdit({ doc: BOARD, selection: { blocks: [] }, instruction: 'a flowchart of making tea', model, view })
    expect(out).toMatchObject({ tier: 1, calls: 2, log: { result: 'applied' } })
    // The board's operations were offered, and the board's part told; the flowchart's own rules for its Mermaid.
    expect(JSON.stringify(model.asked[0]!.schema)).toMatch(/"flowchart"/u)
    expect(told(model, 0)).toContain(RULEBOOK.topics.board)
    expect(told(model, 1)).toBe(RULEBOOK.topics.flowchart)
    const made = added(BOARD, out.doc)
    expect(made.map((step) => step.md).sort()).toEqual(['Add the milk', 'Boil the water', 'Milk?', 'Pour', 'Start'])
    expect(byWords(made, 'Milk?')).toMatchObject({ shape: 'diamond', to: [{ node: byWords(made, 'Add the milk').id, label: 'yes' }, { node: byWords(made, 'Pour').id, label: 'no' }] })
    // In the middle of the view, where nothing else is.
    const left = Math.min(...made.map((step) => step.x))
    const right = Math.max(...made.map((step) => step.x + step.w))
    const top = Math.min(...made.map((step) => step.y))
    const bottom = Math.max(...made.map((step) => step.y + step.h))
    expect(Math.abs((left + right) / 2 - 50_000)).toBeLessThan(10)
    expect(Math.abs((top + bottom) / 2 - 6000)).toBeLessThan(10)
    validateDoc(out.doc)
    expect(sameContent(apply(out.doc, out.inverse).doc, BOARD)).toBe(true)
  })

  it('in one call, from a model that writes the content in its reply', async () => {
    const model = scripted(['{"ops":[{"op":"insert","at":"here","kind":"flowchart","content":"flowchart LR\\n  A[Plan] --> B[Do]"}]}'], { inlineContent: true })
    const out = await runEdit({ doc: BOARD, selection: { blocks: [] }, instruction: 'a flowchart of planning before doing', model })
    expect(out.calls).toBe(1)
    const made = added(BOARD, out.doc)
    expect(byWords(made, 'Plan').to).toEqual([{ node: byWords(made, 'Do').id }])
  })

  it('steps after the chosen step, one a line, in their order; the steps after it move along', async () => {
    const model = scripted(['{"ops":[{"op":"insert","at":"after","ref":"a","kind":"step"}]}', '- Review\n- Publish'])
    const out = await runEdit({ doc: BOARD, selection: { blocks: ['n2'] }, instruction: 'add review and publish after this', model })
    expect(told(model, 1)).toMatch(/one step per line/u)
    expect(asked(model, 1)).toMatch(/^NEXT TO: box Write the \*\*draft\*\*\nASK\n/u)
    const made = added(BOARD, out.doc)
    const [review, publish] = [byWords(made, 'Review'), byWords(made, 'Publish')]
    expect(node(out.doc, 'n2').to).toEqual([{ node: review.id }])
    expect(review.to).toEqual([{ node: publish.id }])
    expect(publish.to).toEqual([{ node: 'n3' }])
    expect(node(out.doc, 'n3').y).toBeGreaterThan(node(BOARD, 'n3').y)
    expect(sameContent(apply(out.doc, out.inverse).doc, BOARD)).toBe(true)

    // The same, sent as two steps after the same one: each after the step before it.
    const two = scripted(['{"ops":[{"op":"insert","at":"after","ref":"a","kind":"step","content":"Review"},{"op":"insert","at":"after","ref":"a","kind":"step","content":"Publish"}]}'], { inlineContent: true })
    const again = await runEdit({ doc: BOARD, selection: { blocks: ['n2'] }, instruction: 'add review and publish after this', model: two })
    const both = added(BOARD, again.doc)
    expect(node(again.doc, 'n2').to).toEqual([{ node: byWords(both, 'Review').id }])
    expect(byWords(both, 'Review').to).toEqual([{ node: byWords(both, 'Publish').id }])
  })

  it('a link from the chosen step to a step linked to it, with its words, logged by the steps’ own ids', async () => {
    // From Publish: Passed? links to it (b), Write the draft to that (c), Start to that (d).
    const model = scripted(['{"ops":[{"op":"link","from":"a","to":"d","label":"next post"}]}'])
    const out = await runEdit({ doc: BOARD, selection: { blocks: ['n4'] }, instruction: 'from here, go back to the start for the next post', model })
    expect(asked(model, 0)).toContain('d pill Start → c')
    expect(node(out.doc, 'n4').to).toEqual([{ node: 'n1', label: 'next post' }])
    expect(out.log.ops).toEqual([{ op: 'link', from: 'n4', to: 'n1', label: 'next post' }])
  })

  it('a step made a decision, by its shape', async () => {
    const model = scripted(['{"ops":[{"op":"style","ids":["a"],"set":[{"shape":"diamond"}]}]}'])
    const out = await runEdit({ doc: BOARD, selection: { blocks: ['n2'] }, instruction: 'make this a decision', model })
    expect(node(out.doc, 'n2')).toMatchObject({ shape: 'diamond', md: 'Write the **draft**', to: [{ node: 'n3' }] })
  })

  it('a flowchart the board cannot read is written once more, told why; one it reads, whatever Mermaid’s drawing says', async () => {
    const drawing = { mermaid: async (): Promise<string> => 'Mermaid would not draw it.' }
    const model = scripted(['{"ops":[{"op":"insert","at":"here","kind":"flowchart"}]}', 'sequenceDiagram\n  A->>B: hello', 'flowchart TD\n  A[Plan] --> B[Do]'])
    const out = await runEdit({ doc: BOARD, selection: { blocks: [] }, instruction: 'a flowchart of plan and do', model, checks: drawing })
    expect(out).toMatchObject({ calls: 3, retries: 1, log: { result: 'applied' } })
    expect(asked(model, 2)).toMatch(/refused: A board draws a flowchart, not a sequenceDiagram/u)
    expect(added(BOARD, out.doc).map((step) => step.md).sort()).toEqual(['Do', 'Plan'])
  })

  it('on a note of pages, nothing of a board is told or offered', async () => {
    const model = scripted(['{"ops":[{"op":"style","ids":["a"],"set":[{"color":"red"}]}]}'])
    await runEdit({ doc: PHYSICS, selection: { blocks: ['t1'] }, instruction: 'make the heading stand out', model })
    expect(told(model, 0)).not.toContain(RULEBOOK.topics.board)
    expect(JSON.stringify(model.asked[0]!.schema)).not.toMatch(/"flowchart"|"const":"link"/u)
    expect(asked(model, 0)).not.toMatch(/BOARD|HERE/u)
  })
})

describe('what code does on a board with no model', () => {
  /** The whole fixture board in view. */
  const all = { x: -5000, y: -2000, w: 30_000, h: 14_000 }
  /** A request code must do alone: the model is never asked. */
  const alone = async (doc: Doc, chosen: string[], instruction: string, view?: typeof all): Promise<Awaited<ReturnType<typeof runEdit>>> => {
    const model = scripted([])
    const out = await runEdit({ doc, selection: { blocks: chosen }, instruction, model, ...(view ? { view } : {}) })
    expect(model.asked, instruction).toHaveLength(0)
    expect(out, instruction).toMatchObject({ tier: 0, calls: 0, log: { result: 'applied' } })
    validateDoc(out.doc)
    expect(sameContent(apply(out.doc, out.inverse).doc, doc), instruction).toBe(true)
    return out
  }
  const said = (chosen: string[], instruction: string, view?: typeof all): string | undefined => instantPreview({ doc: BOARD, selection: { blocks: chosen }, instruction, ...(view ? { view } : {}) })?.summary

  it('a step’s shape and colour, the words of a flowchart’s shapes read as shapes, a typo forgiven', async () => {
    expect(node((await alone(BOARD, ['n2'], 'make it a diamond')).doc, 'n2')).toMatchObject({ shape: 'diamond', md: 'Write the **draft**', to: [{ node: 'n3' }] })
    expect(node((await alone(BOARD, ['n2'], 'make this step a decision')).doc, 'n2').shape).toBe('diamond')
    expect(node((await alone(BOARD, ['n2'], 'make it a diamnod')).doc, 'n2').shape).toBe('diamond')
    expect(node((await alone(BOARD, ['n2'], 'turn it into a database')).doc, 'n2').shape).toBe('cylinder')
    expect(node((await alone(BOARD, ['n2'], 'make it green')).doc, 'n2').color).toBe('green')
    expect(node((await alone(BOARD, ['n2'], 'make it a red circle')).doc, 'n2')).toMatchObject({ shape: 'circle', color: 'red' })
    const both = await alone(BOARD, ['n1', 'n2'], 'make these boxes pills')
    expect([node(both.doc, 'n1').shape, node(both.doc, 'n2').shape]).toEqual(['pill', 'pill'])
    const ends = await alone(BOARD, ['n1', 'n4'], 'turn them into boxes')
    expect([node(ends.doc, 'n1').shape, node(ends.doc, 'n4').shape]).toEqual(['box', 'box'])
    expect(said(['n2'], 'make it a green diamond')).toBe('diamond, green')
  })

  it('a step taken away: the step that led into it leads on to where it led, and a decision leaves a gap', async () => {
    const out = await alone(BOARD, ['n2'], 'delete this step')
    expect(out.doc.block.get('n2')).toBeUndefined()
    expect(node(out.doc, 'n1').to).toEqual([{ node: 'n3' }])
    // The decision's way back to it would lead the decision to itself: it goes.
    expect(node(out.doc, 'n3').to).toEqual([{ node: 'n4', label: 'yes' }])
    expect(said(['n2'], 'remove this box')).toBe('delete')
    // The decision led two ways, so which way to join is not clear: the link to it goes with it.
    expect(node((await alone(BOARD, ['n3'], 'delete this step')).doc, 'n2').to).toBeUndefined()
  })

  it('a link from the chosen step to a step named in words, or between the two chosen', async () => {
    // Start is linked to Publish through the chart, so it is among the steps shown.
    const back = await alone(BOARD, ['n4'], 'link this to Start')
    expect(node(back.doc, 'n4').to).toEqual([{ node: 'n1' }])
    expect(back.log.ops).toEqual([{ op: 'link', from: 'n4', to: 'n1' }])
    expect(node((await alone(BOARD, ['n4'], 'please connect it to the decision.')).doc, 'n4').to).toEqual([{ node: 'n3' }])
    expect(node((await alone(BOARD, ['n4'], 'link to write the draft')).doc, 'n4').to).toEqual([{ node: 'n2' }])
    // The two chosen: the first in reading order to the second.
    expect(node((await alone(BOARD, ['n4', 'n1'], 'link these')).doc, 'n1').to).toEqual([{ node: 'n2' }, { node: 'n4' }])
    expect(node((await alone(BOARD, ['n1', 'n4'], 'add an arrow from Publish to Start')).doc, 'n4').to).toEqual([{ node: 'n1' }])
    expect(said(['n4'], 'link this to Start')).toBe('link')
  })

  it('with nothing chosen, the steps a link names are chosen, among the steps in view', async () => {
    const out = await alone(BOARD, [], 'connect Publish to Start', all)
    expect(node(out.doc, 'n4').to).toEqual([{ node: 'n1' }])
    expect(out.log.targets.sort()).toEqual(['n1', 'n4'])
    // Or among the steps linked to what is chosen, wherever the person is looking.
    expect(node((await alone(BOARD, ['n2'], 'link Publish to Start')).doc, 'n4').to).toEqual([{ node: 'n1' }])
    // A step of another chart, not linked to what is chosen, named while in view.
    const page = BOARD.pages[0]!
    const other = apply(BOARD, [{ op: 'add', block: { id: 'x1', r: 0, type: 'node', page, x: 20_000, y: 0, ...nodeSize('box', 'Archive'), shape: 'box', md: 'Archive' } as Block }]).doc
    expect(node((await alone(other, ['n4'], 'link this to Archive', all)).doc, 'n4').to).toEqual([{ node: 'x1' }])
  })

  it('a new empty step after or before a step, ready for its words, as Tab makes one', async () => {
    const after = await alone(BOARD, ['n2'], 'add a step after this')
    const [made] = added(BOARD, after.doc)
    expect(made).toMatchObject({ md: '', shape: 'box', to: [{ node: 'n3' }] })
    expect(node(after.doc, 'n2').to).toEqual([{ node: made!.id }])
    expect(added(BOARD, (await alone(BOARD, ['n2'], 'add a decision below it')).doc)[0]!.shape).toBe('diamond')
    // Before a step named in words, nothing chosen.
    const before = await alone(BOARD, [], 'insert a step before Publish', all)
    expect(added(BOARD, before.doc)[0]!.to).toEqual([{ node: 'n4' }])
    expect(said(['n2'], 'add a decision after this')).toBe('new diamond')
  })

  it('with nothing chosen, a new step where the person is looking', async () => {
    const view = { x: 40_000, y: 0, w: 20_000, h: 12_000 }
    const [made] = added(BOARD, (await alone(BOARD, [], 'add a step', view)).doc)
    expect(Math.abs(made!.x + made!.w / 2 - 50_000)).toBeLessThan(10)
    expect(Math.abs(made!.y + made!.h / 2 - 6000)).toBeLessThan(10)
  })

  it('what it cannot be sure of goes to the model', () => {
    // A pointing word that does not fit what is chosen, a shape on words, a step two words fit, "this" with two chosen.
    expect(said(['n2'], 'make this decision green')).toBeUndefined()
    expect(said(['t1'], 'make it a diamond')).toBeUndefined()
    expect(said(['n2'], 'link this to the pill')).toBeUndefined()
    expect(said(['n1', 'n2'], 'link this to Publish')).toBeUndefined()
    expect(said(['n1', 'n2'], 'add a step after this')).toBeUndefined()
    // "These" with more than two chosen: which two to link is the model's.
    expect(said(['n1', 'n3', 'n4'], 'link these')).toBeUndefined()
    expect(said(['n1', 'n4', 't1'], 'link these')).toBeUndefined()
    // A step that is neither chosen, linked, nor in view; a step moved up or down, which code never does on a board.
    expect(said(['n4'], 'link this to Archive')).toBeUndefined()
    expect(said(['n2'], 'move it down')).toBeUndefined()
    // On a note of pages, a board's words mean nothing to code.
    expect(instantPreview({ doc: PHYSICS, selection: { blocks: ['t1'] }, instruction: 'add a step after this' })).toBeUndefined()
    expect(instantPreview({ doc: PHYSICS, selection: { blocks: ['t1'] }, instruction: 'make it a diamond' })).toBeUndefined()
  })

  it('tier 0 itself reads no move, no shape on words and no link from a step not chosen: the router asks it which parts of a request are code’s', () => {
    const reads = (chosen: string[], instruction: string): AiOp[] | undefined => tier0(instruction, { doc: BOARD, selection: { blocks: chosen }, aliases: makeAliases(BOARD, { blocks: chosen }) })
    expect(reads(['n2'], 'make it a diamond')).toEqual([{ op: 'style', ids: ['a'], shape: 'diamond' }])
    expect(reads(['n2'], 'move it down')).toBeUndefined()
    expect(reads(['t1'], 'make it a diamond')).toBeUndefined()
    // Start and the decision are linked to the chosen step, so shown; a request chooses the steps it names first.
    expect(reads(['n2'], 'link Start to the decision')).toBeUndefined()
  })

  it('words that split two ways into steps that both exist are the model’s; one way, code’s', () => {
    const page = BOARD.pages[0]!
    const step = (id: string, md: string, x: number): Block => ({ id, r: 0, type: 'node', page, x, y: 20_000, ...nodeSize('box', md), shape: 'box', md }) as Block
    const doc = apply(BOARD, ['Go to bed', 'Wake up', 'A to B', 'C', 'A', 'B to C'].map((md, i): Op => ({ op: 'add', block: step(`s${i}`, md, i * 6000) }))).doc
    const view = { x: -5000, y: 15_000, w: 50_000, h: 12_000 }
    const read = (instruction: string): string | undefined => instantPreview({ doc, selection: { blocks: [] }, instruction, view })?.summary
    expect(read('link Go to bed to Wake up')).toBe('link')
    expect(read('link A to B to C')).toBeUndefined()
  })
})
