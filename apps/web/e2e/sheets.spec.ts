// The note's sheets in a real browser: the note's menu (its kind, its pages, its paper, export), the seamless view
// with the margins between pages folded away, a pen's line drawn across a hidden page line moving whole to the next
// page, a text note shown seamless without paper, and dark paper in the dark theme.
import { expect, test, type Page } from './fixtures.js'
import { chooseTool, penRow } from './shell.js'

/** A choice of the note's menu: a line of its first level, then one of the choices it opens. */
/** Lines typed into the terminal, each answered, then the terminal closed. */
async function terminal(page: Page, ...lines: string[]): Promise<void> {
  await page.keyboard.press('Control+Shift+P')
  const box = page.getByRole('textbox', { name: 'Terminal line' })
  const outputs = page.locator('.nw-terminal-out')
  for (const line of lines) {
    const before = await outputs.count()
    await box.fill(line)
    await box.press('Enter')
    await expect(outputs).toHaveCount(before + 1)
  }
  await box.press('Escape')
}

async function choose(page: Page, line: 'Kind' | 'Page' | 'Paper', choice: string): Promise<void> {
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: line, exact: true }).click()
  await page.getByRole(line === 'Paper' ? 'menuitem' : 'menuitemradio', { name: choice, exact: true }).click()
}

test("the note's menu shows what the note is, its pages and its paper, and opens each in itself", async ({ page }) => {
  await page.goto('/?sample=long')
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Kind', exact: true })).toContainText('Mixed')
  await expect(page.getByRole('menuitem', { name: 'Page', exact: true })).toContainText('A4 · pages')
  await expect(page.getByRole('menuitem', { name: 'Paper', exact: true })).toContainText('Blank')
  await expect(page.getByRole('menuitem', { name: 'Cover picture', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Export', exact: true })).toBeVisible()
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await expect(page.getByRole('menuitemradio', { name: 'Pages A4', exact: true })).toHaveAttribute('aria-checked', 'true')
  // Pages are always upright: there is no way up to choose.
  await expect(page.getByRole('menuitemradio', { name: 'Pages across', exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Back to This note', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Kind', exact: true })).toBeVisible()
})

test('seamless: the same pages as one sheet, no page buttons, the margins between them folded away; and back', async ({ page }) => {
  await page.goto('/?sample=long')
  const pages = page.locator('.nw-pages')
  await expect(page.getByRole('button', { name: 'Add a page', exact: true })).toBeVisible()
  await choose(page, 'Page', 'No page breaks')
  await expect(pages).toHaveAttribute('data-view', 'seamless')
  await expect(page.locator('.nw-page-slot')).toHaveCount(30)
  await expect(page.getByRole('button', { name: 'Add a page', exact: true })).toHaveCount(0)
  await expect(page.locator('.nw-page-bar')).toHaveCount(0)
  // Each page between two shows 257 mm of its 297: 20 mm of margin folded away above and below, at whatever zoom the
  // sheet is fitted to.
  const middle = (await page.locator('.nw-page-slot').nth(1).boundingBox())!
  expect(middle.height / middle.width).toBeCloseTo(257 / 210, 3)
  // No gap: the second page starts where the first ends.
  const [one, two] = [(await page.locator('.nw-page-slot').nth(0).boundingBox())!, (await page.locator('.nw-page-slot').nth(1).boundingBox())!]
  expect(two.y).toBeCloseTo(one.y + one.height, 0)
  await choose(page, 'Page', 'Pages, one below another')
  await expect(pages).not.toHaveAttribute('data-view', 'seamless')
  await expect(page.getByRole('button', { name: 'Add a page', exact: true })).toBeVisible()
  // One undo takes the view back.
  await choose(page, 'Page', 'No page breaks')
  await page.keyboard.press('Control+z')
  await expect(pages).not.toHaveAttribute('data-view', 'seamless')
})

test('one sheet opens as wide as the notes, under the tool bar, with no edge; it follows the window, up to 150 %, until zoomed by hand', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?sample=endless')
  await expect(page.locator('.nw-pages[data-long]')).toBeVisible()
  const desk = page.locator('.nw-desk')
  const zoom = page.getByRole('button', { name: 'Zoom', exact: true })
  /** The sheet's place on the desk, and the desk's width inside the room kept for its scroll bar. */
  const sheet = async (): Promise<{ left: number; top: number; width: number; room: number }> => {
    const [box, area] = [(await page.locator('.nw-page-slot').boundingBox())!, (await desk.boundingBox())!]
    return { left: box.x - area.x, top: box.y - area.y, width: box.width, room: await desk.evaluate((el) => el.clientWidth) }
  }
  const fitted = async (): Promise<boolean> => {
    const now = await sheet()
    return now.room - now.width >= 0 && now.room - now.width < 1 && now.left < 1
  }
  // From the desk's left edge to its scroll bar, and from its top, right under the tool bar.
  await expect.poll(fitted).toBe(true)
  expect((await sheet()).top).toBe(0)
  const bar = (await page.locator('.nw-bar[data-bar="tools"]').boundingBox())!
  expect(Math.abs(bar.y + bar.height - (await desk.boundingBox())!.y)).toBeLessThan(1)
  // No edge: round the sheet is the paper's own colour.
  const paper = await page.locator('.nw-page').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(await desk.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(paper)
  await zoom.click()
  await expect(page.getByRole('menuitemradio', { name: 'Fit width', exact: true })).toHaveAttribute('aria-checked', 'true')
  await zoom.click()

  // The window narrower: the sheet as wide as the desk again.
  const wide = (await sheet()).width
  await page.setViewportSize({ width: 1000, height: 900 })
  await expect.poll(async () => (await sheet()).width).toBeLessThan(wide - 100)
  await expect.poll(fitted).toBe(true)

  // A zoom by hand stays as the window changes, until Fit width is chosen again.
  await zoom.click()
  await page.getByRole('menuitem', { name: 'Zoom out', exact: true }).click()
  const hand = await zoom.textContent()
  const room = (await sheet()).room
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect.poll(async () => (await sheet()).room).toBeGreaterThan(room + 100)
  expect(await zoom.textContent()).toBe(hand)
  expect(await fitted()).toBe(false)
  await zoom.click()
  await page.getByRole('menuitemradio', { name: 'Fit width', exact: true }).click()
  await expect.poll(fitted).toBe(true)

  // A window wider than the paper at 150 %: the sheet at 150 %, in the middle.
  await page.setViewportSize({ width: 2200, height: 900 })
  await expect(zoom).toHaveText('150%')
  const middle = await sheet()
  expect(middle.width).toBeCloseTo((1.5 * 210 * 96) / 25.4, 0)
  expect(Math.abs(middle.left - (middle.room - middle.left - middle.width))).toBeLessThan(1)
})

test('whole pages show at their actual size, on the desk, with no Fit width', async ({ page }) => {
  await page.goto('/?sample=long')
  const zoom = page.getByRole('button', { name: 'Zoom', exact: true })
  await expect(zoom).toHaveText('100%')
  await expect.poll(async () => (await page.locator('.nw-page-slot').first().boundingBox())!.width).toBeCloseTo((210 * 96) / 25.4, 0)
  const desk = await page.locator('.nw-desk').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(desk).not.toBe(await page.locator('.nw-page').first().evaluate((el) => getComputedStyle(el).backgroundColor))
  await zoom.click()
  await expect(page.getByRole('menuitem', { name: 'Actual size', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitemradio', { name: 'Fit width', exact: true })).toHaveCount(0)
})

test('a line drawn across a hidden page line moves whole to the top of the next page', async ({ page }) => {
  await page.goto('/?sample=long')
  await choose(page, 'Page', 'No page breaks')
  await chooseTool(page, 'pen')
  // Where the first page's writing area ends and the second's begins, on the screen.
  const fold = (await page.locator('.nw-page-slot').nth(1).boundingBox())!
  await page.locator('.nw-desk').evaluate((el, y) => {
    el.scrollTop += y - el.getBoundingClientRect().top - 200
  }, fold.y)
  const seam = (await page.locator('.nw-page-slot').nth(1).boundingBox())!
  await page.mouse.move(seam.x + 300, seam.y - 25)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(seam.x + 300 + i * 5, seam.y - 25 + i * 5)
  await page.mouse.up()
  const ink = page.locator('.nw-box[data-free="ink"]')
  await expect(ink).toHaveCount(1)
  // On the second page, its top at the top of the writing area (20 mm, less the pen's half width).
  await expect(ink.locator('xpath=ancestor::*[contains(@class,"nw-page")][1]')).toHaveAttribute('data-page', 'p2')
  expect(Number.parseFloat(await ink.evaluate((el) => (el as HTMLElement).style.top))).toBeCloseTo(20, 0)
})

test('a page size for every page, upright, the column fitted to it; pages made across before are turned upright by a size', async ({ page }) => {
  await page.goto('/?sample=physics')
  const slot = page.locator('.nw-page-slot').first()
  await choose(page, 'Page', 'Pages A5')
  await expect.poll(async () => (await slot.boundingBox())!.width).toBeCloseTo((148 / 25.4) * 96, 0)
  // A note made when pages could lie across: its menu says so, no size is ticked, and choosing one turns them upright.
  await page.evaluate(() => {
    const store = window.__shellnote!.store
    store.apply(store.doc.pages.map((id) => ({ op: 'update' as const, id, set: { w: 21000, h: 14800 } })), { origin: 'toolbar' })
  })
  await expect.poll(async () => (await slot.boundingBox())!.width).toBeCloseTo((210 / 25.4) * 96, 0)
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Page', exact: true })).toContainText('A5 across')
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await expect(page.getByRole('menuitemradio', { name: 'Pages A5', exact: true })).not.toHaveAttribute('aria-checked', 'true')
  await page.getByRole('menuitemradio', { name: 'Pages A5', exact: true }).click()
  await expect.poll(async () => (await slot.boundingBox())!.width).toBeCloseTo((148 / 25.4) * 96, 0)
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Page', exact: true })).toContainText('A5 · pages')
})

test('a text note shown seamless has no paper; dark paper is a choice in the dark theme, and printing stays white', async ({ page }) => {
  await page.goto('/?sample=long')
  await choose(page, 'Kind', 'Text note')
  await choose(page, 'Page', 'No page breaks')
  await expect(page.locator('.nw-pages')).toHaveAttribute('data-paperless', '')
  await expect(page.locator('html')).toHaveAttribute('data-paperless', '')
  expect(await page.locator('.nw-page').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
  await choose(page, 'Kind', 'Mixed note')
  await expect(page.locator('html')).not.toHaveAttribute('data-paperless', '')

  // The dark theme and dark paper, by the commands Settings' own buttons call: a sample note is left behind by going to
  // another screen, Settings' tab too, so it is asked for here (Appearance's buttons are the library tests').
  await terminal(page, 'settings.theme look=dark', 'settings.paper on=true')
  await expect(page.locator('html')).toHaveAttribute('data-paper', 'dark')
  expect(await page.locator('.nw-page').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(39, 39, 39)')
  // A table's first row, and the ground under code, are in the paper's own colours, and print in white paper's.
  const tint = (of: string): Promise<string> => page.locator(of).first().evaluate((el) => getComputedStyle(el).getPropertyValue('--nw-grid-head').trim())
  expect(await tint('.nw-page')).toBe('#333333')
  // The print window's pages, all of them, are white whatever the screen shows; they go when it closes.
  await page.evaluate(() => {
    window.print = () => undefined
  })
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await expect(page.locator('.nw-print .nw-print-page')).toHaveCount(30)
  await page.emulateMedia({ media: 'print' })
  expect(await page.locator('.nw-print .nw-page').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)')
  expect(await tint('.nw-print .nw-page')).toBe('#f1f4f8')
  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page.locator('.nw-print')).toHaveCount(0)
})

test("a sketch takes the pen in hand, and says in the status line that its sheet grows; a text note takes typing", async ({ page }) => {
  await page.goto('/?sample=long')
  const status = page.locator('.sh-status')
  await expect(status.locator('.sh-kind')).toHaveText('Mixed')
  await choose(page, 'Kind', 'Sketch note')
  await expect(penRow(page)).toBeVisible()
  await expect(page.locator('.nw-desk')).toHaveAttribute('data-tool', 'pen')
  await choose(page, 'Page', 'One growing sheet')
  await expect(status.locator('.sh-kind')).toHaveText('Sketch · growing sheet')
  await expect(status).toContainText('Blank')
  await choose(page, 'Kind', 'Text note')
  await expect(page.locator('.nw-desk')).toHaveAttribute('data-tool', 'type')
  await expect(status.locator('.sh-kind')).toHaveText('Text · no page breaks')
})

test("a line drawn in a page's top margin, down into the writing area, stays where it is drawn", async ({ page }) => {
  await page.goto('/?sample=long')
  await choose(page, 'Kind', 'Sketch note')
  await choose(page, 'Page', 'One growing sheet')
  const sheet = (await page.locator('.nw-page').first().boundingBox())!
  // From 8 mm below the sheet's top edge, 30 mm down: across the top margin's edge (20 mm).
  const mm = sheet.width / 210
  await page.mouse.move(sheet.x + 300, sheet.y + 8 * mm)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(sheet.x + 300 + i * 6, sheet.y + (8 + i * 3) * mm)
  await page.mouse.up()
  const ink = page.locator('.nw-box[data-free="ink"]')
  await expect(ink).toHaveCount(1)
  const first = (await page.locator('.nw-page').first().getAttribute('data-page')) ?? ''
  await expect(ink.locator('xpath=ancestor::*[contains(@class,"nw-page")][1]')).toHaveAttribute('data-page', first)
  expect(Number.parseFloat(await ink.evaluate((el) => (el as HTMLElement).style.top))).toBeLessThan(10)
})
