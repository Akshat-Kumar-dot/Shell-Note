// A table's sizes, as in Word: a row's lower line dragged for its height, and a double click there for as tall as its
// words again; an outer edge dragged for its outer column alone; each one undo step, kept in the note, and drawn the same without an editor and in print.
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

/** The same width on the screen, to a pixel or two: shares are whole thousandths. */
const near = (width: number, wanted: number): void => expect(Math.abs(width - wanted)).toBeLessThan(2)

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

test('an outer edge changes its outer column alone, the other side staying where it is; the corner changes them all', async ({ page }) => {
  await start(page, [['One', 'Two', 'Three'], ['a', 'b', 'c']])
  const cell = (n: number): string => `${row(1)} > :nth-child(${n})`
  const across = (await box(page, '.nw-grid')).width
  const before = [await box(page, cell(1)), await box(page, cell(2)), await box(page, cell(3))]
  const edge = async (side: 'left' | 'right'): Promise<{ x: number; y: number }> => {
    const at = await box(page, `.nw-col-border[data-edge="${side}"]`)
    return { x: at.x + at.width / 2, y: at.y + at.height / 2 }
  }

  await drag(page, await edge('right'), { x: -across / 5 })
  await expect.poll(async () => (await table(page)).width).toBe(800)
  expect((await table(page)).left).toBeUndefined()
  near((await box(page, cell(3))).width, before[2]!.width - across / 5)
  for (const n of [0, 1]) near((await box(page, cell(n + 1))).width, before[n]!.width)

  const right = await box(page, '.nw-grid')
  await drag(page, await edge('left'), { x: across / 10 })
  await expect.poll(async () => (await table(page)).left).toBe(100)
  expect((await table(page)).width).toBe(700)
  const now = await box(page, '.nw-grid')
  expect(now.x + now.width).toBeCloseTo(right.x + right.width, 0)
  near((await box(page, cell(1))).width, before[0]!.width - across / 10)
  near((await box(page, cell(2))).width, before[1]!.width)
  expect((await table(page)).cols!.reduce((sum, share) => sum + share, 0)).toBe(1000)

  // Out past the text's edges it stops; one undo step each.
  await drag(page, await edge('left'), { x: -across })
  await expect.poll(async () => (await table(page)).left).toBeUndefined()
  expect((await table(page)).width).toBe(800)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await table(page)).left).toBe(100)

  // The corner: all of them, no further than the text's right edge.
  await page.locator(cell(2)).hover()
  const corner = await box(page, '.nw-table-corner')
  await drag(page, { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 }, { x: across })
  await expect.poll(async () => (await table(page)).width).toBe(900)
  const wide = await box(page, cell(2))
  near(wide.width, (before[1]!.width * 9) / 7)

  await page.locator('.ProseMirror').first().click({ position: { x: 5, y: 5 } })
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z')
  await expect.poll(async () => { const { width, left, cols } = await table(page); return { width, left, cols } }).toEqual({ width: undefined, left: undefined, cols: undefined })
})

/** Each row's height and each column's width, in screen pixels. */
const sizes = (page: Page): Promise<{ rows: number[]; columns: number[]; table: number; text: number }> =>
  page.evaluate(() => {
    const grid = document.querySelector('.ProseMirror .nw-grid')!
    const rows = [...grid.querySelectorAll('tr')]
    return {
      rows: rows.map((tr) => tr.getBoundingClientRect().height),
      columns: [...rows[0]!.children].map((cell) => cell.getBoundingClientRect().width),
      table: grid.getBoundingClientRect().width,
      text: grid.parentElement!.getBoundingClientRect().width,
    }
  })
const spread = (all: number[]): number => Math.max(...all) - Math.min(...all)

test('the Size menu makes the rows and columns even, all or those chosen, and fits the table to its words or its text', async ({ page }) => {
  const long = 'A cell with rather more words in it than the others have'
  await start(page, [['No', 'Name', 'What they said'], ['1', 'Ann', long], ['2', 'Ben', '']], { cols: [600, 300, 100], heights: [0, 0, 3000] })
  const size = async (name: string): Promise<void> => {
    await page.getByRole('button', { name: 'Table size' }).click()
    await page.getByRole('menuitem', { name }).click()
  }
  const before = await sizes(page)
  await page.getByText('Ann').click()

  await size('Rows evenly')
  await expect.poll(async () => spread((await sizes(page)).rows)).toBeLessThan(1)
  const even = await sizes(page)
  // As tall together as they were, or as the tallest row's words need.
  expect(even.rows[0]! * 3).toBeGreaterThan(before.rows.reduce((sum, row) => sum + row, 0) - 2)
  expect(new Set((await table(page)).heights).size).toBe(1)

  await size('Columns evenly')
  await expect.poll(async () => (await table(page)).cols).toBeUndefined()
  expect(spread((await sizes(page)).columns)).toBeLessThan(1.5)

  await size('Fit to the words')
  await expect.poll(async () => (await table(page)).heights).toBeUndefined()
  const fitted = await table(page)
  expect(fitted.width).toBeLessThan(1000)
  // Every word on one line, and no wider than that asks for.
  const lines = await page.evaluate(() => [...document.querySelectorAll('.ProseMirror .nw-grid tr')].map((tr) => tr.getBoundingClientRect().height))
  expect(spread(lines)).toBeLessThan(1)
  const [no, name, said] = (await sizes(page)).columns
  expect(no).toBeLessThan(name!)
  expect(name).toBeLessThan(said! / 3)
  await expect(page.locator('.nw-grid[data-natural]')).toHaveCount(0)

  await size('Fit to the text’s width')
  await expect.poll(async () => (await table(page)).width).toBeUndefined()
  const full = await sizes(page)
  near(full.table, full.text)
  // One undo step each, back to where it began.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z')
  await expect.poll(async () => { const { width, cols, heights } = await table(page); return { width, cols, heights } }).toEqual({ width: undefined, cols: [600, 300, 100], heights: [0, 0, 3000] })

  // The two last columns chosen: even between them, the first left as it was; the same from the right-click menu.
  const from = await box(page, `${row(1)} > :nth-child(2)`)
  const to = await box(page, `${row(2)} > :nth-child(3)`)
  await drag(page, { x: from.x + from.width / 2, y: from.y + 6 }, { x: to.x + to.width / 2 - from.x - from.width / 2, y: to.y + 6 - from.y - 6 })
  await expect(page.locator('.selectedCell')).toHaveCount(4)
  await page.locator('.selectedCell').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Columns evenly' }).click()
  await expect.poll(async () => (await table(page)).cols).toEqual([600, 200, 200])
})

test('fitted to words that are too many for one line, a table is as wide as its text and breaks no word', async ({ page }) => {
  await start(page, [['Number', 'What they said'], ['1', 'on and on and on '.repeat(20)]], { width: 400, left: 300 })
  await page.getByText('Number').click()
  await page.getByRole('button', { name: 'Table size' }).click()
  await page.getByRole('menuitem', { name: 'Fit to the words' }).click()
  await expect.poll(async () => (await table(page)).width).toBeUndefined()
  expect((await table(page)).left).toBeUndefined()
  expect(await page.evaluate(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector('.ProseMirror .nw-grid td')!); return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size })).toBe(1)
})

test('a small + at the end of a line puts a row or a column there, and shows only near it', async ({ page }) => {
  await start(page, [['One', 'Two'], ['a', 'b']], { heights: [0, 1500] })
  const plus = page.locator('.ProseMirror .nw-grid [data-plus]')
  await expect(plus).toHaveCount(0)
  // In the middle of a row there is none; at the left end of its lower line there is.
  const first = await box(page, row(1))
  await page.mouse.move(first.x + 60, first.y + first.height)
  await expect(plus).toHaveCount(0)
  await page.mouse.move(first.x + 4, first.y + first.height - 2)
  await expect(plus).toHaveCount(1)
  await page.mouse.move(first.x - 13, first.y + first.height, { steps: 4 })
  await expect(plus).toHaveCount(1)
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(async () => (await table(page)).rows).toEqual([['One', 'Two'], ['', ''], ['a', 'b']])
  // The caret is in it, to type at once.
  await page.keyboard.type('new')
  await expect.poll(async () => (await table(page)).rows[1]).toEqual(['new', ''])

  // Under the last row: one as tall as that.
  const last = await box(page, row(3))
  await page.mouse.move(last.x - 13, last.y + last.height)
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(async () => (await table(page)).rows).toHaveLength(4)
  // A step of its own to undo, though the words before it were typed only a moment ago.
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await table(page)).rows).toEqual([['One', 'Two'], ['new', ''], ['a', 'b']])
  await page.keyboard.press('Control+y')
  await expect.poll(async () => (await table(page)).rows).toHaveLength(4)
  expect((await table(page)).heights).toEqual([0, 0, 1500, 1500])

  // Above a border between two columns, and after the last.
  const between = await box(page, '.nw-col-border[data-col="0"]')
  await page.mouse.move(between.x + between.width / 2, between.y + 40)
  await expect(plus).toHaveCount(0)
  await page.mouse.move(between.x + between.width / 2, between.y - 13, { steps: 4 })
  await expect(plus).toHaveCount(1)
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(async () => (await table(page)).rows[0]).toEqual(['One', '', 'Two'])
  await page.keyboard.type('mid')
  await expect.poll(async () => (await table(page)).rows[0]).toEqual(['One', 'mid', 'Two'])
  const edge = await box(page, '.nw-col-border[data-edge="right"]')
  await page.mouse.move(edge.x + edge.width / 2, edge.y - 13)
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(async () => (await table(page)).rows[0]).toEqual(['One', 'mid', 'Two', ''])
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await table(page)).rows[0]).toEqual(['One', 'mid', 'Two'])
  // A click beside the table, away from its lines, puts no row in.
  const { rows } = await table(page)
  await page.mouse.click(first.x - 13, first.y + first.height / 2 - 2)
  expect((await table(page)).rows).toEqual(rows)
})

test("on A4 pages a table that begins a page has its handle and its + on that page, and a row no taller than the page's writing area", async ({ page }) => {
  await start(page, [['Name', 'Signed'], ...Array.from({ length: 22 }, (_, i) => [`Person ${i + 1}`, ''])], { heights: [0, ...Array<number>(22).fill(1100)] })
  // Too tall to follow the line above it on the first page, it begins the second.
  await expect(page.locator('.nw-page')).toHaveCount(2)
  const second = (): Promise<Box> => page.locator('.nw-page').nth(1).boundingBox() as Promise<Box>
  await page.locator(row(1)).scrollIntoViewIfNeeded()
  await expect.poll(async () => (await box(page, row(1))).y).toBeGreaterThan((await second()).y)
  await page.locator(`${row(1)} > *`).first().hover()
  const handle = await box(page, '.nw-table-handle')
  const first = await box(page, row(1))
  expect(handle.y).toBeGreaterThan((await second()).y)
  expect(handle.y + handle.height).toBeLessThan(first.y)
  const between = await box(page, '.nw-col-border[data-col="0"]')
  await page.mouse.move(between.x + between.width / 2, between.y - 13, { steps: 4 })
  await expect(page.locator('.nw-col-border[data-plus]')).toHaveCount(1)
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(async () => (await table(page)).rows[0]).toEqual(['Name', '', 'Signed'])

  // Dragged far down the page, a row is as tall as the writing area, the most a page holds.
  await drag(page, await lineOf(page, 1), { y: 2500 })
  await expect.poll(async () => (await table(page)).heights?.[0]).toBe(25_700)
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
