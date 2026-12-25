// The caret where it was left: a note opened again has it there, in sight and ready to type at; on a touch screen it is
// only shown, and a box being typed in keeps the keys.
import { expect, test, type Page } from './fixtures.js'
import { toLibrary } from './shell.js'

const card = (page: Page, title: string) => page.locator('.home').getByRole('button', { name: new RegExp(title, 'u') }).first()

async function noteOf(page: Page, title: string, lines: number): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  const field = page.getByRole('textbox', { name: 'Title' })
  await field.fill(title)
  await field.press('Enter')
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.evaluate((n) => {
    const { store } = window.__shellnote!
    const frame = store.doc.page[store.doc.pages[0]!]!.free[0]!
    store.apply(Array.from({ length: n }, (_, i) => ({ op: 'add', block: { id: `line${String(i).padStart(4, '0')}`, r: 0, type: 'text', role: 'p', indent: 0, parent: frame, md: `Line ${i} of the note` } })) as never)
  }, lines)
}
/** The caret's line and how far into it, by the browser itself. */
const caret = (page: Page): Promise<{ line: string | undefined; at: number }> =>
  page.evaluate(() => {
    const { anchorNode, anchorOffset } = getSelection()!
    return { line: anchorNode?.parentElement?.closest<HTMLElement>('.nw-text')?.dataset.id, at: anchorOffset }
  })
/** Wait until the library keeps the note as it is now, a moment after its last change: loaded again before, it is the one from before. */
const noteKept = (page: Page) => page.waitForFunction(() => window.__shellnote !== undefined && window.__shellnote.keptRev === window.__shellnote.doc.rev)
/** What is kept of it, once written down. */
const written = (page: Page): Promise<string> => page.evaluate(() => localStorage.getItem('shellnote:caret-places') ?? '')

test('a note opened again has the caret where it was, far down and in sight, and typing goes on there', async ({ page }) => {
  await noteOf(page, 'Waves', 160)
  await page.getByText('Line 140 of the note').scrollIntoViewIfNeeded()
  await page.getByText('Line 140 of the note').click({ position: { x: 30, y: 8 } })
  await page.keyboard.press('Home')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await expect.poll(() => written(page)).toContain('"line0140",5]')
  await toLibrary(page)
  await card(page, 'Waves').click()
  await expect.poll(() => caret(page)).toEqual({ line: 'line0140', at: 4 })
  await expect(page.locator('.nw-text[data-id="line0140"]')).toBeInViewport()
  await page.keyboard.type('!')
  await expect(page.locator('.nw-text[data-id="line0140"]')).toHaveText('Line! 140 of the note')
  // And after the page itself is loaded again.
  await expect.poll(() => written(page)).toContain('"line0140",6]')
  await noteKept(page)
  await page.reload()
  await expect.poll(() => caret(page)).toEqual({ line: 'line0140', at: 5 })
  await expect(page.locator('.nw-text[data-id="line0140"]')).toBeInViewport()
})

test('each note has its own, a line gone leaves the note as it opens, and a sample keeps none', async ({ page }) => {
  await noteOf(page, 'One', 5)
  await page.getByText('Line 3 of the note').click()
  await page.keyboard.press('Home')
  await expect.poll(() => written(page)).toContain('"line0003",1]')
  await noteOf(page, 'Two', 5)
  await page.getByText('Line 1 of the note').click()
  await page.keyboard.press('Home')
  await expect.poll(() => written(page)).toContain('"line0001",1]')
  await page.getByRole('tab', { name: 'One' }).click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('One')
  await expect.poll(() => caret(page)).toEqual({ line: 'line0003', at: 0 })
  await page.getByRole('tab', { name: 'Two' }).click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Two')
  await expect.poll(() => caret(page)).toEqual({ line: 'line0001', at: 0 })
  // Its line taken away: no caret, and nothing wrong.
  await page.evaluate(() => {
    const { store } = window.__shellnote!
    ;(document.activeElement as HTMLElement).blur()
    store.apply([{ op: 'remove', id: 'line0001' }] as never)
  })
  await page.getByRole('tab', { name: 'One' }).click()
  await expect.poll(() => caret(page)).toEqual({ line: 'line0003', at: 0 })
  await page.getByRole('tab', { name: 'Two' }).click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Two')
  await expect(page.getByText('Line 2 of the note')).toBeVisible()
  await page.goto('/?sample=physics')
  await page.getByText('An object at rest').click()
  await page.keyboard.type('x')
  await page.waitForTimeout(600)
  // The two notes', and no more.
  expect(JSON.parse(await written(page))).toHaveLength(2)
})

test('a box being typed in keeps the keys when it opens a note', async ({ page }) => {
  await noteOf(page, 'Tides', 5)
  await page.getByText('Line 2 of the note').click()
  await expect.poll(() => written(page)).toContain('line0002')
  await toLibrary(page)
  await page.keyboard.press('Control+Shift+P')
  const line = page.getByRole('textbox', { name: 'Terminal line' })
  await line.fill('note.open Tides')
  await line.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Tides')
  await page.waitForTimeout(300)
  await expect(line).toBeFocused()
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 820, height: 1000 } })
  test('the place is shown grey, with no keyboard asked for', async ({ page }) => {
    await noteOf(page, 'Tablet', 120)
    await page.getByText('Line 100 of the note').scrollIntoViewIfNeeded()
    await page.getByText('Line 100 of the note').tap()
    await expect.poll(() => written(page)).toContain('line0100')
    await noteKept(page)
    await page.reload()
    await expect(page.locator('.nw-last-caret')).toBeInViewport()
    await expect(page.locator('.nw-text[data-id="line0100"]')).toBeInViewport()
    expect(await page.evaluate(() => document.activeElement?.closest('.ProseMirror') === null || document.activeElement === document.body)).toBe(true)
  })
})
