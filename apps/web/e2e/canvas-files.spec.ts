// Canvas files (JSON Canvas, as Obsidian keeps its canvases): one opened with the files it shows, its cards, groups and
// arrows as they were, its notes the library's own; saved as a .canvas file, or as a zip with what its cards show, which
// opens again the same; what cannot be kept said; and a file that is no canvas refused in words.
import { expect, test, type Page } from './fixtures.js'

interface Given {
  name: string
  text?: string
  /** Its bytes, as base64. */
  bytes?: string
}
/** A picture 2 by 1 pixels. */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwyBNAAy4AX7m0aBUQAAAABJRU5ErkJggg=='

const TRIP = JSON.stringify(
  {
    nodes: [
      { id: 'g', type: 'group', label: 'Before we go', x: -40, y: -60, width: 620, height: 420, color: '4' },
      { id: 'a', type: 'text', text: '# Plan\n\n- [x] Passport\n- [ ] **Tickets**', x: 0, y: 0, width: 260, height: 160, color: '1' },
      { id: 'b', type: 'file', file: 'Trips/Hotel.md', x: 700, y: 0, width: 400, height: 400 },
      { id: 'c', type: 'file', file: 'Attachments/lake.png', x: 300, y: 0, width: 240, height: 120 },
      { id: 'd', type: 'link', url: 'https://example.com/trains', x: 0, y: 500, width: 260, height: 80 },
      { id: 'e', type: 'file', file: 'Attachments/gone.pdf', x: 300, y: 500, width: 260, height: 80 },
    ],
    edges: [
      { id: '1', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left', label: 'stay at', color: '6' },
      { id: '2', fromNode: 'a', fromSide: 'bottom', toNode: 'd', toSide: 'top', fromEnd: 'arrow' },
    ],
  },
  null,
  '\t',
)

/** The file dialogs stand-ins: what is opened next, and what was saved, by its name. */
async function pickers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    const saved = new Map<string, Blob>()
    w.saved = saved
    w.showOpenFilePicker = async () =>
      ((w.next ?? []) as { name: string; text?: string; bytes?: string }[]).map(({ name, text, bytes }) => ({
        name,
        kind: 'file',
        getFile: async () => new File([bytes === undefined ? (text === undefined ? saved.get(name)! : text) : Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name),
      }))
    w.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => ({
      name: suggestedName,
      createWritable: async () => ({ write: async (blob: Blob) => void saved.set(suggestedName, blob), close: async () => undefined }),
    })
  })
}

/** Open some files as Ctrl+O does, and what the person is told of them. */
async function open(page: Page, ...files: Given[]): Promise<string | undefined> {
  await page.evaluate((next) => Object.assign(window, { next }), files)
  let told: string | undefined
  const hear = (dialog: { message(): string; accept(): Promise<void> }): void => {
    told = dialog.message()
    void dialog.accept()
  }
  page.on('dialog', hear)
  const before = await page.evaluate(() => (window.__shellnote as { doc?: { id: string } } | undefined)?.doc?.id)
  await page.keyboard.press('Control+o')
  await expect.poll(async () => told !== undefined || (await page.evaluate(() => (window.__shellnote as { doc?: { id: string } } | undefined)?.doc?.id)) !== before).toBe(true)
  await page.waitForTimeout(200)
  page.off('dialog', hear)
  return told
}

/** Lines typed into the terminal, which is then closed. */
async function terminal(page: Page, ...lines: string[]): Promise<string[]> {
  await page.keyboard.press('Control+Shift+P')
  const box = page.getByRole('textbox', { name: 'Terminal line' })
  const outputs = page.locator('.nw-terminal-out')
  const said: string[] = []
  for (const line of lines) {
    const before = await outputs.count()
    await box.fill(line)
    await box.press('Enter')
    await expect(outputs).toHaveCount(before + 1)
    said.push(await outputs.last().innerText())
  }
  await box.press('Escape')
  await expect(box).toBeHidden()
  return said
}

/** What is on the canvas, its ids left out: each card from the lowest up, with its place, look and words, each arrow by what it joins. */
const onIt = (page: Page): Promise<unknown> =>
  page.evaluate(() => {
    const { doc } = window.__shellnote!.store
    const blocks = doc.block.list() as unknown as Record<string, unknown>[]
    const called = new Map(blocks.map((block) => [block.id, `${String(block.type)} ${String(block.name ?? block.md ?? (block.kids as string[] | undefined)?.map((kid) => (doc.block.get(kid) as unknown as { md: string }).md).join('/') ?? '')}`]))
    return doc.page[doc.pages[0]!]!.free
      .map((id) => doc.block.get(id) as unknown as Record<string, unknown>)
      .map((block) => ({ what: called.get(block.id), x: block.x, y: block.y, w: block.w, color: block.color, asset: block.asset, note: block.note, to: ((block.to ?? []) as { node: string }[]).map((link) => ({ ...link, node: called.get(link.node) })) }))
  })

test('a canvas file opened with its files: cards, groups, arrows, the library’s own note, a picture; what is missing said', async ({ page }) => {
  await pickers(page)
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new name="Hotel"', 'text.add words="Room 12"', 'app.home')
  const told = await open(page, { name: 'Trip.canvas', text: TRIP }, { name: 'lake.png', bytes: PNG })
  expect(told).toBe('Not kept: what 1 card shows, for the file was not beside the canvas: gone.pdf.')

  const desk = page.locator('div.nw-board')
  await expect(desk).toHaveAttribute('data-canvas', '')
  expect(await page.evaluate(() => window.__shellnote!.doc.title)).toBe('Trip')
  const plan = desk.locator('.nw-frame', { hasText: 'Plan' })
  await expect(plan.locator('h1')).toHaveText('Plan')
  await expect(plan.locator('strong')).toHaveText('Tickets')
  await expect(desk.locator('.nw-link')).toHaveCount(2)
  await expect(desk.locator('.nw-embed')).toContainText('Room 12')
  await expect(desk.locator('.nw-frame', { hasText: 'gone.pdf' })).toHaveCount(1)
  await expect(desk.getByRole('link', { name: 'https://example.com/trains' })).toHaveCount(1)
  await expect(desk.getByText('stay at')).toBeVisible()
  await expect(desk.locator('img')).toHaveCount(1)
  // The whole of it is in view, wherever another program had put it.
  await expect(plan).toBeInViewport()

  // Saved from its menu: a zip with its picture and its note's words, for something on it shows them.
  const before = await onIt(page)
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Save as .canvas' }).click()
  await expect.poll(() => page.evaluate(() => [...(window as unknown as { saved: Map<string, Blob> }).saved.keys()])).toEqual(['Trip.zip'])

  // That zip opened: the same canvas again.
  expect(await open(page, { name: 'Trip.zip' })).toBeUndefined()
  await expect(desk.locator('.nw-link')).toHaveCount(2)
  expect(await onIt(page)).toEqual(before)
})

test('a canvas that shows nothing else is saved as one .canvas file; any other note has no such line', async ({ page }) => {
  await pickers(page)
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  const said = await terminal(page, 'note.new type=canvas name="Ideas: one"', 'board.add words="Bread" colour=orange', 'board.add words="Milk" after="Bread"', 'file.saveCanvas')
  expect(said.at(-1)).toContain('saved to Ideas- one.canvas')
  const text = await page.evaluate(() => (window as unknown as { saved: Map<string, Blob> }).saved.get('Ideas- one.canvas')!.text())
  const { nodes, edges } = JSON.parse(text) as { nodes: Record<string, unknown>[]; edges: Record<string, unknown>[] }
  expect(nodes.map((node) => [node.type, node.text, node.color])).toEqual([['text', 'Bread', '2'], ['text', 'Milk', undefined]])
  expect(edges).toMatchObject([{ fromNode: nodes[0]!.id, fromSide: 'right', toNode: nodes[1]!.id, toSide: 'left' }])

  const other = await terminal(page, 'note.new name="Words"', 'file.saveCanvas')
  expect(other.at(-1)).toContain('Only a canvas is saved as a .canvas file')
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Save as a new file' }).or(page.getByRole('menuitem', { name: 'Save as', exact: true }))).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Save as .canvas' })).toHaveCount(0)
})

test('files that are no canvas, two at once, or a canvas broken, are refused in words, and nothing is added', async ({ page }) => {
  await pickers(page)
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  expect(await open(page, { name: 'Trip.canvas', text: '{"nodes": [' })).toMatch(/could not be opened.*not valid JSON/u)
  expect(await open(page, { name: 'a.canvas', text: '{}' }, { name: 'b.canvas', text: '{}' })).toMatch(/There are 2 canvases here: a\.canvas, b\.canvas/u)
  expect(await open(page, { name: 'lake.png', bytes: PNG }, { name: 'b.md', text: 'b' })).toMatch(/Choose one \.shellnote file, or a \.canvas file/u)
  expect(await open(page, { name: 'x.zip', bytes: PNG })).toMatch(/could not be read as a zip/u)
  await expect(page.locator('.home')).toBeVisible()
  await expect(page.locator('.card')).toHaveCount(0)
})

/** Cards in rows of ten, each with a heading, a line of words with a link, and a to-do. */
const many = (count: number): string =>
  JSON.stringify({
    nodes: Array.from({ length: count }, (_, i) => ({ id: `n${i}`, type: 'text', text: `### Card ${i}\n\nSome words with [a link](https://example.com/${i}) in them\n\n- [ ] Thing ${i}`, x: (i % 10) * 300, y: Math.floor(i / 10) * 200, width: 260, height: 140 })),
    edges: Array.from({ length: count - 1 }, (_, i) => ({ id: `e${i}`, fromNode: `n${i}`, toNode: `n${i + 1}` })),
  })

test('a canvas of many cards: only the one typed in has an editor, far out words are bars, and a card changed there still gets its height', async ({ page }) => {
  await pickers(page)
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  expect(await open(page, { name: 'Many.canvas', text: many(400) })).toBeUndefined()
  const desk = page.locator('div.nw-board')
  const cards = desk.locator('.nw-frame')
  const editors = desk.locator('.nw-frame .ProseMirror')

  // The whole of it in view: every card there, its lines as bars, no editor and no words.
  await expect(cards).toHaveCount(400)
  await expect(cards.first()).toHaveAttribute('data-far', '')
  await expect(editors).toHaveCount(0)
  await expect(desk.locator('.nw-far-words')).toHaveCount(400)
  await expect(desk.locator('.nw-frame .nw-text')).toHaveCount(0)

  // A card's words changed from far out: as tall as they need, though only bars show.
  const tall = (id: string): Promise<number> => page.evaluate((one) => (window.__shellnote!.store.doc.block.get(one) as unknown as { h: number }).h, id)
  const first = await cards.first().getAttribute('data-id')
  const before = await tall(first!)
  await page.evaluate((id) => {
    const { store } = window.__shellnote!
    const kid = (store.doc.block.get(id!) as unknown as { kids: string[] }).kids[1]!
    store.apply([{ op: 'update', id: kid, set: { md: 'many more words than there were before, '.repeat(12).trim() } }] as Parameters<typeof store.apply>[0], { origin: 'terminal' })
  }, first)
  await expect.poll(() => tall(first!)).toBeGreaterThan(before + 1000)
  await expect(desk.locator('.nw-far-words')).toHaveCount(400)
  const full = await tall(first!)

  // Close enough to read, the same card is as tall as it was measured, its words drawn, a link in it not followed by a press.
  await terminal(page, 'screen.zoom percent=100')
  const card = cards.filter({ hasText: 'Card 111' })
  await page.keyboard.press('Control+f')
  await page.keyboard.type('Card 111')
  await expect(card).toBeInViewport()
  await expect(editors).toHaveCount(0)
  // Find put away: the words found are chosen in the card, which has its editor now.
  await page.keyboard.press('Escape')
  await expect(editors).toHaveCount(1)
  await page.keyboard.type('Here')
  await expect(desk.locator('.nw-frame h3', { hasText: 'Here' })).toHaveCount(1)

  // Another card typed in, where it was pressed: it has the editor, the first one none.
  await page.keyboard.press('Escape')
  const other = cards.filter({ hasText: 'Card 112' })
  await other.locator('a').scrollIntoViewIfNeeded()
  const link = (await other.locator('a').boundingBox())!
  await page.mouse.click(link.x + link.width / 2, link.y + link.height / 2)
  expect(page.context().pages()).toHaveLength(1)
  await page.mouse.dblclick(link.x + 1, link.y + link.height / 2)
  await expect(editors).toHaveCount(1)
  await page.keyboard.type('X')
  await expect(other).toContainText('Some words with Xa link')
  await expect(desk.locator('.nw-frame h3', { hasText: 'Here' })).toHaveCount(1)
  expect(await tall(first!)).toBe(full)
})

test('the keys alone reach a card: Tab from the bare canvas puts the caret in one', async ({ page }) => {
  await pickers(page)
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await open(page, { name: 'Few.canvas', text: many(3) })
  const desk = page.locator('div.nw-board')
  await expect(desk.locator('.nw-frame')).toHaveCount(3)
  await desk.evaluate((el) => (el as HTMLElement).focus())
  await page.keyboard.press('Tab')
  await expect(desk.locator('.nw-frame .ProseMirror-focused')).toHaveCount(1)
  await page.keyboard.type('!')
  await expect(desk.locator('.nw-frame').first()).toContainText('Thing 0!')
})

test('on a dark canvas a table and code on a card are dark too', async ({ page }) => {
  await pickers(page)
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await open(page, { name: 'Dark.canvas', text: JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: '| a | b |\n|---|---|\n| 1 | 2 |\n\nand `code`', x: 0, y: 0, width: 300, height: 200 }] }) })
  const head = page.locator('div.nw-board .nw-frame th').first()
  const ground = (): Promise<string> => head.evaluate((el) => getComputedStyle(el).backgroundColor)
  await expect.poll(ground).toBe('rgb(241, 244, 248)')
  await terminal(page, 'settings.theme look=dark')
  await expect.poll(ground).toBe('rgb(51, 51, 51)')
})
