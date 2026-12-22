// A text that runs on through a note's pages: one text, one editor, its lines broken from page to page. The arrows,
// clicks and a selection go through the pages; the pen writes on any page over it; a page put in or taken out under it,
// the seamless view and Undo keep every word; it prints just as it shows; and a note made before, its text in a box on
// each page, opens as one text with nothing to save.
import { expect, test, type Page } from './fixtures.js'
import { chooseTool } from './shell.js'

test.use({ viewport: { width: 1280, height: 1000 } })

type Frame = { id: string; page: string; kids: string[]; next?: string; h: number }

const pageCount = (page: Page): Promise<number> => page.evaluate(() => window.__shellnote!.doc.pages.length)
const frames = (page: Page): Promise<Frame[]> => page.evaluate(() => window.__shellnote!.doc.block.list().filter((block) => block.type === 'frame') as unknown as Frame[])
const words = (page: Page, id: string): Promise<string> => page.evaluate((block) => (window.__shellnote!.doc.block.get(block) as unknown as { md: string }).md, id)

/** Two frames drawn: what a change brings is laid out, and the editor has taken in where a key put the caret. */
const drawn = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))))

/** A new note with paragraphs p0, p1 and on of one to four lines, a heading before every sixth, some three pages of them. */
async function open(page: Page, count = 26): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.evaluate((many) => {
    const store = window.__shellnote!.store
    const frame = store.doc.page[store.doc.pages[0]!]!.free[0]!
    const line = 'The quick brown fox jumps over the lazy dog while the rain falls on the garden and nobody minds it. '
    const block = (i: number) => ({ id: `p${i}`, r: 0, type: 'text', parent: frame, role: i % 6 === 5 ? 'h2' : 'p', indent: 0, md: i % 6 === 5 ? `Heading ${i}` : `Paragraph ${i}. ${line.repeat(2 + ((i * 7) % 4))}`.trim() })
    store.apply(Array.from({ length: many }, (_, i) => ({ op: 'add', block: block(i) })) as never)
  }, count)
  await expect.poll(() => pageCount(page)).toBeGreaterThan(1)
  await drawn(page)
}

/** Where a sheet is on the screen, and how many pixels a millimetre of it is. */
async function sheet(page: Page, n: number): Promise<{ x: number; y: number; h: number; mm: number }> {
  const box = (await page.locator('.nw-page').nth(n).boundingBox())!
  return { x: box.x, y: box.y, h: box.height, mm: box.height / 297 }
}

/** The block the caret or the selection's focus is in. */
const caretIn = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => {
    const node = window.getSelection()!.focusNode
    const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null)
    return element?.closest<HTMLElement>('[data-id]')?.dataset.id
  })

/** Each line of the note's words: the block it is in, the page it is on and how far down that page, in millimetres. */
const linesOn = (page: Page, sheets: string): Promise<{ id: string; page: number; top: number }[]> =>
  page.locator(sheets).evaluateAll((all) => {
    const boxes = all.map((el) => el.getBoundingClientRect())
    const range = document.createRange()
    const out: { id: string; page: number; top: number }[] = []
    const root = all[0]!.closest('.nw-print, .nw-pages')!
    for (const el of root.querySelectorAll<HTMLElement>('.nw-text[data-id]')) {
      range.selectNodeContents(el)
      for (const rect of range.getClientRects()) {
        if (rect.height === 0) continue
        const middle = rect.top + rect.height / 2
        const n = boxes.findIndex((box) => middle >= box.top && middle < box.bottom)
        // Drawn on a page but cut off there, as a page's part of a text is in print.
        const cut = el.closest('.nw-print-row')?.getBoundingClientRect()
        if (n < 0 || (cut && (middle < cut.top || middle > cut.bottom))) continue
        const top = ((rect.top - boxes[n]!.top) / boxes[n]!.height) * 297
        if (!out.some((line) => line.id === el.dataset.id && line.page === n && Math.abs(line.top - top) < 2.5)) out.push({ id: el.dataset.id!, page: n, top: Math.round(top * 10) / 10 })
      }
    }
    return out
  })

test('the arrows, a click and a selection go from page to page as through any text', async ({ page }) => {
  await open(page)
  const lines = await linesOn(page, '.nw-page')
  // Every line lies in its page's writing area: none in the margins, none across a page's foot.
  for (const line of lines) {
    expect(line.top, line.id).toBeGreaterThan(19.5)
    expect(line.top, line.id).toBeLessThan(277 - 4)
  }
  const last = lines.findLast((line) => line.page === 0)!
  const first = lines.find((line) => line.page === 1)!
  // From the last line of page 1, ↓ goes to the first of page 2, and ↑ back.
  const one = await sheet(page, 0)
  await page.locator('.nw-desk').evaluate((desk, y) => desk.scrollBy(0, y - 500), one.y + 277 * one.mm)
  const [upper, lower] = [await sheet(page, 0), await sheet(page, 1)]
  await page.mouse.click(upper.x + 60 * upper.mm, upper.y + (last.top + 2.5) * upper.mm)
  await drawn(page)
  expect(await caretIn(page)).toBe(last.id)
  await page.keyboard.press('ArrowDown')
  await drawn(page)
  expect(await caretIn(page)).toBe(first.id)
  const caretY = (): Promise<number> => page.evaluate(() => window.getSelection()!.getRangeAt(0).getClientRects()[0]!.top)
  expect(await caretY()).toBeGreaterThan(lower.y)
  await page.keyboard.press('ArrowUp')
  await drawn(page)
  expect(await caretY()).toBeLessThan(upper.y + upper.h)
  // A press on page 2's words puts the caret in them, and what is typed goes there.
  await page.mouse.click(lower.x + 60 * lower.mm, lower.y + (first.top + 2.5) * lower.mm)
  await page.keyboard.type('XYZ')
  await expect.poll(() => words(page, first.id)).toContain('XYZ')
  // A drag from page 1 to page 2 chooses the words between.
  await page.mouse.move(upper.x + 60 * upper.mm, upper.y + (last.top + 2.5) * upper.mm)
  await page.mouse.down()
  await page.mouse.move(lower.x + 80 * lower.mm, lower.y + (first.top + 2.5) * lower.mm, { steps: 8 })
  await page.mouse.up()
  const chosen = await page.evaluate(() => window.getSelection()!.toString())
  expect(chosen.length).toBeGreaterThan(20)
  expect(chosen).not.toContain('Page 2')
})

test('a stroke on page 2 is on page 2, over the text that began on page 1', async ({ page }) => {
  await open(page)
  await chooseTool(page, 'pen')
  await page.locator('.nw-page-slot').nth(1).scrollIntoViewIfNeeded()
  await page.locator('.nw-desk').evaluate((desk) => {
    const at = desk.querySelectorAll('.nw-page')[1]!.getBoundingClientRect().top - desk.getBoundingClientRect().top
    desk.scrollBy(0, at - 40)
  })
  const two = await sheet(page, 1)
  const at = (x: number, y: number): [number, number] => [two.x + x * two.mm, two.y + y * two.mm]
  await page.mouse.move(...at(50, 60))
  await page.mouse.down()
  for (let i = 1; i <= 24; i++) await page.mouse.move(...at(50 + 2 * i, 60 + 3 * Math.sin(i / 2)))
  await page.mouse.up()
  const ink = (): Promise<{ page: string; x: number; y: number }[]> => page.evaluate(() => window.__shellnote!.doc.block.list().filter((block) => block.type === 'ink') as never)
  await expect.poll(async () => (await ink()).length).toBe(1)
  const [stroke] = await ink()
  expect(stroke!.page).toBe(await page.evaluate(() => window.__shellnote!.doc.pages[1]))
  expect(stroke!.x / 100).toBeGreaterThan(48)
  expect(stroke!.x / 100).toBeLessThan(52)
  expect(stroke!.y / 100).toBeGreaterThan(55)
  expect(stroke!.y / 100).toBeLessThan(60)
  // Drawn over the words, not under the text's page.
  const shown = await page.locator('.nw-page').nth(1).locator('svg.nw-ink path').first().boundingBox()
  expect(Math.abs(shown!.x - two.x - 50 * two.mm)).toBeLessThan(4)
})

test('a page put in between the pages of a text is written on in its turn; a page taken out takes its words, and Undo brings them back', async ({ page }) => {
  await open(page)
  const before = await linesOn(page, '.nw-page')
  const ids = (): Promise<string[]> => page.evaluate(() => window.__shellnote!.doc.pages)
  const pages = await ids()
  const kids = (await frames(page))[0]!.kids
  await page.getByRole('button', { name: 'Insert a page between pages 1 and 2' }).click()
  await expect.poll(async () => (await ids()).length).toBeGreaterThan(pages.length)
  await drawn(page)
  // Every word is still there, in its order, whatever box it is in now.
  const order = (): Promise<string[]> => page.evaluate(() => {
    const doc = window.__shellnote!.doc
    return doc.pages.flatMap((id) => doc.page[id]!.free.flatMap((free) => (doc.block.get(free) as unknown as { kids?: string[] }).kids ?? []))
  })
  const text = (list: string[]): Promise<string> => page.evaluate((blocks) => blocks.map((id) => (window.__shellnote!.doc.block.get(id) as unknown as { md: string }).md).join(''), list)
  const said = await text(kids)
  expect((await text(await order())).replaceAll(' ', '')).toBe(said.replaceAll(' ', ''))
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(ids).toEqual(pages)
  await drawn(page)
  expect(await linesOn(page, '.nw-page')).toEqual(before)

  // Page 2 taken out: the words on it go, those on the others stay.
  await page.locator('.nw-page-slot').nth(1).scrollIntoViewIfNeeded()
  const two = await sheet(page, 1)
  // The pointer over the text's words on page 2 shows page 2's delete, not that of the page the text began on.
  await page.mouse.move(two.x + 60 * two.mm, two.y + 40 * two.mm)
  await expect(page.getByRole('button', { name: 'Delete page 2' })).toBeVisible()
  await expect(page.locator('.nw-page-slot[data-pointed]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Delete page 2' }).click()
  await expect.poll(async () => (await ids()).length).toBe(pages.length - 1)
  const left = await order()
  const whole = kids.filter((id) => before.some((line) => line.id === id) && before.filter((line) => line.id === id).every((line) => line.page === 1))
  expect(whole.length).toBeGreaterThan(2)
  for (const id of whole) expect(left).not.toContain(id)
  for (const id of kids.filter((kid) => before.filter((line) => line.id === kid).every((line) => line.page !== 1))) expect(left).toContain(id)
  await page.keyboard.press('Control+z')
  await expect.poll(ids).toEqual(pages)
  expect(await order()).toEqual(kids)
  await drawn(page)
  expect(await linesOn(page, '.nw-page')).toEqual(before)
})

test('two texts either side of a page line are one again with Backspace, or with Delete, as a page break taken out', async ({ page }) => {
  await open(page)
  const [text] = await frames(page)
  await page.getByRole('button', { name: 'Insert a page between pages 1 and 2' }).click()
  await expect.poll(async () => (await frames(page)).length).toBe(2)
  await drawn(page)
  // The blank page taken out again: the text on page 1 and the one that begins page 2 stay two.
  await page.locator('.nw-page-slot').nth(1).scrollIntoViewIfNeeded()
  await page.locator('.nw-page-slot').nth(1).hover({ position: { x: 100, y: 300 } })
  await page.getByRole('button', { name: 'Delete page 2' }).click()
  await drawn(page)
  const two = await frames(page)
  expect(two).toHaveLength(2)
  const second = two.find((frame) => frame.id !== text!.id)!
  const first = two.find((frame) => frame.id === text!.id)!
  const one = async (): Promise<void> => {
    await expect.poll(async () => (await frames(page)).length).toBe(1)
    expect((await frames(page))[0]!.kids).toEqual(text!.kids)
  }

  // Backspace at the start of the second: one text, the caret where it was; then as in any text, the paragraphs join.
  await page.locator(`.nw-pages [data-id="${second.kids[0]}"]`).click({ position: { x: 5, y: 8 } })
  await page.keyboard.press('Home')
  await drawn(page)
  await page.keyboard.press('Backspace')
  await one()
  await drawn(page)
  expect(await caretIn(page)).toBe(second.kids[0])
  await page.keyboard.type('Here. ')
  await expect.poll(() => words(page, second.kids[0]!)).toMatch(/^Here\. /u)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await frames(page)).length).toBe(2)

  // Delete at the end of the first does the same, the caret at that end.
  const last = first.kids.at(-1)!
  await page.locator(`.nw-pages [data-id="${last}"]`).click({ position: { x: 30, y: 8 } })
  await page.keyboard.press('Control+End')
  await drawn(page)
  expect(await caretIn(page)).toBe(last)
  await page.keyboard.press('Delete')
  await one()
  await drawn(page)
  expect(await caretIn(page)).toBe(last)
})

test('the terminal lists a page by the words that begin on it, and puts in and takes out a page where the text runs', async ({ page }) => {
  await open(page)
  const [text] = await frames(page)
  const pages = await pageCount(page)
  const second = (await linesOn(page, '.nw-pages .nw-page')).filter((line) => line.page === 1).map((line) => line.id)
  const begun = (await linesOn(page, '.nw-pages .nw-page')).filter((line) => line.page === 0).map((line) => line.id)
  const first = text!.kids.find((id) => second.includes(id) && !begun.includes(id))!
  await page.keyboard.press('Control+Shift+P')
  const terminal = page.getByRole('dialog', { name: 'Terminal' })
  const run = async (line: string, wait: string | RegExp): Promise<void> => {
    await terminal.getByRole('textbox', { name: 'Terminal line' }).fill(line)
    await page.keyboard.press('Enter')
    await expect(terminal.getByRole('log')).toContainText(wait)
    await drawn(page)
  }
  await run('blocks 2', `${text!.id} · text frame, goes on here from page 1`)
  await expect(terminal.getByRole('log')).toContainText(`${first} · `)

  // A page put in where the text runs on: it is parted there, as drawn, a paragraph across the line going on whole, and
  // every word is kept.
  await run('page: add after=1', 'added page 2')
  expect(await pageCount(page)).toBe(pages + 1)
  const parts = await frames(page)
  const reaches = text!.kids.findIndex((id) => second.includes(id))
  expect(parts.find((frame) => frame.kids.includes('p0'))!.kids).toEqual(text!.kids.slice(0, reaches))
  expect(parts.flatMap((frame) => frame.kids).sort()).toEqual([...text!.kids].sort())
  // Taking a page out asks first; taken out, the blank page brings nothing with it.
  await terminal.getByRole('textbox', { name: 'Terminal line' }).fill('page: remove page=2')
  await page.keyboard.press('Enter')
  await terminal.getByRole('button', { name: 'Allow', exact: true }).click()
  await expect(terminal.getByRole('log')).toContainText('removed page 2')
  expect(await pageCount(page)).toBe(pages)
  expect((await frames(page)).flatMap((frame) => frame.kids).sort()).toEqual([...text!.kids].sort())
  await page.evaluate(() => {
    window.__shellnote!.store.undo()
    window.__shellnote!.store.undo()
  })
  await expect.poll(async () => (await frames(page))[0]!.kids).toEqual(text!.kids)
  expect(await frames(page)).toHaveLength(1)
})

test('seamless, the text runs on with no gap where the pages meet, and is written on through it', async ({ page }) => {
  await open(page)
  const lines = await linesOn(page, '.nw-page')
  const last = lines.findLast((line) => line.page === 0)!
  const next = lines[lines.indexOf(last) + 1]!
  const gap = (): Promise<number> =>
    page.evaluate(([a, b]) => {
      const rects = (id: string): DOMRect[] => {
        const range = document.createRange()
        range.selectNodeContents(document.querySelector(`.nw-pages [data-id="${id}"]`)!)
        return [...range.getClientRects()].filter((rect) => rect.height > 0).sort((c, d) => c.top - d.top)
      }
      const all = a === b ? rects(a!) : [...rects(a!), ...rects(b!)]
      return Math.max(...all.slice(1).map((rect, i) => rect.top - all[i]!.bottom))
    }, [last.id, next.id])
  expect(await gap()).toBeGreaterThan(100)
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'No page breaks', exact: true }).click()
  await expect(page.locator('.nw-pages')).toHaveAttribute('data-view', 'seamless')
  await drawn(page)
  expect(await gap()).toBeLessThan(40)
  await page.locator(`.nw-pages [data-id="${next.id}"]`).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' and on')
  await expect.poll(() => words(page, next.id)).toContain(' and on')
  expect(await frames(page)).toHaveLength(1)
})

test('a text far from its first page still shows, and is typed in there', async ({ page }) => {
  await open(page, 80)
  const count = await pageCount(page)
  expect(count).toBeGreaterThan(6)
  await page.locator('.nw-desk').evaluate((desk) => desk.scrollTo(0, desk.scrollHeight))
  await drawn(page)
  const last = page.locator('.nw-pages [data-id="p79"]')
  await expect(last).toBeInViewport()
  await last.click({ position: { x: 40, y: 8 } })
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' The end.')
  await expect.poll(() => words(page, 'p79')).toMatch(/ The end\.$/u)
  await expect(last).toBeInViewport()
})

test('it prints as it shows: the same lines on the same pages, each once', async ({ page }) => {
  await open(page)
  const shown = await linesOn(page, '.nw-page')
  await page.evaluate(() => {
    window.print = () => void (document.body.dataset.printed = 'yes')
  })
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes')
  await page.emulateMedia({ media: 'print' })
  const printed = await linesOn(page, '.nw-print .nw-page')
  expect(printed.map(({ id, page: on }) => `${id} ${on}`)).toEqual(shown.map(({ id, page: on }) => `${id} ${on}`))
  for (const [i, line] of printed.entries()) expect(Math.abs(line.top - shown[i]!.top), line.id).toBeLessThan(0.3)
  // A page draws only the blocks that reach it.
  const drawnThere = await page.locator('.nw-print .nw-page').nth(1).locator('.nw-text').count()
  expect(drawnThere).toBeLessThan(26)
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect([...pdf.matchAll(/\/MediaBox/gu)]).toHaveLength(await pageCount(page))
})

test('a note made before, its text in a box on each page, opens as one text: nothing to undo, nothing changed to save', async ({ page }) => {
  await page.goto('/?sample=parts')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await expect.poll(async () => (await frames(page)).length).toBe(1)
  const [text] = await frames(page)
  expect(text!.next).toBeUndefined()
  expect(await pageCount(page)).toBe(2)
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  const lines = await linesOn(page, '.nw-page')
  expect(new Set(lines.map((line) => line.page))).toEqual(new Set([0, 1]))
  expect(new Set(lines.map((line) => line.id)).size).toBe(text!.kids.length)
})

test('on smaller pages, and wider ones again, the text finds the pages it needs, each line on paper; Undo gives the pages back', async ({ page }) => {
  await open(page)
  const [text] = await frames(page)
  const pages = await pageCount(page)
  const size = async (name: string): Promise<void> => {
    await page.getByRole('button', { name: 'This note', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
    await page.getByRole('menuitemradio', { name, exact: true }).click()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
  }
  await size('Pages A5')
  await expect.poll(() => pageCount(page)).toBeGreaterThan(pages + 1)
  await drawn(page)
  const small = await page.evaluate(() => {
    const { doc } = window.__shellnote!
    return { sizes: [...new Set(doc.pages.map((id) => (doc.page[id] as { w: number }).w))], bare: doc.pages.filter((id) => (doc.page[id] as { free: string[] }).free.length === 0).length }
  })
  expect(small.sizes).toEqual([14800])
  // Every page's place, drawn now or not.
  const lines = await linesOn(page, '.nw-pages .nw-page-slot')
  expect([...new Set(lines.map((line) => line.id))]).toEqual(text!.kids)
  // Heights of a page's 297 mm: an A5 page's writing area is from its margin to as far from its foot.
  for (const line of lines) expect(line.top, `${line.id} on page ${line.page + 1}`).toBeLessThan(297 * (1 - 20 / 210))
  expect(Math.max(...lines.map((line) => line.page))).toBe((await pageCount(page)) - 1)
  await page.evaluate(() => window.__shellnote!.store.undo())
  await expect.poll(() => pageCount(page)).toBe(pages)
  expect((await frames(page))[0]!.kids).toEqual(text!.kids)
})

test.describe('in a browser that cannot break a text over pages by itself', () => {
  test.beforeEach(async ({ page }) => {
    // As Safari and Firefox answer: no rows of columns.
    await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS) as (...asked: string[]) => boolean
      CSS.supports = ((...asked: string[]) => !/column-(?:height|wrap)/u.test(asked[0]!) && supports(...asked)) as typeof CSS.supports
    })
  })

  /** Every line within its page's writing area, every paragraph whole on one page, and no heading left at a page's foot. */
  const whole = async (page: Page, sheets: string): Promise<Map<string, number>> => {
    const lines = await linesOn(page, sheets)
    const on = new Map<string, number>()
    for (const line of lines) {
      expect(line.top, `${line.id} on page ${line.page + 1}`).toBeGreaterThan(19)
      expect(line.top, `${line.id} on page ${line.page + 1}`).toBeLessThan(277 - 4)
      expect(on.get(line.id) ?? line.page, line.id).toBe(line.page)
      on.set(line.id, line.page)
    }
    const order = [...on]
    order.forEach(([id, n], i) => {
      if (Number(id.slice(1)) % 6 === 5 && order[i + 1]) expect(order[i + 1]![1], `${id} stands over what follows it`).toBe(n)
    })
    return on
  }

  test('each paragraph goes whole to the page it fits on, as it is typed in too, and prints as it shows', async ({ page }) => {
    await open(page)
    expect(await page.locator('.nw-frame[data-run]').getAttribute('data-run')).toBe('pushed')
    const [text] = await frames(page)
    const before = await whole(page, '.nw-pages .nw-page')
    expect([...before.keys()]).toEqual(text!.kids)
    expect(new Set(before.values()).size).toBeGreaterThan(2)

    // Four lines typed in at the top: what no longer fits goes on, whole; the arrows go over the page's line.
    await page.locator('.nw-pages [data-id="p0"]').click({ position: { x: 5, y: 8 } })
    await page.keyboard.press('Home')
    for (let i = 0; i < 4; i++) {
      await page.keyboard.type('New')
      await page.keyboard.press('Enter')
    }
    await drawn(page)
    const after = await whole(page, '.nw-pages .nw-page')
    const last = text!.kids.findLast((id) => after.get(id) === 0)!
    const first = text!.kids[text!.kids.indexOf(last) + 1]!
    expect(after.get(first)).toBe(1)
    await page.locator(`.nw-pages [data-id="${last}"]`).click({ position: { x: 30, y: 8 } })
    await page.keyboard.press('End')
    for (let i = 0; i < 6 && (await caretIn(page)) === last; i++) await page.keyboard.press('ArrowDown')
    expect(await caretIn(page)).toBe(first)
    for (let i = 0; i < 10 && (await frames(page))[0]!.kids.length > text!.kids.length; i++) await page.keyboard.press('Control+z')
    await drawn(page)
    expect((await frames(page))[0]!.kids).toEqual(text!.kids)
    expect(await whole(page, '.nw-pages .nw-page')).toEqual(before)

    const shown = await linesOn(page, '.nw-pages .nw-page')
    await page.evaluate(() => {
      window.print = () => void (document.body.dataset.printed = 'yes')
    })
    await page.getByRole('button', { name: 'This note', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Export', exact: true }).click()
    await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes')
    await page.emulateMedia({ media: 'print' })
    const printed = await linesOn(page, '.nw-print .nw-page')
    expect(printed.map(({ id, page: n }) => `${id} ${n}`)).toEqual(shown.map(({ id, page: n }) => `${id} ${n}`))
  })
})
