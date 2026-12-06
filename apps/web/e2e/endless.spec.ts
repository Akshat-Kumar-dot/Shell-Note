// A note that is one endless sheet (?sample=endless: a note of two pages joined into one, as a note made before is when
// it becomes Endless). It is written anywhere, its margins too, and nothing jumps: a line drawn across where page 1
// would end stays where it is drawn. The sheet grows down as text is typed at its foot, and to the right as well when it
// is endless across. A text that ran over the two pages is one text, in one editor, so ↓, Backspace and a selection
// run on where the pages met. While the sheet is built, ?endless turns its switch on in the browser: new text notes are
// one endless sheet, and new sketches endless across too, until ?endless=off.
import { expect, test, type Page } from './fixtures.js'
import { chooseTool, toLibrary } from './shell.js'

test.use({ viewport: { width: 1280, height: 1000 } })

type Ink = { id: string; x: number; y: number; w: number; h: number; strokes: { pts: number[] }[] }

/** Every ink block of the note. */
const inks = (page: Page): Promise<Ink[]> => page.evaluate(() => window.__shellnote!.doc.block.list().filter((block) => block.type === 'ink') as unknown as Ink[])

/** The sheet's size as it is drawn, in millimetres. */
const sheetSize = (page: Page): Promise<{ w: number; h: number }> =>
  page.locator('.nw-page').evaluate((el) => ({ w: Number.parseFloat((el as HTMLElement).style.width), h: Number.parseFloat((el as HTMLElement).style.height) }))

/** How far the things on the sheet reach to the right, in millimetres: what is not text, or the text's column. */
const reach = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const doc = window.__shellnote!.doc
    const sheet = doc.page[doc.pages[0]!]!
    return Math.max(...sheet.free.map((id) => doc.block.get(id) as unknown as { x: number; w: number }).map((block) => (block.x + block.w) / 100))
  })

/** A wavy line across, as handwriting goes: never straight. */
const wave = (x: number, y: number, length: number): [number, number][] => Array.from({ length: 31 }, (_, i) => [x + (length * i) / 30, y + 3 * Math.sin(i / 2.5)])

/** Write through points (millimetres on the sheet) with the mouse, as a hand does, the middle of them scrolled into view first. */
async function write(page: Page, points: readonly [number, number][]): Promise<void> {
  const [midX, midY] = points[Math.floor(points.length / 2)]!
  await page.locator('.nw-desk').evaluate(
    (desk, [x, y]) => {
      const sheet = desk.querySelector<HTMLElement>('.nw-page')!
      const box = sheet.getBoundingClientRect()
      const per = box.width / Number.parseFloat(sheet.style.width)
      const view = desk.getBoundingClientRect()
      desk.scrollLeft += box.left + x! * per - (view.left + desk.clientWidth / 2)
      desk.scrollTop += box.top + y! * per - (view.top + desk.clientHeight / 2)
    },
    [midX, midY],
  )
  const box = (await page.locator('.nw-page').boundingBox())!
  const per = box.width / (await sheetSize(page)).w
  const screen = points.map(([x, y]) => ({ x: box.x + x * per, y: box.y + y * per }))
  await page.mouse.move(screen[0]!.x, screen[0]!.y)
  await page.mouse.down()
  for (const pt of screen.slice(1)) await page.mouse.move(pt.x, pt.y)
  await page.mouse.up()
}

/**
 * Wait until the editor has taken in where a key put the caret: the browser says so a moment after the key, and a key
 * pressed before then acts where the caret was (a person cannot press two keys that fast).
 */
const caretTaken = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))))

/** The block the caret or the selection's focus is in. */
const caretIn = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => {
    const node = window.getSelection()!.focusNode
    const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null)
    return element?.closest<HTMLElement>('[data-id]')?.dataset.id
  })

async function open(page: Page): Promise<void> {
  await page.goto('/?sample=endless')
  await expect(page.locator('.nw-pages[data-long]')).toBeVisible()
  await expect(page.locator('.nw-page')).toHaveCount(1)
}

test('a line drawn across where page 1 would end stays where it is drawn, and the note stays one sheet', async ({ page }) => {
  await open(page)
  await chooseTool(page, 'pen')
  // Across 297 mm, the foot of page 1's paper, in its bottom margin and on into where page 2 would begin.
  await write(page, wave(40, 297, 60))
  await expect.poll(async () => (await inks(page)).length).toBe(1)
  const [ink] = await inks(page)
  const ys = ink!.strokes.flatMap((stroke) => stroke.pts.filter((_, i) => i % 3 === 1).map((y) => (ink!.y + y) / 100))
  // From some 294 to 300 mm down, as drawn (the pen's smoothing rounds the wave's crests a little).
  expect(Math.min(...ys)).toBeGreaterThan(293)
  expect(Math.min(...ys)).toBeLessThan(295.5)
  expect(Math.max(...ys)).toBeGreaterThan(298.5)
  expect(Math.max(...ys)).toBeLessThan(301)
  // Nothing moved it to a page of its own, now or once the pen was lifted.
  await page.waitForTimeout(300)
  expect((await inks(page))[0]).toEqual(ink)
  expect(await page.evaluate(() => window.__shellnote!.doc.pages.length)).toBe(1)
})

test('the sheet grows as text is typed at its foot, in the one text, and the status line counts no pages', async ({ page }) => {
  await open(page)
  await expect(page.locator('.sh-status')).toContainText('endless')
  await expect(page.locator('.sh-status')).not.toContainText(/\bpages?\b/u)
  const before = await sheetSize(page)
  await page.locator('.nw-page .ProseMirror > [data-id]').last().click()
  await page.keyboard.press('End')
  for (let i = 1; i <= 12; i++) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(`Line typed at the foot, ${i}.`)
  }
  // Twelve lines more, some 6 mm each: the sheet as much taller, with its room to go on below them.
  await expect.poll(async () => (await sheetSize(page)).h).toBeGreaterThan(before.h + 60)
  const frames = await page.evaluate(() => window.__shellnote!.doc.block.list().filter((block) => block.type === 'frame').length)
  expect(frames).toBe(1)
  expect(await page.evaluate(() => window.__shellnote!.doc.pages.length)).toBe(1)
})

test('endless across: the sheet grows to the right as things are put near its edge; as wide as the paper, it keeps what is on it', async ({ page }) => {
  await open(page)
  // As wide as the paper: the text's column, 20 to 190 mm, fits it.
  expect((await sheetSize(page)).w).toBe(210)
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Endless across', exact: true }).click()
  // As far as what lies on it reaches, and a third of the paper's width more to go on.
  await expect.poll(async () => (await sheetSize(page)).w).toBeCloseTo(190 + 70, 0)
  await expect(page.locator('.sh-status')).toContainText('endless across')
  await chooseTool(page, 'pen')
  // A timeline written on to the right, a stroke at a time, each from the sheet as it then is to past its edge.
  for (const from of [150, 230, 300]) {
    expect(from).toBeLessThan((await sheetSize(page)).w - 10)
    await write(page, wave(from, 60, 70))
    await expect.poll(() => reach(page)).toBeGreaterThan(from + 69)
    await expect.poll(async () => (await sheetSize(page)).w - (await reach(page))).toBeCloseTo(70, 0)
  }
  expect(await reach(page)).toBeGreaterThan(369)
  // As wide as the paper again: no room past what lies on it, and nothing on it hidden or moved.
  const drawn = await inks(page)
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'As wide as the paper', exact: true }).click()
  await expect.poll(async () => (await sheetSize(page)).w).toBeCloseTo(await reach(page), 0)
  expect(await inks(page)).toEqual(drawn)
})

test('a text that ran over two pages is one text: ↓, Backspace and a selection run on where the pages met', async ({ page }) => {
  await open(page)
  await expect(page.locator('.nw-page .ProseMirror')).toHaveCount(1)
  // The room kept where page 1 ended, between its last line and the paragraph that had gone whole onto page 2.
  const room = page.locator('.nw-above')
  await expect(room).toHaveCount(1)
  const [last, moved] = await room.evaluate((el) => [(el.previousElementSibling as HTMLElement).dataset.id!, (el.nextElementSibling as HTMLElement).dataset.id!])
  const words = (id: string): Promise<string> => page.evaluate((block) => (window.__shellnote!.doc.block.get(block) as unknown as { md: string }).md, id)
  const [lastWords, movedWords] = [await words(last!), await words(moved!)]
  // ↓ from the end of page 1's last line goes on to the next line.
  await page.locator(`[data-id="${last}"]`).click()
  await page.keyboard.press('End')
  await caretTaken(page)
  await page.keyboard.press('ArrowDown')
  await caretTaken(page)
  expect(await caretIn(page)).toBe(moved)
  // Backspace at its start takes the room out first, then joins the two paragraphs: one undo step each.
  await page.keyboard.press('Home')
  await caretTaken(page)
  await page.keyboard.press('Backspace')
  await expect(room).toHaveCount(0)
  expect(await page.evaluate((id) => (window.__shellnote!.doc.block.get(id) as unknown as { above?: number }).above ?? null, moved)).toBeNull()
  await caretTaken(page)
  await page.keyboard.press('Backspace')
  await expect.poll(() => page.evaluate((id) => window.__shellnote!.doc.block.get(id) === undefined, moved)).toBe(true)
  expect(await words(last!)).toBe(lastWords + movedWords)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect(room).toHaveCount(1)
  expect(await words(last!)).toBe(lastWords)
  expect(await words(moved!)).toBe(movedWords)
  // A selection runs on from page 1's last line into the paragraph below the room.
  await page.locator(`[data-id="${last}"]`).click()
  await page.keyboard.press('Home')
  await caretTaken(page)
  await page.keyboard.press('Shift+ArrowDown')
  await caretTaken(page)
  await page.keyboard.press('Shift+ArrowDown')
  await caretTaken(page)
  expect(await caretIn(page)).toBe(moved)
  const chosen = await page.evaluate(() => window.getSelection()!.toString())
  expect(chosen.startsWith(lastWords)).toBe(true)
  expect(chosen).toContain(movedWords.slice(0, 30))
})

/** A new note of a kind from the library's New menu, open: its first page as the note has it, then back to the library. */
async function made(page: Page, kind: 'Text note' | 'Sketch' | 'Mixed'): Promise<{ long: boolean; wide: boolean; bg: string; shown: boolean }> {
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: new RegExp(`^${kind}`, 'u') }).click()
  // The note the address opens, once it is the one on screen.
  await expect.poll(() => page.evaluate(() => window.__shellnote?.doc.id === location.hash.split('/')[2])).toBe(true)
  await expect(page.locator('.nw-page').first()).toBeVisible()
  const sheet = await page.evaluate(() => {
    const doc = window.__shellnote!.doc
    const first = doc.page[doc.pages[0]!]! as { long?: true; wide?: true; bg: string }
    return { long: first.long === true, wide: first.wide === true, bg: first.bg }
  })
  const shown = await page.locator('.nw-pages[data-long]').isVisible()
  await toLibrary(page)
  return { ...sheet, shown }
}

test('the switch: ?endless makes new text notes one endless sheet and new sketches endless across, in this browser, until ?endless=off', async ({ page }) => {
  await page.goto('/?endless')
  // Read once as the app starts, then taken out of the address, where it would make every move load the app again.
  await expect.poll(() => new URL(page.url()).search).toBe('')
  expect(await made(page, 'Text note')).toMatchObject({ long: true, wide: false, shown: true })
  // Kept in the browser, the address no longer asking.
  await page.goto('/#/')
  expect(await made(page, 'Sketch')).toEqual({ long: true, wide: true, bg: 'dots', shown: true })
  // A mixed note still starts as pages.
  expect(await made(page, 'Mixed')).toMatchObject({ long: false, shown: false })

  await page.goto('/?endless=off')
  await expect.poll(() => new URL(page.url()).search).toBe('')
  expect(await made(page, 'Text note')).toMatchObject({ long: false, shown: false })
  expect(await made(page, 'Sketch')).toMatchObject({ long: false, wide: false, bg: 'dots', shown: false })
})
