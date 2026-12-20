// The editor like Word what is chosen shows only its words, never the blank
// space beside them; a click on bare paper puts the caret on the nearest line;
// a click on words with the Select tool puts the caret there, and with Shift
// chooses the block under it; and a key typed while nothing has the caret goes
// where it last was.
import { expect, test, type Page } from './fixtures.js'
import { chooseTool } from './shell.js'

test.use({ viewport: { width: 1280, height: 1000 } })

async function start(page: Page): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
}

/** Three short lines, as in a screenshot. */
async function threeLines(page: Page): Promise<void> {
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.type('Alpha beta gamma')
  await page.keyboard.press('Enter')
  await page.keyboard.type('gh')
  await page.keyboard.press('Enter')
  await page.keyboard.type('g')
}

type Box = { left: number; top: number; right: number; bottom: number }

/** Where a text block's words are drawn on the screen. */
function wordsOf(page: Page, text: string): Promise<Box> {
  return page.evaluate((text) => {
    const block = [...document.querySelectorAll<HTMLElement>('.nw-frame [data-id]')].find((el) => el.textContent === text)!
    const range = document.createRange()
    range.selectNodeContents(block)
    const r = range.getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }, text)
}

function texts(page: Page): Promise<string[]> {
  return page.evaluate(() => window.__shellnote!.doc.block.list().flatMap((b) => (b.type === 'text' ? [(b as { md: string }).md] : [])))
}

function idOf(page: Page, text: string): Promise<string> {
  return page.evaluate((text) => window.__shellnote!.doc.block.list().find((b) => b.type === 'text' && (b as { md: string }).md === text)!.id, text)
}

async function useTool(page: Page, name: 'Type' | 'Select'): Promise<void> {
  await chooseTool(page, name === 'Type' ? 'type' : 'select')
}

test('lines chosen whole by a Select box show only their words, not the blank space beside them', async ({ page }) => {
  await start(page)
  await threeLines(page)
  const gh = await wordsOf(page, 'gh')
  const g = await wordsOf(page, 'g')
  const frame = (await page.locator('.nw-frame').first().boundingBox())!
  await useTool(page, 'Select')
  await page.mouse.move(gh.left - 6, gh.top - 4)
  await page.mouse.down()
  await page.mouse.move(gh.left + 60, g.bottom + 4, { steps: 5 })
  await page.mouse.up()
  const chosen = await page.evaluate(() => window.__shellnote!.store.selection.blocks)
  expect(chosen).toEqual([await idOf(page, 'gh'), await idOf(page, 'g')])
  // Each highlight ends where its words end, far from the frame's right edge.
  const marks = await page.locator('.nw-chosen-words').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right))
  expect(marks).toHaveLength(2)
  expect(marks[0]!).toBeLessThan(gh.right + 2)
  expect(marks[1]!).toBeLessThan(g.right + 2)
  expect(Math.max(...marks)).toBeLessThan(frame.x + frame.width / 2)
  await expect(page.locator('.nw-frame [data-chosen]')).toHaveCount(0)
})

test('with Type, a click on bare paper puts the caret on the nearest line: beside a line at its start or end, below the text at its end', async ({ page }) => {
  await start(page)
  await threeLines(page)
  const frame = (await page.locator('.nw-frame').first().boundingBox())!
  const sheet = (await page.locator('.nw-page').first().boundingBox())!
  const alpha = await wordsOf(page, 'Alpha beta gamma')
  const gh = await wordsOf(page, 'gh')
  // In the left margin, level with the second line: its start.
  await page.mouse.click((sheet.x + frame.x) / 2, (gh.top + gh.bottom) / 2)
  await page.keyboard.type('X')
  // In the right margin, level with the first line: its end.
  await page.mouse.click((frame.x + frame.width + sheet.x + sheet.width) / 2, (alpha.top + alpha.bottom) / 2)
  await page.keyboard.type('Y')
  // Well below the text: the end of the last line.
  await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height + 150)
  await page.keyboard.type('Z')
  expect(await texts(page)).toEqual(['Alpha beta gammaY', 'Xgh', 'gZ'])
  await expect(page.locator('.nw-draft')).toHaveCount(0)
})

test('with Type, a double-click on bare paper starts a text there, as in Word and OneNote; a single click still goes to the nearest line', async ({ page }) => {
  await start(page)
  await threeLines(page)
  const frame = (await page.locator('.nw-frame').first().boundingBox())!
  const spot = { x: frame.x + 160, y: frame.y + frame.height + 220 }
  await page.mouse.dblclick(spot.x, spot.y)
  await expect(page.locator('.nw-draft')).toHaveCount(1)
  await page.keyboard.type('Over here')
  await expect.poll(() => texts(page)).toEqual(['Alpha beta gamma', 'gh', 'g', 'Over here'])
  // A text of its own, its first line on the spot.
  const made = await wordsOf(page, 'Over here')
  expect(Math.abs(made.left - spot.x)).toBeLessThan(8)
  expect(made.top).toBeLessThan(spot.y)
  expect(made.bottom).toBeGreaterThan(spot.y)
  await expect(page.locator('.nw-frame')).toHaveCount(2)
})

test('with Select, a click on words puts the caret there with Type back in hand; Shift+click chooses the block under it or lets it go, and Delete removes it in one undo step', async ({ page }) => {
  await start(page)
  await threeLines(page)
  const gh = await wordsOf(page, 'gh')
  const g = await wordsOf(page, 'g')
  const [ghId, gId] = [await idOf(page, 'gh'), await idOf(page, 'g')]
  const chosen = () => page.evaluate(() => ({ blocks: window.__shellnote!.store.selection.blocks, kind: window.__shellnote!.store.selectionKind }))
  await useTool(page, 'Select')
  // As in Word: the caret goes where the click is, and the keys type there at once.
  await page.mouse.click(gh.left + 1, (gh.top + gh.bottom) / 2)
  await expect(page.locator('.nw-desk')).toHaveAttribute('data-tool', 'type')
  expect((await chosen()).kind).toBe('text')
  await page.keyboard.type('X')
  expect(await texts(page)).toEqual(['Alpha beta gamma', 'Xgh', 'g'])
  await page.keyboard.press('Control+z')
  expect(await texts(page)).toEqual(['Alpha beta gamma', 'gh', 'g'])
  // With Shift, a click chooses the block under it, adds another, or lets one go.
  await useTool(page, 'Select')
  await page.keyboard.down('Shift')
  await page.mouse.click(gh.left + 3, (gh.top + gh.bottom) / 2)
  expect(await chosen()).toEqual({ blocks: [ghId], kind: 'objects' })
  await expect(page.locator('.nw-chosen-words')).toHaveCount(1)
  await page.mouse.click(g.left + 2, (g.top + g.bottom) / 2)
  expect((await chosen()).blocks).toEqual([ghId, gId])
  await page.mouse.click(gh.left + 3, (gh.top + gh.bottom) / 2)
  await page.keyboard.up('Shift')
  expect((await chosen()).blocks).toEqual([gId])
  await page.keyboard.press('Delete')
  expect(await texts(page)).toEqual(['Alpha beta gamma', 'gh'])
  await page.keyboard.press('Control+z')
  expect(await texts(page)).toEqual(['Alpha beta gamma', 'gh', 'g'])
})

test('a key typed while nothing has the caret goes where the caret last was, with the pen in hand too; after a press elsewhere in the app it stays out of the note', async ({ page }) => {
  await start(page)
  await threeLines(page)
  const frame = (await page.locator('.nw-frame').first().boundingBox())!
  const sheet = (await page.locator('.nw-page').first().boundingBox())!
  const gh = await wordsOf(page, 'gh')
  const text = page.locator('.nw-frame .ProseMirror').first()
  // The caret at the end of "gh", then a press beside the page: nothing has the caret, which shows grey where it was.
  await page.mouse.click((frame.x + frame.width + sheet.x + sheet.width) / 2, (gh.top + gh.bottom) / 2)
  await page.mouse.click(sheet.x - 30, sheet.y + 200)
  await expect(text).not.toBeFocused()
  await expect(page.locator('.nw-last-caret')).toHaveCount(1)
  await page.keyboard.type('Z')
  expect(await texts(page)).toEqual(['Alpha beta gamma', 'ghZ', 'g'])
  await expect(text).toBeFocused()
  // With the pen in hand, a key typed brings Type back and goes to the caret.
  await chooseTool(page, 'pen')
  await expect(page.locator('.nw-desk')).toHaveAttribute('data-tool', 'pen')
  await page.keyboard.type('!')
  await expect(page.locator('.nw-desk')).toHaveAttribute('data-tool', 'type')
  expect(await texts(page)).toEqual(['Alpha beta gamma', 'ghZ!', 'g'])
  // After a press on the status line, which is not the note's, a key typed changes nothing.
  await page.locator('.sh-status .sh-kind').click()
  await expect(text).not.toBeFocused()
  await page.keyboard.type('Q')
  expect(await texts(page)).toEqual(['Alpha beta gamma', 'ghZ!', 'g'])
})
