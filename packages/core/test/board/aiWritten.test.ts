// What a model writes on a board, its words and its slips: a step's words written again, what several things chosen say
// told to it, a place it leaves out, and what it writes back of the request taken out.
import { describe, expect, it } from 'vitest'
import { apply, compileNote, createDoc, idTaken, linksOf, runEdit, type CompleteRequest, type Doc, type Model, type NodeBlock, type Op, type Selection } from '../../src/index.js'
import { CANVAS } from '../fixtures/index.js'

const VIEW = { x: -20_000, y: -20_000, w: 120_000, h: 120_000 }

const POST = ((): Doc => {
  const doc = createDoc({ board: true })
  const words = 'flowchart TD\n  A[Edit the text] --> B[Publish]\n  B --> C(Tell the readers)\n  D[Test]'
  return apply(doc, compileNote(doc, 'board.draw', { words } as never, { page: 1, taken: (id: string) => idTaken(doc, id), near: { x: 20_000, y: 20_000 } } as never).ops as Op[]).doc
})()

const nodes = (doc: Doc): NodeBlock[] => doc.block.list().filter((block): block is NodeBlock => block.type === 'node')
const step = (doc: Doc, words: string): NodeBlock => nodes(doc).find((node) => node.md === words)!
const fresh = (before: Doc, after: Doc): NodeBlock[] => nodes(after).filter((node) => !before.block.has(node.id))
const pick = (doc: Doc, ...words: string[]): Selection => ({ blocks: words.map((each) => step(doc, each).id) })

/** What comes of a model's replies, given in turn, and what it was asked. */
async function modelled(doc: Doc, instruction: string, replies: string[], selection: Selection) {
  const asked: CompleteRequest[] = []
  const model: Model = {
    name: 'scripted',
    caps: { jsonSchema: true, inlineContent: false, vision: false, opSet: 'full' },
    complete(request) {
      asked.push(request)
      const text = replies.shift()
      return text === undefined ? Promise.reject(new Error('the model was asked')) : Promise.resolve({ text, tokensIn: 1, tokensOut: 1, ms: 1 })
    },
  }
  return { out: await runEdit({ doc, selection, instruction, model, view: VIEW }), asked }
}

describe('what a model leaves out or writes too much of', () => {
  it('a step’s words written again: reworded, translated, its spelling mended', async () => {
    const { out, asked } = await modelled(POST, 'say what is checked, the spelling', ['{"ops":[{"op":"rewrite","id":"a"}]}', 'Check the spelling'], pick(POST, 'Edit the text'))
    expect(asked[1]!.messages[1]!.content).toBe('STEP\nEdit the text\nASK\nsay what is checked, the spelling')
    expect(step(out.doc, 'Check the spelling')).toMatchObject({ id: step(POST, 'Edit the text').id, to: step(POST, 'Edit the text').to })
  })

  it('a step written again has none of the prompt in it, and no bold nobody asked for', async () => {
    const again = async (instruction: string, reply: string, words = 'Edit the text', doc = POST): Promise<string> => {
      const { out } = await modelled(doc, instruction, ['{"ops":[{"op":"rewrite","id":"a"}]}', reply], pick(doc, words))
      return (out.doc.block.get(step(doc, words).id) as NodeBlock).md
    }
    // As five small models wrote them.
    expect(await again('mend the spelling', 'Edit the texts\nASK')).toBe('Edit the texts')
    expect(await again('say it in French', 'STEP  \nRelire le texte  \nASK  \nsay it in French')).toBe('Relire le texte')
    expect(await again('mend the spelling', '**Edit** the texts  \n**Ask** to mend the spelling')).toBe('Edit the texts')
    expect(await again('mend the spelling', '**Edit the texts**\n*Mend the spelling*')).toBe('Edit the texts')
    expect(await again('make it shorter', '`Edit` *it*')).toBe('Edit it')
    // What is asked for, had already, or stands for itself, stays.
    expect(await again('make the first word bold and the rest shorter', '**Edit** it')).toBe('**Edit** it')
    expect(await again('say the sum', '2 \\* 3 \\* 4')).toBe('2 \\* 3 \\* 4')
    expect(await again('say whom to ask', 'Edit the text\nAsk Ann')).toBe('Edit the text Ask Ann')
    const bold = apply(POST, [{ op: 'update', id: step(POST, 'Test').id, set: { md: '**Test**' } }]).doc
    expect(await again('say it louder', '**Test it**', '**Test**', bold)).toBe('**Test it**')
  })

  it('a new step with no place goes beside the one chosen; with two chosen, it is asked for', async () => {
    const reply = '{"ops":[{"op":"insert","at":"after","kind":"step"}]}'
    const { out } = await modelled(POST, 'add mixing and rising after this', [reply, 'Mix\nLet it rise'], pick(POST, 'Test'))
    expect(fresh(POST, out.doc).map((node) => node.md)).toEqual(['Mix', 'Let it rise'])
    expect(linksOf(step(out.doc, 'Test')).map((link) => link.node)).toEqual([step(out.doc, 'Mix').id])
    const two = await modelled(POST, 'add mixing and rising', [reply, reply], pick(POST, 'Test', 'Publish'))
    expect(two.out.error).toContain('add "ref"')
  })

  it('what is written of several things chosen is told what they say', async () => {
    const written = async (doc: Doc, selection: Selection, reply: string, content: string): Promise<string> => (await modelled(doc, 'sum these up', [reply, content], selection)).asked[1]!.messages[1]!.content as string
    expect(await written(CANVAS, { blocks: ['f1', 'f2'] }, '{"ops":[{"op":"insert","at":"here","kind":"card"}]}', 'Pack, then go')).toMatch(/^CHOSEN\n[\s\S]*Pack[\s\S]*\n---\nLeave at six\nASK\nsum these up$/u)
    expect(await written(POST, pick(POST, 'Test', 'Publish'), '{"ops":[{"op":"insert","at":"here","kind":"flowchart"}]}', 'flowchart TD\n  A[One]')).toMatch(/^CHOSEN\n(?:Test\n---\nPublish|Publish\n---\nTest)\nASK/u)
    // One alone, which the new one goes next to, is said once.
    expect(await written(CANVAS, { blocks: ['f2'] }, '{"ops":[{"op":"insert","at":"after","ref":"a","kind":"card"}]}', 'Then?')).not.toContain('CHOSEN')
  })

  it('the prompt’s heading and the step it stands beside are no new steps', async () => {
    const { out } = await modelled(POST, 'what comes next, in one step?', ['{"ops":[{"op":"insert","at":"after","ref":"a","kind":"step"}]}', 'Tell the readers\nRead the answers\nASK'], pick(POST, 'Tell the readers'))
    expect(fresh(POST, out.doc).map((node) => node.md)).toEqual(['Read the answers'])
    // As small models wrote them back, the shape and the headings with them.
    const reply = '{"ops":[{"op":"insert","at":"after","ref":"a","kind":"step"}]}'
    const made = async (instruction: string, content: string): Promise<string[]> => fresh(POST, (await modelled(POST, instruction, [reply, content], pick(POST, 'Tell the readers'))).out.doc).map((node) => node.md)
    expect(await made('add what follows', 'NEXT TO\nround Tell the readers\nRead the answers\nAsk')).toEqual(['Read the answers'])
    expect(await made('add what follows', 'NEXT TO: round Tell the readers\nRead the answers')).toEqual(['Read the answers'])
    expect(await made('add read the answers and rest', 'add\nRead the answers\nRest')).toEqual(['Read the answers', 'Rest'])
    expect(await made('add asking friends, or just "Ask"', 'Ask\nRead the answers')).toEqual(['Ask', 'Read the answers'])
    // Nor is another step it was shown.
    expect(await made('add what follows', 'CHOSEN\nPublish\nbox Publish\nRead the answers')).toEqual(['Read the answers'])
  })

  it('a request for one step makes one, whatever more is written', async () => {
    const reply = '{"ops":[{"op":"insert","at":"after","ref":"a","kind":"step"}]}'
    const made = async (instruction: string): Promise<string[]> => fresh(POST, (await modelled(POST, instruction, [reply, 'Pay\nPack it\nSend it'], pick(POST, 'Test'))).out.doc).map((node) => node.md)
    expect(await made('add a step about paying')).toEqual(['Pay'])
    for (const said of ['add the steps of a sale', 'add a step for each part of a sale', 'add a step for paying and one for packing', 'add a step for paying, packing, sending', 'what comes after this?']) expect(await made(said), said).toEqual(['Pay', 'Pack it', 'Send it'])
  })

  it('a request for one card makes one, which keeps all that is written', async () => {
    const reply = '{"ops":[{"op":"insert","at":"here","kind":"card"}]}'
    const made = async (instruction: string): Promise<number> => {
      const { out } = await modelled(CANVAS, instruction, [reply, '# Trains\nThe fast one.\n\n---\n\nThe slow one.'], { blocks: [] })
      const cards = out.doc.block.list().filter((block) => block.type === 'frame' && !CANVAS.block.has(block.id))
      expect(out.doc.block.list().filter((block) => block.type === 'text' && !CANVAS.block.has(block.id)).map((block) => (block as { md: string }).md)).toEqual(['Trains', 'The fast one.', 'The slow one.'])
      return cards.length
    }
    for (const said of ['add a card about trains to Kyoto', 'write one card on trains and buses', 'a new card, please: trains']) expect(await made(said), said).toBe(1)
    for (const said of ['add two cards about trains', 'add a card for each train', 'a card for the fast train and a card for the slow one', 'add a card for the fast train and one for the slow', 'trains?']) expect(await made(said), said).toBe(2)
  })

  it('a new card has none of the words of the one it goes next to, written first', async () => {
    const said = (doc: Doc, id: string): string => ((doc.block.get(id) as { kids: string[] }).kids ?? []).map((kid) => (doc.block.get(kid) as { md: string }).md).join('\n')
    const made = async (instruction: string, reply: string): Promise<string[]> => {
      const { out } = await modelled(CANVAS, instruction, ['{"ops":[{"op":"insert","at":"after","ref":"a","kind":"card"}]}', reply], { blocks: ['f2'] })
      return out.doc.block.list().filter((block) => block.type === 'frame' && !CANVAS.block.has(block.id)).map((block) => said(out.doc, block.id))
    }
    const own = said(CANVAS, 'f2')
    expect(await made('put one after it saying Paint the fence', `# ${own}\n\n---\n\n# Paint the fence`)).toEqual(['Paint the fence'])
    expect(await made('put one after it saying Paint the fence', `${own}\n---\nPaint the fence\n---\nIn green`)).toEqual(['Paint the fence', 'In green'])
    // Its own words are wanted, or are all there is.
    for (const instruction of ['split this into its parts', 'two cards like this', 'a copy of this and one on fences']) expect(await made(instruction, `${own}\n---\nPaint the fence`), instruction).toEqual([own, 'Paint the fence'])
    expect(await made('put one after it that says it too', own)).toEqual([own])
  })

  it('a step asked for as a question or a decision is one', async () => {
    const made = async (instruction: string, shape = '', reply = 'Is it paid?'): Promise<[string, string]> => {
      const [one] = fresh(POST, (await modelled(POST, instruction, [`{"ops":[{"op":"insert","at":"after","ref":"a","kind":"step"${shape}}]}`, reply], pick(POST, 'Test'))).out.doc)
      return [one!.md, one!.shape]
    }
    for (const said of ['add a question after it asking whether they pay', 'then add another yes or no question on paying', 'put a decision here on whether it is paid']) expect(await made(said, ',"shape":"box"', 'ASK: Is it paid?'), said).toEqual(['Is it paid?', 'diamond'])
    for (const said of ['add a step after it with a question about paying', 'add a question in a box about paying', 'add a question mark step on paying']) expect((await made(said, ',"shape":"box"'))[1], said).toBe('box')
  })

  it('steps and cards listed once for each are written once, all together', async () => {
    const card = (at: string, role: string): string => `{"op":"insert","at":"${at}","ref":"a","kind":"card","role":"${role}"}`
    const { out, asked } = await modelled(CANVAS, 'three cards of things to see there', [`{"ops":[${card('here', 'h3')},${card('after', 'li')},${card('after', 'p')}]}`, 'Kyoto\n---\nNara\n---\nUji'], { blocks: ['f2'] })
    expect(asked).toHaveLength(2)
    expect(linksOf(out.doc.block.get('f2')).length - linksOf(CANVAS.block.get('f2')).length).toBe(3)
    expect(out.doc.block.list().filter((block) => block.type === 'frame').length - CANVAS.block.list().filter((block) => block.type === 'frame').length).toBe(3)
    const step = (more: string): string => `{"op":"insert","kind":"step",${more}}`
    const steps = async (ops: string[], ...written: string[]): Promise<string[]> => fresh(POST, (await modelled(POST, 'add what follows', [`{"ops":[${ops.join(',')}]}`, ...written], pick(POST, 'Test', 'Publish'))).out.doc).map((node) => node.md)
    expect(await steps([step('"at":"after","ref":"a"'), step('"at":"after","ref":"a","role":"p"')], 'Mix\nBake')).toEqual(['Mix', 'Bake'])
    // Another place, another shape, or words of its own: each its own.
    expect(await steps([step('"at":"after","ref":"a"'), step('"at":"after","ref":"b"')], 'Mix', 'Bake')).toEqual(['Mix', 'Bake'])
    expect(await steps([step('"at":"after","ref":"a"'), step('"at":"after","ref":"a","shape":"diamond"')], 'Mix', 'Done')).toEqual(['Mix', 'Done'])
  })
})
