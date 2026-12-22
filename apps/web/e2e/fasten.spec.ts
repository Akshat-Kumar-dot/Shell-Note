// On an endless sheet, what is drawn at words goes where they go: a circle round a word stays round it as lines are typed
// above, a tick stays by its line, a drawing under a paragraph comes down and up with it; and Undo puts all of it back.
import { expect, test, type Page } from './fixtures.js'
import { chooseTool, paper } from './shell.js'

test.use({ viewport: { width: 1280, height: 1000 } })

interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** A sheet with these paragraphs and nothing else on it, made in the sample note's place. */
async function sheetOf(page: Page, paragraphs: readonly string[]): Promise<void> {
  await page.goto('/?sample=endless')
  await expect(page.locator('.nw-pages[data-long]')).toBeVisible()
  await page.evaluate((texts) => {
    const store = window.__shellnote!.store
    const doc = store.doc
    const sheet = doc.page[doc.pages[0]!]!
    const frame = 'txt'
    store.apply([
      ...sheet.free.map((id) => ({ op: 'remove' as const, id })),
      { op: 'add', block: { id: frame, r: 0, type: 'frame', page: sheet.id, x: 2000, y: 3000, w: 17000, h: 0, kids: [] } },
      ...texts.map((md, i) => ({ op: 'add' as const, block: { id: `t${i}`, r: 0, type: 'text' as const, parent: frame, role: 'p' as const, indent: 0, md } })),
    ])
  }, paragraphs)
  await expect(page.locator('.nw-page .nw-text')).toHaveCount(paragraphs.length)
  await page.waitForTimeout(100)
}

/** Where a word stands on the screen: the first time it comes in the text. */
const wordAt = (page: Page, word: string): Promise<Rect> =>
  page.evaluate((find) => {
    const walker = document.createTreeWalker(document.querySelector('.nw-page')!, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf(find)
      if (at === -1) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + find.length)
      const { left, top, right, bottom } = range.getBoundingClientRect()
      return { left, top, right, bottom }
    }
    throw new Error(`no ${find} on the page`)
  }, word)

/** Where the note's ink blocks are drawn on the screen, the first drawn first. */
const inkAt = (page: Page): Promise<Rect[]> =>
  page.evaluate(() =>
    window.__shellnote!.doc.block.list().filter((block) => block.type === 'ink').map((block) => {
      const { left, top, right, bottom } = document.querySelector(`.nw-ink[data-id="${block.id}"] g`)!.getBoundingClientRect()
      return { left, top, right, bottom }
    }),
  )

const ties = (page: Page): Promise<unknown[]> => page.evaluate(() => window.__shellnote!.doc.block.list().filter((block) => block.type === 'ink').map((block) => (block as { tie?: unknown }).tie))

/** Drawn with the mouse through these points of the screen. */
async function draw(page: Page, points: readonly { x: number; y: number }[]): Promise<void> {
  await page.mouse.move(points[0]!.x, points[0]!.y)
  await page.mouse.down()
  for (const point of points.slice(1)) await page.mouse.move(point.x, point.y)
  await page.mouse.up()
}

/** A ring drawn by hand round a box on the screen, wobbling so that it stays handwriting. */
const ring = (box: Rect, pad = 6): { x: number; y: number }[] =>
  Array.from({ length: 41 }, (_, i) => {
    const angle = (i / 40) * 2 * Math.PI * 1.02
    const wobble = 1 + 0.06 * Math.sin(i * 1.3)
    return { x: (box.left + box.right) / 2 + ((box.right - box.left) / 2 + pad) * wobble * Math.cos(angle), y: (box.top + box.bottom) / 2 + ((box.bottom - box.top) / 2 + pad / 2) * wobble * Math.sin(angle) }
  })

/** How far a mark lies from a word: across and down, in screen pixels. */
const from = (mark: Rect, word: Rect): { x: number; y: number } => ({ x: mark.left - word.left, y: mark.top - word.top })

async function near(page: Page, word: string, was: { x: number; y: number }, index = 0): Promise<void> {
  await expect.poll(async () => Math.round(Math.max(Math.abs(from((await inkAt(page))[index]!, await wordAt(page, word)).x - was.x), Math.abs(from((await inkAt(page))[index]!, await wordAt(page, word)).y - was.y)))).toBeLessThanOrEqual(1)
}

const LINES = ['Buy milk and bread on the way home.', 'Call the plumber on Thursday about the kitchen tap, before noon if that is possible, since he leaves early and the shop is closed.', 'Post the letter.']

test('a circle round a word stays round it as words are typed before it and lines above it, and Undo takes both back', async ({ page }) => {
  await sheetOf(page, LINES)
  await chooseTool(page, 'pen')
  await draw(page, ring(await wordAt(page, 'Thursday')))
  await expect.poll(() => ties(page)).toEqual([expect.objectContaining({ text: 't1', at: 'over', char: 20, word: 'Thursday' })])
  const was = from((await inkAt(page))[0]!, await wordAt(page, 'Thursday'))
  const start = await wordAt(page, 'Thursday')
  const line = page.locator('.nw-ink g path').first()
  await line.evaluate((path) => path.setAttribute('data-first', ''))

  await chooseTool(page, 'type')
  await page.locator('[data-id="t0"]').click()
  await page.keyboard.press('Home')
  await page.keyboard.type('First of all.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  expect((await wordAt(page, 'Thursday')).top).toBeGreaterThan(start.top + 30)
  await near(page, 'Thursday', was)
  // The circle moved as it was drawn, not drawn again.
  await expect(line).toHaveAttribute('data-first', '')

  // Words typed before it in its own paragraph, until it goes over to the next line.
  await page.locator('[data-id="t1"]').click({ position: { x: 3, y: 8 } })
  await page.keyboard.press('Home')
  await page.keyboard.type('Remember, when there is a moment to spare in the afternoon, to do this: ')
  await near(page, 'Thursday', was)

  for (let i = 0; i < 12 && (await page.evaluate(() => window.__shellnote!.doc.block.has('t0') && document.querySelectorAll('.nw-text').length > 3)); i++) await page.keyboard.press('Control+z')
  await near(page, 'Thursday', was)
  expect((await ties(page))[0]).toMatchObject({ text: 't1', char: 20 })
})

test('a paragraph moved up or down with the keys takes its circle along, and Undo brings both back', async ({ page }) => {
  await sheetOf(page, LINES)
  await chooseTool(page, 'pen')
  await draw(page, ring(await wordAt(page, 'letter')))
  await expect.poll(() => ties(page)).toEqual([expect.objectContaining({ text: 't2', at: 'over', word: 'letter.' })])
  const was = from((await inkAt(page))[0]!, await wordAt(page, 'letter'))
  const start = await wordAt(page, 'letter')
  await chooseTool(page, 'type')
  await page.locator('[data-id="t2"]').click()
  await page.keyboard.press('Alt+Shift+ArrowUp')
  await expect.poll(async () => (await wordAt(page, 'letter')).top).toBeLessThan(start.top - 30)
  await near(page, 'letter', was)
  await page.keyboard.press('Alt+Shift+ArrowUp')
  await near(page, 'letter', was)
  // Another paragraph moved past it leaves it round its word too.
  await page.locator('[data-id="t1"]').click()
  await page.keyboard.press('Alt+Shift+ArrowUp')
  await near(page, 'letter', was)
  expect((await ties(page))[0]).toMatchObject({ text: 't2', word: 'letter.' })
  // Moves made one after another are one step.
  const order = (): Promise<string[]> => page.evaluate(() => (window.__shellnote!.doc.block.get('txt') as unknown as { kids: string[] }).kids)
  for (let i = 0; i < 3 && (await order()).join() !== 't0,t1,t2'; i++) await page.keyboard.press('Control+z')
  expect(await order()).toEqual(['t0', 't1', 't2'])
  await expect.poll(async () => Math.abs((await wordAt(page, 'letter')).top - start.top)).toBeLessThan(1)
  await near(page, 'letter', was)
})

test('a tick by a line and a drawing under the text go with them, down and up', async ({ page }) => {
  await sheetOf(page, LINES)
  await chooseTool(page, 'pen')
  const post = await wordAt(page, 'Post')
  await draw(page, [{ x: post.left - 30, y: post.top + 8 }, { x: post.left - 25, y: post.top + 15 }, { x: post.left - 20, y: post.top + 10 }, { x: post.left - 12, y: post.top - 1 }])
  await expect.poll(() => ties(page)).toEqual([expect.objectContaining({ text: 't2', at: 'beside', word: 'Post' })])
  await page.waitForTimeout(2100)
  const curve = Array.from({ length: 30 }, (_, i) => ({ x: post.left + 60 + 5 * i, y: post.bottom + 40 + 12 * Math.sin(i / 2) }))
  await draw(page, curve)
  await expect.poll(async () => (await ties(page))[1]).toMatchObject({ text: 't2', at: 'below' })
  const tick = from((await inkAt(page))[0]!, await wordAt(page, 'Post'))
  const wavy = from((await inkAt(page))[1]!, await wordAt(page, 'Post'))

  await chooseTool(page, 'type')
  await page.locator('[data-id="t0"]').click()
  await page.keyboard.press('End')
  for (const words of ['Eggs.', 'Flour.', 'Butter.']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(words)
  }
  await near(page, 'Post', tick, 0)
  await near(page, 'Post', wavy, 1)
  // The lines taken out again, both come up with their words.
  for (let i = 0; i < 'Eggs.Flour.Butter.'.length + 3; i++) await page.keyboard.press('Backspace')
  await near(page, 'Post', tick, 0)
  await near(page, 'Post', wavy, 1)
  expect((await wordAt(page, 'Post')).top).toBeCloseTo(post.top, 0)
})

/** A new paragraph begun under this one. The editor takes in where a click or a key put the caret a moment later. */
async function under(page: Page, id: string): Promise<void> {
  const taken = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))))
  await page.locator(`[data-id="${id}"]`).click()
  await taken()
  await page.keyboard.press('End')
  await taken()
  await page.keyboard.press('Enter')
}

/** A whole paragraph chosen, as a click three times over it does. */
const choose = (page: Page, id: string): Promise<void> => page.locator(`[data-id="${id}"]`).click({ clickCount: 3 })

test('a paragraph cut takes its circle along, and brings it back where it is pasted', async ({ page }) => {
  await sheetOf(page, LINES)
  await chooseTool(page, 'pen')
  await draw(page, ring(await wordAt(page, 'milk')))
  await expect.poll(() => ties(page)).toEqual([expect.objectContaining({ text: 't0', at: 'over', word: 'milk' })])
  const was = from((await inkAt(page))[0]!, await wordAt(page, 'milk'))
  const top = (await wordAt(page, 'milk')).top

  await chooseTool(page, 'type')
  await choose(page, 't0')
  await page.keyboard.press('Control+x')
  await expect.poll(() => ties(page)).toEqual([])
  await under(page, 't2')
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await ties(page)).length).toBe(1)
  expect((await wordAt(page, 'milk')).top).toBeGreaterThan(top + 30)
  await near(page, 'milk', was)

  // Undone, each step takes back the words and the circle together.
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await ties(page)).length).toBe(0)
  for (let i = 0; i < 6 && (await ties(page)).length === 0; i++) await page.keyboard.press('Control+z')
  await near(page, 'milk', was)
  expect((await ties(page))[0]).toMatchObject({ text: 't0', word: 'milk' })
})

test('a paragraph deleted takes what is drawn at it; one copied leaves it where it is; Undo brings it back', async ({ page }) => {
  await sheetOf(page, LINES)
  await chooseTool(page, 'pen')
  await draw(page, ring(await wordAt(page, 'milk')))
  await expect.poll(async () => (await ties(page)).length).toBe(1)
  const was = from((await inkAt(page))[0]!, await wordAt(page, 'milk'))

  await chooseTool(page, 'type')
  await choose(page, 't0')
  await page.keyboard.press('Control+c')
  await under(page, 't2')
  await page.keyboard.press('Control+v')
  await expect(page.locator('.nw-page .nw-text', { hasText: 'milk' })).toHaveCount(2)
  expect(await ties(page)).toEqual([expect.objectContaining({ text: 't0' })])
  await near(page, 'milk', was)

  await choose(page, 't0')
  await page.keyboard.press('Delete')
  await expect.poll(() => ties(page)).toEqual([])
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await ties(page)).length).toBe(1)
  await near(page, 'milk', was)
})

test('a note an older app wrote, opened: what lies at its words goes with them, and nothing is saved for that alone', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Text note/u }).click()
  await paper(page, 'A4, endless down')
  await expect(page.locator('.nw-pages[data-long]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.type('Buy milk and bread.')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Call the plumber on Thursday.')
  // As an older app left it: a line under the word, fastened to nothing (this note, just opened, has had its things
  // fastened by now).
  await page.waitForTimeout(1000)
  const word = await wordAt(page, 'Thursday')
  await page.evaluate((box) => {
    const store = window.__shellnote!.store
    const paper = document.querySelector<HTMLElement>('.nw-page')!
    const sheet = paper.getBoundingClientRect()
    const per = (Number.parseFloat(paper.style.width) * 100) / sheet.width
    const [x, y, w] = [box.left - sheet.left, box.bottom - 5 - sheet.top, box.right - box.left].map((length) => Math.round(length * per)) as [number, number, number]
    store.apply([{ op: 'add', block: { id: 'old', r: 0, type: 'ink', page: store.doc.pages[0]!, x, y, w, h: 60, strokes: [{ pts: [0, 0, 128, w, 60, 128], color: 'ink', width: 'm' }] } }], { origin: 'layout' })
  }, word)
  const kept = (): Promise<boolean> => page.evaluate(() => window.__shellnote!.keptRev === window.__shellnote!.doc.rev)
  await expect.poll(kept).toBe(true)
  expect(await ties(page)).toEqual([undefined])
  const rev = await page.evaluate(() => window.__shellnote!.doc.rev)

  const again = async (): Promise<void> => {
    await page.reload()
    await page.waitForFunction(() => window.__shellnote !== undefined)
    await expect(page.locator('.nw-page .nw-text').first()).toBeVisible()
  }
  await again()
  await expect.poll(() => ties(page)).toEqual([expect.objectContaining({ at: 'over', word: 'Thursday.' })])
  expect(await page.evaluate(() => window.__shellnote!.doc.rev)).toBe(rev)
  const was = from((await inkAt(page))[0]!, await wordAt(page, 'Thursday'))
  await page.locator('.nw-page .nw-text').first().click()
  await page.keyboard.press('Home')
  await page.keyboard.type('Today:')
  await page.keyboard.press('Enter')
  await near(page, 'Thursday', was)
  // Kept with that change: opened once more, it is as it was left.
  await expect.poll(kept).toBe(true)
  const tie = await ties(page)
  await again()
  await expect(page.locator('.nw-page .nw-text').first()).toHaveText('Today:')
  expect(await ties(page)).toEqual(tie)
  await near(page, 'Thursday', was)
})

test('in a window as wide as a phone the whole sheet is shown smaller: the same lines, every mark at its word, and nothing written', async ({ page }) => {
  await sheetOf(page, LINES)
  await chooseTool(page, 'pen')
  await draw(page, ring(await wordAt(page, 'Thursday')))
  await expect.poll(async () => (await ties(page)).length).toBe(1)
  await chooseTool(page, 'type')
  const note = (): Promise<string> => page.evaluate(() => JSON.stringify([window.__shellnote!.doc, window.__shellnote!.doc.block.list()]))
  /** The mark's box and its word's, in millimetres of the sheet, and how much of the sheet's width shows. */
  const seen = async (): Promise<{ mark: number[]; word: number[]; lines: number; across: number }> => {
    const [mark, word] = [(await inkAt(page))[0]!, await wordAt(page, 'Thursday')]
    const sheet = await page.locator('.nw-page').evaluate((el) => {
      const { left, top, width } = el.getBoundingClientRect()
      const lines = (el.querySelector('[data-id="t1"]') as HTMLElement).getClientRects().length
      return { left, top, lines, per: Number.parseFloat((el as HTMLElement).style.width) / width, width, desk: el.closest('.nw-desk')!.clientWidth }
    })
    const mm = (box: Rect): number[] => [box.left - sheet.left, box.top - sheet.top, box.right - sheet.left, box.bottom - sheet.top].map((at) => Math.round(at * sheet.per))
    return { mark: mm(mark), word: mm(word), lines: sheet.lines, across: sheet.width / sheet.desk }
  }
  const [before, was] = [await note(), await seen()]
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 1000 }]) {
    await page.setViewportSize(size)
    await expect.poll(async () => (await seen()).across).toBeLessThanOrEqual(1)
    await page.waitForTimeout(900)
    const now = await seen()
    expect(now.lines).toBe(was.lines)
    for (const [is, then] of [[now.mark, was.mark], [now.word, was.word]] as const) is.forEach((at, i) => expect(Math.abs(at - then[i]!)).toBeLessThanOrEqual(1))
    expect(await note()).toBe(before)
  }
})
