// The steps of a board a request names in words, and the words it gives, read by code with no model: a step named by
// its whole words is the one the request is about; one named beside "this" is shown to the model and never changed; the
// words a new step or an arrow is asked with are used as they are. What is not plain is left to the model.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { apply, chooseByKind, compileNote, createDoc, idTaken, instantEdit, instantPreview, linksOf, makeAliases, parseInline, plainText, runEdit, validateDoc, type Block, type Caps, type CompleteRequest, type Doc, type Model, type NodeBlock, type Op, type Selection } from '../../src/index.js'
import { CANVAS } from '../fixtures/index.js'

const VIEW = { x: -20_000, y: -20_000, w: 120_000, h: 120_000 }

function drawn(words: string): Doc {
  const doc = createDoc({ board: true })
  const compiled = compileNote(doc, 'board.draw', { words } as never, { page: 1, taken: (id: string) => idTaken(doc, id), near: { x: 20_000, y: 20_000 } } as never)
  return apply(doc, compiled.ops as Op[]).doc
}
const POST = drawn('flowchart TD\n  A(Idea for a post) --> B[Write a draft]\n  B --> C[Edit the text]\n  C --> D{Passed?}\n  D -->|yes| E[Publish]\n  D -->|no| B\n  E --> F(Tell the readers)\n  G[Test]')

/** A model that answers with the given replies in turn, and records what it was asked. */
function scripted(replies: string[], caps: Partial<Caps> = {}): Model & { asked: CompleteRequest[] } {
  const asked: CompleteRequest[] = []
  return {
    name: 'scripted',
    caps: { jsonSchema: true, inlineContent: false, vision: false, opSet: 'full', ...caps },
    asked,
    complete(request) {
      asked.push(request)
      const text = replies.shift()
      return text === undefined ? Promise.reject(new Error('the model was asked')) : Promise.resolve({ text, tokensIn: 1, tokensOut: 1, ms: 1 })
    },
  }
}
const nodes = (doc: Doc): NodeBlock[] => doc.block.list().filter((block): block is NodeBlock => block.type === 'node')
const step = (doc: Doc, words: string): NodeBlock => nodes(doc).find((node) => node.md === words)!
const fresh = (before: Doc, after: Doc): NodeBlock[] => nodes(after).filter((node) => !before.block.has(node.id))
const pick = (doc: Doc, ...words: string[]): Selection => ({ blocks: words.map((each) => step(doc, each).id) })
/** The board after a request, with no model there to ask. */
async function instant(doc: Doc, instruction: string, selection: Selection = { blocks: [] }): Promise<Doc> {
  const out = await runEdit({ doc, selection, instruction, model: scripted([]), view: VIEW })
  expect(out.tier).toBe(0)
  validateDoc(out.doc)
  return out.doc
}
/** What a model is asked, and what comes of its reply. */
async function modelled(doc: Doc, instruction: string, replies: string[], selection: Selection = { blocks: [] }) {
  const model = scripted(replies)
  const out = await runEdit({ doc, selection, instruction, model, view: VIEW })
  return { out, prompt: model.asked[0]!.messages[1]!.content as string, model }
}
const block = (prompt: string, head: string): string => new RegExp(`^${head}\\n((?:[a-z]+ .*\\n)+)`, 'mu').exec(prompt)?.[1] ?? ''

describe('a step named by its whole words', () => {
  it('is the one a request changes, with no model where the rest is plain', async () => {
    expect(nodes(await instant(POST, 'take out the step Edit the text')).map((node) => node.md)).not.toContain('Edit the text')
    expect(step(await instant(POST, 'make Publish green'), 'Publish').color).toBe('green')
    expect(step(await instant(POST, 'make "write a draft" red'), 'Write a draft').color).toBe('red')
    expect(step(await instant(POST, 'make the decision red'), 'Passed?').color).toBe('red')
    expect(step(await instant(POST, 'delete the test step'), 'Test')).toBeUndefined()
  })

  it('is the only one changed, whatever else is chosen', async () => {
    const red = await instant(POST, 'make Publish red', pick(POST, 'Passed?'))
    expect([step(red, 'Publish').color, step(red, 'Passed?').color]).toEqual(['red', step(POST, 'Passed?').color])
    const gone = await instant(POST, 'delete Publish', pick(POST, 'Passed?'))
    expect([step(gone, 'Publish'), step(gone, 'Passed?')?.md]).toEqual([undefined, 'Passed?'])
  })

  it('is left alone by code when it is named as a place, as what to keep, or with more than code reads', () => {
    const plainly = (instruction: string, ...chosen: string[]): string | undefined => instantPreview({ doc: POST, selection: pick(POST, ...chosen), instruction, view: VIEW })?.summary
    for (const said of [
      'delete all steps after Publish', 'delete everything but Publish', "don't delete Publish", 'delete Test, not Publish', 'make steps other than Publish red', 'make every step except Publish green',
      'make the step before Publish red', 'remove the step after Publish', 'delete the word Publish', 'remove the label from Publish', 'make the arrow to Publish red', 'delete steps like Publish',
      'delete the arrow from Test to Publish', 'remove the arrow to Publish', 'move Publish after Test', 'delete the arrow between Publish, Test and Passed?',
    ]) expect(plainly(said), said).toBeUndefined()
    for (const said of ['delete it and Publish', 'make Publish and Test red', 'make the next step red', 'make the other steps red', 'make the arrow red', 'delete all the arrows', 'remove the arrow from this', 'delete the link to Test', 'make it like Publish', 'say that Publish comes next', 'name this step', 'call it after Publish']) expect(plainly(said, 'Passed?'), said).toBeUndefined()
  })

  it('has its words changed to those a request gives', async () => {
    expect(step(await instant(POST, 'rename Publish to Put online'), 'Put online').id).toBe(step(POST, 'Publish').id)
    expect(step(await instant(POST, 'call the decision "Ready, or not?"'), 'Ready, or not?').id).toBe(step(POST, 'Passed?').id)
    expect(step(await instant(POST, 'Please call it Is it good?', pick(POST, 'Passed?')), 'Is it good?').to).toEqual(step(POST, 'Passed?').to)
    expect(instantPreview({ doc: POST, selection: pick(POST, 'Test'), instruction: 'rename this step to Try it', view: VIEW })?.summary).toBe('call it “Try it”')
    expect(instantPreview({ doc: POST, selection: pick(POST, 'Test'), instruction: 'rename this to something catchy, with a joke', view: VIEW })).toBeUndefined()
  })

  it('is what the model is given to change, its request as it was asked', async () => {
    const { prompt, out } = await modelled(POST, 'say Write a draft more simply', ['{"ops":[{"op":"rewrite","id":"a"}]}', 'Draft it'])
    expect(block(prompt, 'SELECTED')).toMatch(/^a box Write a draft → /u)
    expect(prompt).toMatch(/ASK\nsay Write a draft more simply$/u)
    expect(step(out.doc, 'Draft it').id).toBe(step(POST, 'Write a draft').id)
  })

  it('is only shown, beside "this": what is chosen alone may change', async () => {
    const { prompt } = await modelled(POST, 'reword this so that it leads on to Test', ['{"ops":[{"op":"none","why":"x"}]}'], pick(POST, 'Publish'))
    expect(block(prompt, 'SELECTED')).toMatch(/^a box Publish/u)
    expect(block(prompt, 'SELECTED').trim().split('\n')).toHaveLength(1)
    // First among what is near, though nothing links to it.
    expect(block(prompt, 'NEAR')).toMatch(/^b box Test\n/u)
  })

  it('may be the end of an arrow taken away, and only of one that is there', async () => {
    const to = (doc: Doc, words: string): string[] => linksOf(step(doc, words)).map((link) => (doc.block.get(link.node) as NodeBlock).md)
    expect(to(await instant(POST, 'remove the arrow from Passed? to Write a draft'), 'Passed?')).toEqual(['Publish'])
    expect(to(await instant(POST, 'delete the link between Edit the text and Write a draft'), 'Write a draft')).toEqual([])
    expect(to(await instant(POST, 'remove the arrow back to Write a draft', pick(POST, 'Passed?')), 'Passed?')).toEqual(['Publish'])
    expect(to(await instant(POST, 'unlink this from Publish', pick(POST, 'Passed?')), 'Passed?')).toEqual(['Write a draft'])
    for (const said of ['delete the arrow between them', 'unlink these', 'remove the link', 'disconnect these two steps']) {
      const after = await instant(POST, said, pick(POST, 'Publish', 'Passed?'))
      expect([to(after, 'Passed?'), nodes(after).length], said).toEqual([['Write a draft'], nodes(POST).length])
    }
    // None between these two: nothing code may take away instead.
    for (const said of ['delete the arrow between them', 'unlink these']) expect(instantPreview({ doc: POST, selection: pick(POST, 'Test', 'Publish'), instruction: said, view: VIEW }), said).toBeUndefined()
  })

  it('of one word may begin a request, when another it names follows', async () => {
    const chosen = async (instruction: string): Promise<string[]> => block((await modelled(POST, instruction, ['{"ops":[{"op":"none","why":"x"}]}'])).prompt, 'SELECTED').split('\n').filter((line) => line !== '').map((line) => line.replace(/^a \w+ |^b \w+ /u, '').replace(/ →.*/u, ''))
    for (const said of ['Test and Write a draft in blue please', 'Test, Write a draft: in blue', 'Test & the step Write a draft in blue']) expect((await chosen(said)).sort(), said).toEqual(['Test', 'Write a draft'])
    // A word that begins what is asked, with no other step after it, may be only a word.
    for (const said of ['Test it in blue', 'Test and paint the walls', 'Test and then a list of steps']) expect(await chosen(said), said).toEqual([])
  })

  it('is not read out of everyday words, a longer name, or two steps alike', async () => {
    const chosen = async (doc: Doc, instruction: string): Promise<string> => block((await modelled(doc, instruction, ['{"ops":[{"op":"none","why":"x"}]}'])).prompt, 'SELECTED')
    expect(await chosen(POST, 'a chart of how to test a bridge')).toBe('')
    expect(await chosen(POST, 'Test the bridge with a chart of ten steps')).toBe('')
    expect(await chosen(POST, 'what is published, testing or editing?')).toBe('')
    const twins = drawn('flowchart TD\n  A[Write] --> B[Write a letter]\n  B --> C[Send it]\n  C --> D[Send it]')
    expect(await chosen(twins, 'say Write a letter in French')).toMatch(/^a box Write a letter.*\n$/u)
    expect(await chosen(twins, 'say Send it in French')).toBe('')
    // Two decisions: "the decision" is neither.
    expect(await chosen(drawn('flowchart TD\n  A{One?} --> B{Two?}'), 'make the decision shorter')).toBe('')
  })

  it('is found whatever signs its words hold, and never in a request that does not hold them', () => {
    const word = fc.constantFrom('A', 'is', 'Send', 'x-ray', '(new)', 'a/b', '1.5', 'c++', '50%', '[ok]', 'why?', 'İstanbul', '“hi”', 'l’eau', '{a}', '$5', '^', '\\d')
    const phrase = fc.array(word, { minLength: 2, maxLength: 4 }).map((words) => words.join(' '))
    fc.assert(
      fc.property(fc.uniqueArray(phrase, { minLength: 1, maxLength: 5 }), fc.array(word, { maxLength: 6 }), fc.nat(4), (steps, more, at) => {
        const board = createDoc({ board: true })
        const doc = apply(board, steps.map((md, i): Op => ({ op: 'add', block: { id: `s${i}`, r: 0, type: 'node', page: board.pages[0]!, x: i * 5000, y: 0, w: 4000, h: 1500, shape: 'box', md } as Block }))).doc
        const said = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/["“”'‘’]/gu, '')
        const words = steps.map((md) => said(plainText(parseInline(md))))
        const chosen = (instruction: string): number[] => chooseByKind(doc, { blocks: [] }, instruction, VIEW).selection.blocks.map((id) => Number(id.slice(1)))
        const mine = at % steps.length
        const request = `say ${more.join(' ')} ${plainText(parseInline(steps[mine]!))} better`
        for (const i of chosen(request)) expect(said(request)).toContain(words[i])
        if (words.every((other, i) => i === mine || (!other.includes(words[mine]!) && !words[mine]!.includes(other)))) expect(chosen(`say ${plainText(parseInline(steps[mine]!))} better`)).toEqual([mine])
      }),
      { numRuns: 300 },
    )
  })

  it('is found in writing with no spaces between words', async () => {
    const doc = drawn('flowchart TD\n  A[写草稿] --> B[发布]')
    const { prompt } = await modelled(doc, '把写草稿翻译成英文', ['{"ops":[{"op":"none","why":"x"}]}'])
    expect(block(prompt, 'SELECTED')).toMatch(/^a box 写草稿/u)
  })

  it('is found on a canvas by a card’s first words, and never makes a note of pages choose anything', async () => {
    const out = await instant(CANVAS, 'make the note Hotel green').catch(() => undefined)
    const { prompt } = await modelled(CANVAS, 'say Leave at six in French', ['{"ops":[{"op":"none","why":"x"}]}'])
    expect(block(prompt, 'SELECTED')).toContain('Leave at six')
    expect(out === undefined || out.block.size === CANVAS.block.size).toBe(true)
  })
})

describe('the words a request gives', () => {
  const made = async (instruction: string, selection?: Selection): Promise<{ words: string[]; from: string[]; to: string[]; shape: string }> => {
    const doc = await instant(POST, instruction, selection)
    const [one, ...more] = fresh(POST, doc)
    expect(more).toEqual([])
    const says = (id: string): string => (doc.block.get(id) as NodeBlock).md
    return { words: [one!.md], from: nodes(doc).filter((node) => linksOf(node).some((link) => link.node === one!.id)).map((node) => node.md), to: linksOf(one!).map((link) => says(link.node)), shape: one!.shape }
  }

  it('are a new step’s, with its letters as they are, beside the step chosen or named', async () => {
    expect(await made('add a step before this called Proofread', pick(POST, 'Edit the text'))).toEqual({ words: ['Proofread'], from: ['Write a draft'], to: ['Edit the text'], shape: 'box' })
    expect(await made('add a step called Celebrate after Tell the readers')).toMatchObject({ words: ['Celebrate'], from: ['Tell the readers'] })
    expect(await made('please add a step called "Edit and check" before Publish.')).toMatchObject({ words: ['Edit and check'], to: ['Publish'] })
    expect(await made('add a decision after this: Is it brown?', pick(POST, 'Tell the readers'))).toMatchObject({ words: ['Is it brown?'], from: ['Tell the readers'], shape: 'diamond' })
    expect(await made('put an end step after this one that says Finished', pick(POST, 'Tell the readers'))).toMatchObject({ words: ['Finished'], shape: 'pill' })
    expect(await made('add a step on its own: Call the printer')).toEqual({ words: ['Call the printer'], from: [], to: [], shape: 'box' })
    // "after" inside the words, when what follows it is no step.
    expect(await made('add a step called Look after the dog', pick(POST, 'Test'))).toMatchObject({ words: ['Look after the dog'], from: ['Test'] })
  })

  it('are an arrow’s', async () => {
    const label = async (instruction: string, from: string, to: string, selection?: Selection): Promise<string | undefined> => {
      const doc = await instant(POST, instruction, selection)
      expect(fresh(POST, doc)).toEqual([])
      return linksOf(step(doc, from)).find((link) => link.node === step(doc, to).id)?.label
    }
    expect(await label('link Write a draft to Publish with the word skip', 'Write a draft', 'Publish')).toBe('skip')
    expect(await label('draw an arrow from this back to Test that says Burnt', 'Publish', 'Test', pick(POST, 'Publish'))).toBe('Burnt')
    expect(await label('join Test to Publish and write "paid by" on the arrow', 'Test', 'Publish')).toBe('paid by')
    expect(await label('connect these with the words if ever', 'Edit the text', 'Tell the readers', pick(POST, 'Tell the readers', 'Edit the text'))).toBe('if ever')
  })

  it('are left to the model when they are more than words, or say of no place there is', () => {
    const said = (instruction: string, selection: Selection = { blocks: [] }): string | undefined => instantPreview({ doc: POST, selection, instruction, view: VIEW })?.summary
    expect(said('add a step called Packing with a list of what to bring', pick(POST, 'Test'))).toBeUndefined()
    expect(said('add a step called A, and one called B', pick(POST, 'Test'))).toBeUndefined()
    expect(said('add steps: wash, dry, fold', pick(POST, 'Test'))).toBeUndefined()
    expect(said('link Test to the moon with the word far')).toBeUndefined()
    expect(said('add a step after the moon called Mars')).toBeUndefined()
  })

  it('are the words, not what tells what they should be', () => {
    const said = (instruction: string): string | undefined => instantPreview({ doc: POST, selection: pick(POST, 'Test'), instruction, view: VIEW })?.summary
    for (const [asked, words] of [['call it How to pay', 'How to pay'], ['call it "something else"', 'something else'], ['rename this to what’s left', undefined], ['rename it Shorter days', 'Shorter days']] as const) expect(said(asked), asked).toBe(words && `call it “${words}”`)
    for (const asked of ['call it something shorter', 'rename this to a better name', 'rename it in French', 'rename this to be shorter', 'name it properly', 'call this step whatever fits', 'rename this step to match the others', 'add a step that says what comes next', 'add a step called something short']) expect(said(asked), asked).toBeUndefined()
  })

  it('make a whole chart, when every step is listed', async () => {
    const drawn = async (instruction: string): Promise<string[]> => {
      const made = fresh(POST, await instant(POST, instruction))
      const next = new Map(made.map((node) => [node.id, linksOf(node).map((link) => link.node)]))
      const ends = new Set([...next.values()].flat())
      const words: string[] = []
      for (let at = made.find((node) => !ends.has(node.id)); at; at = made.find((node) => node.id === next.get(at!.id)![0])) words.push(at.md)
      expect(words).toHaveLength(made.length)
      return words
    }
    expect(await drawn('a chart with three steps: Draft, Review, Publish')).toEqual(['Draft', 'Review', 'Publish'])
    expect(await drawn('Draw a flowchart: Boil the water -> Pour, slowly -> Drink')).toEqual(['Boil the water', 'Pour, slowly', 'Drink'])
    expect(await drawn('make a simple flowchart with the steps: wake up, eat and go out')).toEqual(['wake up', 'eat', 'go out'])
    expect(await drawn('flowchart: cut and glue, paint it, and dry')).toEqual(['cut and glue', 'paint it', 'dry'])
    for (const said of ['a chart with three steps: Draft, Publish', 'a flowchart: Draft, Passed? yes or no, Publish', 'a flowchart: Draft, and if it is bad back to the start', 'a flowchart of my week: Monday, Tuesday', 'a flowchart: the water cycle', 'a flowchart of making tea', 'a pie chart: 3, 4'])
      expect(instantPreview({ doc: POST, selection: { blocks: [] }, instruction: said, view: VIEW }), said).toBeUndefined()
  })

  it('make a chart of the very words, whatever signs they hold', () => {
    const word = fc.constantFrom('Ann', '&', 'Bob', '<b>x</b>', '#12;', '[first]', '{x}', '1,000', '50%', 'a|b', '(b)', '--', '`c`', '*bold*', '\\', '$x$', 'end', 'graph', '~', '%%', 'x-ray', '“hi”', '==', '<br>', '&amp;', '#quot;', 'https://a.b/c?d')
    const words = fc.array(word, { minLength: 1, maxLength: 3 }).map((each) => each.join(' '))
    const doc = createDoc({ board: true })
    fc.assert(
      fc.property(fc.array(words, { minLength: 2, maxLength: 5 }), (steps) => {
        const instruction = `a flowchart: ${steps.join(' → ')}`
        const aliases = makeAliases(doc, { blocks: [] }, VIEW)
        const out = instantEdit({ doc, selection: { blocks: [] }, aliases, instruction, view: VIEW })
        // Drawn just so, or left to the model: never other words, nor more steps.
        if (out) expect(nodes(out.result!.doc).map((node) => plainText(parseInline(node.md)).replace(/\s+/gu, ' ')).sort()).toEqual(steps.map((each) => plainText(parseInline(each))).sort())
      }),
      { numRuns: 400 },
    )
  })

  it('make a card on a canvas', async () => {
    const doc = await instant(CANVAS, 'add a card after this that says Ask for a rise', { blocks: ['f2'] })
    const card = linksOf(doc.block.get('f2')).map((link) => doc.block.get(link.node)!).find((each) => !CANVAS.block.has(each.id))
    expect(card?.type === 'frame' && doc.block.get(card.kids[0]!)).toMatchObject({ md: 'Ask for a rise' })
  })
})
