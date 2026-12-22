// A table's sizes, as in Word: a row's lower line dragged for its height, and a double click there for as tall as its
// words again; each one undo step, kept in the note, and drawn the same without an editor and in print.
import { expect, test, type Page } from './fixtures.js'

type Table = { id: string; parent: string; rows: string[][]; cols?: number[]; width?: number; left?: number; heights?: number[]; look?: string }

const table = (page: Page): Promise<Table> => page.evaluate(() => window.__shellnote!.doc.block.list().find((b) => b.type === 'table') as unknown as Table)

/** A new note with a table of these rows in its text, the caret in the line above it. */
async function start(page: Page, rows: string[][], more: Record<string, unknown> = {}): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.type('Above the table')
  await page.evaluate(
    ([rows, more]) => {
      const { store } = window.__shellnote!
      const frame = store.doc.page[store.doc.pages[0]!]!.free[0]!
      store.apply([{ op: 'add', block: { id: 'tb', r: 0, type: 'table', parent: frame, rows, ...more } } as never])
    },
    [rows, more] as const,
  )
  await expect(page.locator('.nw-grid')).toBeVisible()
}

type Box = { x: number; y: number; width: number; height: number }
const box = async (page: Page, selector: string): Promise<Box> => (await page.locator(selector).first().boundingBox())!
const row = (n: number): string => `.ProseMirror .nw-grid tr:nth-child(${n})`

async function drag(page: Page, from: { x: number; y: number }, by: { x?: number; y?: number }): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + (by.x ?? 0) / 2, from.y + (by.y ?? 0) / 2, { steps: 3 })
  await page.mouse.move(from.x + (by.x ?? 0), from.y + (by.y ?? 0), { steps: 3 })
  await page.mouse.up()
}
/** A spot on a row's lower line. */
const lineOf = async (page: Page, n: number): Promise<{ x: number; y: number }> => {
  const at = await box(page, row(n))
  return { x: at.x + 30, y: at.y + at.height }
}

/** The note printed from its menu: the browser's own window is only asked for, and the pages are laid out as the printer has them. */
async function print(page: Page): Promise<void> {
  await page.evaluate(() => (window.print = () => void (document.body.dataset.printed = '')))
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', '')
  await page.emulateMedia({ media: 'print' })
}

test.use({ viewport: { width: 1280, height: 1000 } })

test("a row's lower line drags its height, never below its words; a double click gives them back; each is one undo step", async ({ page }) => {
  await start(page, [['Name', 'Signed'], ['Ann', ''], ['Ben', '']])
  const before = await box(page, row(2))
  const under = await box(page, row(3))
  expect(await page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!, '::after').cursor, await lineOf(page, 2))).toBe('row-resize')
  await drag(page, await lineOf(page, 2), { y: 40 })
  const after = await box(page, row(2))
  expect(after.height).toBeCloseTo(before.height + 40, 0)
  expect((await box(page, row(3))).height).toBeCloseTo(under.height, 0)
  const { heights } = await table(page)
  expect(heights).toHaveLength(3)
  expect([heights![0], heights![2]]).toEqual([0, 0])
  // As tall as it shows, in the note's own measure.
  const scale = await page.evaluate(() => Number(document.querySelector<HTMLElement>('.nw-stage')!.style.getPropertyValue('--nw-zoom')))
  expect(Math.abs(heights![1]! - (after.height / scale) * (2540 / 96))).toBeLessThan(20)

  // At least so tall: more words make it grow, and it shrinks again to what it was made.
  await page.locator(`${row(2)} td`).last().click()
  await page.keyboard.type('many words that go on and on '.repeat(12))
  await expect.poll(async () => (await box(page, row(2))).height).toBeGreaterThan(after.height + 10)
  expect((await table(page)).heights).toEqual(heights)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => Math.round((await box(page, row(2))).height)).toBe(Math.round(after.height))

  // A row put in below is as tall.
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await page.getByRole('button', { name: 'Insert row below' }).click()
  await expect.poll(async () => (await table(page)).heights).toEqual([0, heights![1], heights![1], 0])
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await table(page)).heights).toEqual(heights)

  // Dragged far up, it is as tall as its words, and says no more of it; undone, as tall as it was made.
  await drag(page, await lineOf(page, 2), { y: -200 })
  await expect.poll(async () => (await table(page)).heights).toBeUndefined()
  expect((await box(page, row(2))).height).toBeCloseTo(before.height, 0)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await table(page)).heights).toEqual(heights)

  const line = await lineOf(page, 2)
  await page.mouse.dblclick(line.x, line.y)
  await expect.poll(async () => (await table(page)).heights).toBeUndefined()
  // The words of the row are still there to click: the line is only a line.
  await page.getByText('Ann').click()
  await page.keyboard.type('a')
  await expect.poll(async () => (await table(page)).rows[1]![0]).toMatch(/a/u)
})

test('a table prints as wide, in the columns, the rows and the look it has on the screen', async ({ page }) => {
  await start(page, [['Name', 'Signed'], ['Ann', '']], { cols: [250, 750], width: 600, left: 300, heights: [0, 2000], look: 'banded' })
  const shown = await page.evaluate(() => {
    const grid = document.querySelector('.ProseMirror .nw-grid')!
    const frame = grid.closest('.nw-frame')!.getBoundingClientRect()
    const at = (el: Element): number[] => [(el.getBoundingClientRect().left - frame.left) / frame.width, el.getBoundingClientRect().width / frame.width, el.getBoundingClientRect().height / frame.width]
    return [...grid.querySelectorAll('td, th')].map(at)
  })
  expect(shown[0]![0]).toBeCloseTo(0.3, 2)
  await print(page)
  await expect(page.locator('.nw-print .nw-grid')).toHaveCount(1)
  const printed = await page.evaluate(() => {
    const grid = document.querySelector('.nw-print .nw-grid')!
    const frame = grid.closest('.nw-frame')!.getBoundingClientRect()
    const at = (el: Element): number[] => [(el.getBoundingClientRect().left - frame.left) / frame.width, el.getBoundingClientRect().width / frame.width, el.getBoundingClientRect().height / frame.width]
    return { look: grid.getAttribute('data-look'), cells: [...grid.querySelectorAll('td, th')].map(at) }
  })
  expect(printed.look).toBe('banded')
  printed.cells.forEach((cell, i) => cell.forEach((value, k) => expect(value).toBeCloseTo(shown[i]![k]!, 2)))
})
