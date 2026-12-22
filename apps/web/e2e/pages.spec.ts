// A text too long for its page runs on over the pages after it, one text with one caret: its lines break from page to
// page, and typing, the arrows and Undo go through the pages as through any text.
import type { SizedPage } from '@shellnote/core'
import { expect, test, type Page } from './fixtures.js'

type Frame = { id: string; page: string; kids: string[]; next?: string; h: number }

function frames(page: Page): Promise<Frame[]> {
  return page.evaluate(() => {
    const doc = window.__shellnote!.doc
    return doc.pages.flatMap((id) => doc.page[id]!.free.map((free) => doc.block.get(free) as unknown as Frame).filter((b) => (b as unknown as { type: string }).type === 'frame'))
  })
}

function pageCount(page: Page): Promise<number> {
  return page.evaluate(() => window.__shellnote!.doc.pages.length)
}

test('lines past the bottom margin go on to a new page in the one text, the caret with them; Undo takes the page back', async ({ page }) => {
  await page.goto('/#/new')
  // Editable once it has checked that no other tab edits it.
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
  // About 36 lines fit on an A4 page; 45 do not.
  for (let n = 1; n <= 45; n++) {
    await page.keyboard.type(`Line ${n}`)
    if (n < 45) await page.keyboard.press('Enter')
  }
  await expect.poll(() => pageCount(page)).toBe(2)
  // One text still, its lines all there in order.
  const [text, ...others] = await frames(page)
  expect(others).toEqual([])
  const words = await page.evaluate((kids) => kids.map((kid) => (window.__shellnote!.doc.block.get(kid) as unknown as { md: string }).md), text!.kids)
  expect(words).toEqual(Array.from({ length: 45 }, (_, i) => `Line ${i + 1}`))
  // Its first lines lie on page 1, above its bottom margin, and the rest on page 2, from the top of its writing area.
  const papers = page.locator('.nw-page')
  const [one, two] = [(await papers.nth(0).boundingBox())!, (await papers.nth(1).boundingBox())!]
  const lines = await page.locator('.nw-frame [data-id]').evaluateAll((all) => all.map((el) => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom })))
  const mm = one.height / 297
  const onTwo = lines.findIndex((line) => line.top > one.y + one.height)
  expect(onTwo).toBeGreaterThan(30)
  expect(lines[onTwo - 1]!.bottom).toBeLessThanOrEqual(one.y + 277 * mm + 1)
  expect(lines[onTwo]!.top).toBeGreaterThanOrEqual(two.y + 20 * mm - 1)
  expect(lines[onTwo]!.top).toBeLessThan(two.y + 24 * mm)

  // Typing carries on where the caret is: at the end of the last line, on page two.
  await page.keyboard.type(' and more')
  const last = text!.kids.at(-1)!
  await expect.poll(() => page.evaluate((id) => (window.__shellnote!.doc.block.get(id) as unknown as { md: string }).md, last)).toBe('Line 45 and more')

  // Undo takes back the page with the typing that brought it, and it does not come again.
  for (let i = 0; i < 20 && (await pageCount(page)) > 1; i++) await page.keyboard.press('Control+z')
  expect(await pageCount(page)).toBe(1)
  await page.waitForTimeout(200)
  expect(await pageCount(page)).toBe(1)
})

test('“Add a page” under the last page adds one like it, its size and its paper, and scrolls to it; one undo step', async ({ page }) => {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await expect(page.locator('.nw-page-slot')).toHaveCount(1)
  await page.getByRole('button', { name: 'Add a page' }).click()
  await expect(page.locator('.nw-page-slot')).toHaveCount(2)
  const [one, two] = await page.evaluate(() => {
    const doc = window.__shellnote!.doc
    return doc.pages.map((id) => {
      const sheet = doc.page[id] as SizedPage
      return { w: sheet.w, h: sheet.h, bg: sheet.bg ?? null, free: sheet.free.length }
    })
  })
  expect(two).toEqual({ ...one, free: 0 })
  // Scrolled to: the new page's top in the upper half of the desk.
  await expect
    .poll(() =>
      page.locator('.nw-page-slot').nth(1).evaluate((slot) => {
        const desk = slot.closest('.nw-desk')!.getBoundingClientRect()
        const top = slot.getBoundingClientRect().top
        return top >= desk.top - 1 && top < desk.top + desk.height / 2
      }),
    )
    .toBe(true)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => pageCount(page)).toBe(1)
})

test('a page goes in between two pages or before the first, and a page is deleted with an Undo; each one undo step', async ({ page }) => {
  const ids = (): Promise<string[]> => page.evaluate(() => window.__shellnote!.doc.pages)
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  // The only page cannot be deleted.
  await expect(page.locator('.nw-page-delete')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add a page' }).click()
  await expect.poll(ids).toHaveLength(2)
  const [first, second] = await ids()

  await page.getByRole('button', { name: 'Insert a page between pages 1 and 2' }).click()
  await expect.poll(ids).toHaveLength(3)
  const three = await ids()
  expect([three[0], three[2]]).toEqual([first, second])
  // Like the page above it: its size and its paper, and nothing on it.
  const [above, added] = await page.evaluate(() => {
    const doc = window.__shellnote!.doc
    return doc.pages.slice(0, 2).map((id) => {
      const sheet = doc.page[id] as SizedPage
      return { w: sheet.w, h: sheet.h, bg: sheet.bg ?? null, free: sheet.free.length }
    })
  })
  expect(added).toEqual({ ...above, free: 0 })

  // The delete shows with the pointer over its page.
  const remove = page.getByRole('button', { name: 'Delete page 2' })
  await page.mouse.move(1, 1)
  await expect(remove).toBeHidden()
  await page.locator('.nw-page-slot').nth(1).hover()
  await expect(remove).toBeVisible()
  await remove.click()
  await expect.poll(ids).toEqual([first, second])
  const said = page.getByRole('status').filter({ hasText: 'Page 2 deleted' })
  await expect(said).toBeVisible()
  await said.getByRole('button', { name: 'Undo deleting page 2' }).click()
  await expect.poll(ids).toEqual(three)
  await expect(said).toHaveCount(0)

  // Deleted again, then the note changes: the message goes, so its Undo can only ever take back the delete.
  await page.locator('.nw-page-slot').nth(1).hover()
  await remove.click()
  await expect(said).toBeVisible()
  await page.getByRole('button', { name: 'Add a page' }).click()
  await expect(said).toHaveCount(0)
  await expect.poll(ids).toHaveLength(3)

  // Before the first page.
  await page.locator('.nw-desk').evaluate((desk) => desk.scrollTo(0, 0))
  await page.getByRole('button', { name: 'Insert a page before page 1' }).click()
  await expect.poll(async () => (await ids()).slice(1, 3)).toEqual([first, second])
})
