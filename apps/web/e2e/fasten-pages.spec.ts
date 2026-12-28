// On A4 pages, what is drawn over words goes with them, to the next page too, and what is drawn beside them stays on the
// paper: a circle keeps its word as lines come above it, Undo puts all of it back in one step, it prints as it shows,
// and it is so in a browser that lays a long text out in another way.
import { expect, test, type Page } from './fixtures.js'
import { draw, from, inkAt, near, ring, ties, wordAt, type Rect } from './marks.js'
import { chooseTool } from './shell.js'

test.use({ viewport: { width: 1280, height: 1000 } })

const LINE = 'The quick brown fox jumps over the lazy dog while the rain falls on the garden and nobody minds it. '

const drawn = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))))

/** A new note on A4 pages with these paragraphs, t0, t1 and on. */
async function pagesOf(page: Page, paragraphs: readonly string[]): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.evaluate((texts) => {
    const store = window.__shellnote!.store
    const frame = store.doc.page[store.doc.pages[0]!]!.free[0]!
    store.apply(texts.map((md, i) => ({ op: 'add' as const, block: { id: `t${i}`, r: 0, type: 'text' as const, parent: frame, role: 'p' as const, indent: 0, md } })))
  }, paragraphs)
  await drawn(page)
}

const inks = (page: Page): Promise<{ page: number; x: number; y: number }[]> =>
  page.evaluate(() => {
    const { doc } = window.__shellnote!
    return doc.block.list().flatMap((block) => (block.type === 'ink' ? [{ page: doc.pages.indexOf(block.page), x: block.x, y: block.y }] : []))
  })
/** Which sheet a spot of the screen is on. */
const sheetAt = (page: Page, y: number): Promise<number> => page.locator('.nw-pages .nw-page').evaluateAll((all, at) => all.findIndex((el) => at >= el.getBoundingClientRect().top && at < el.getBoundingClientRect().bottom), y)
const pageCount = (page: Page): Promise<number> => page.evaluate(() => window.__shellnote!.doc.pages.length)
const undo = (page: Page): Promise<void> => page.keyboard.press('Control+z')
/** A tick drawn in the margin, left of a line. */
const tick = ({ top, bottom }: Rect, left: number): { x: number; y: number }[] => [[-46, 0.5], [-42, 0.9], [-39, 0.95], [-32, 0.3], [-26, 0.05]].map(([x, y]) => ({ x: left + x!, y: top + (bottom - top) * y! }))
const top = (page: Page): Promise<void> => page.locator('.nw-pages [data-id="t0"]').click({ position: { x: 3, y: 8 } })

const SHORT = ['Buy milk and bread on the way home.', 'Call the plumber on Thursday about the kitchen tap, before noon if that is possible.', 'Post the letter.']
/** Most of a page of words, a last line on it, and one more paragraph. */
const FULL = [...Array.from({ length: 8 }, () => LINE.repeat(4).trim()), 'Remember the lighthouse.']

test('a circle round a word stays round it as lines are typed above it, a tick in the margin stays where it is, and Undo takes all of it back', async ({ page }) => {
  await pagesOf(page, SHORT)
  await chooseTool(page, 'pen')
  const word = await wordAt(page, 'Thursday')
  await draw(page, ring(word))
  // A new drawing: nothing joins the one before after two seconds.
  await page.waitForTimeout(2100)
  await draw(page, tick(word, (await wordAt(page, 'Call')).left))
  await expect.poll(() => ties(page)).toEqual([expect.objectContaining({ text: 't1', at: 'over', word: 'Thursday' }), undefined])
  const was = from((await inkAt(page))[0]!, await wordAt(page, 'Thursday'))
  const before = await inks(page)

  await chooseTool(page, 'type')
  await top(page)
  await page.keyboard.press('Home')
  await page.keyboard.type('First of all.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await near(page, 'Thursday', was)
  const after = await inks(page)
  expect(after[0]!.y).toBeGreaterThan(before[0]!.y + 1000)
  expect(after[1]).toEqual(before[1])

  await undo(page)
  await undo(page)
  await undo(page)
  await expect(page.locator('.nw-pages .nw-text')).toHaveCount(3)
  await near(page, 'Thursday', was)
  expect(await inks(page)).toEqual(before)
})

test('its word gone to the next page, a circle is round it there; one Undo brings both back, and the page goes', async ({ page }) => {
  await pagesOf(page, FULL)
  expect(await pageCount(page)).toBe(1)
  await page.locator('[data-id="t8"]').scrollIntoViewIfNeeded()
  await chooseTool(page, 'pen')
  await draw(page, ring(await wordAt(page, 'lighthouse')))
  await expect.poll(() => ties(page)).toEqual([expect.objectContaining({ text: 't8', word: 'lighthouse.' })])
  const was = from((await inkAt(page))[0]!, await wordAt(page, 'lighthouse'))
  const before = await inks(page)
  const steps = (): Promise<number> => page.evaluate(() => window.__shellnote!.store.doc.rev)

  // One change that takes the last line over the page's foot, as a paste would.
  await page.evaluate((words) => {
    const store = window.__shellnote!.store
    const frame = store.doc.page[store.doc.pages[0]!]!.free[0]!
    store.apply([0, 1, 2, 3].map((i) => ({ op: 'add' as const, block: { id: `n${i}`, r: 0, type: 'text' as const, parent: frame, role: 'p' as const, indent: 0, md: words }, at: 0 })))
  }, LINE.repeat(4).trim())
  await expect.poll(() => pageCount(page)).toBe(2)
  await near(page, 'lighthouse', was)
  expect((await inks(page))[0]!.page).toBe(1)
  expect(await sheetAt(page, (await inkAt(page))[0]!.bottom)).toBe(1)
  expect(await ties(page)).toEqual([expect.objectContaining({ text: 't8', word: 'lighthouse.' })])
  // Settled: nothing goes on changing the note.
  const rev = await steps()
  await page.waitForTimeout(300)
  expect(await steps()).toBe(rev)

  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => pageCount(page)).toBe(1)
  expect(await inks(page)).toEqual(before)
  await near(page, 'lighthouse', was)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect.poll(() => pageCount(page)).toBe(2)
  await near(page, 'lighthouse', was)

  // The words above it taken out by hand: back on the first page.
  await page.evaluate(() => window.__shellnote!.store.apply([0, 1, 2, 3].map((i) => ({ op: 'remove' as const, id: `n${i}` }))))
  await expect.poll(() => pageCount(page)).toBe(1)
  await near(page, 'lighthouse', was)
  expect(await inks(page)).toEqual(before)
})

test('with no page breaks shown, a mark at the foot of a page stays at its word, where another drawing goes to the next page', async ({ page }) => {
  await pagesOf(page, [...FULL, LINE.repeat(4).trim(), LINE.repeat(4).trim()])
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'No page breaks', exact: true }).click()
  await expect(page.locator('.nw-pages')).toHaveAttribute('data-view', 'seamless')
  await drawn(page)
  // The last word of the first page's last line.
  const last = await page.evaluate(() => {
    const [one] = [...document.querySelectorAll('.nw-pages .nw-page')].map((el) => el.getBoundingClientRect())
    const lines = [...document.querySelectorAll<HTMLElement>('.nw-pages .nw-text')].flatMap((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return [...range.getClientRects()]
    })
    const line = lines.filter((rect) => rect.bottom < one!.bottom - 5).at(-1)!
    return { left: line.left, top: line.top, right: line.left + 60, bottom: line.bottom }
  })
  await page.mouse.move(640, 500)
  await page.locator('.nw-desk').evaluate((desk, y) => desk.scrollBy(0, y - 500), last.top)
  await drawn(page)
  const at = { ...last, top: 500, bottom: 500 + last.bottom - last.top }
  await chooseTool(page, 'pen')
  await draw(page, ring(at, 14))
  await expect.poll(async () => (await ties(page)).length).toBe(1)
  expect(await ties(page)).toEqual([expect.objectContaining({ at: 'over' })])
  const [mark] = await inkAt(page)
  expect(Math.abs((mark!.top + mark!.bottom) / 2 - (at.top + at.bottom) / 2)).toBeLessThan(4)
})

test('a note an older app wrote, opened: what lies over its words goes with them, page by page, and nothing is saved for that alone', async ({ page }) => {
  await pagesOf(page, [...SHORT, ...FULL, ...FULL, ...FULL, ...FULL, 'Mind the harbour.'])
  expect(await pageCount(page)).toBeGreaterThan(3)
  // As an older app left them: a line under a word on the first page and one on the last, fastened to nothing (these
  // pages, just opened, have had their things fastened by the time each is put there).
  const under = async (id: string, word: string): Promise<void> => {
    const box = await wordAt(page, word)
    await page.evaluate(([name, at]) => {
      const store = window.__shellnote!.store
      const middle = (at.top + at.bottom) / 2
      const slots = [...document.querySelectorAll<HTMLElement>('.nw-pages .nw-page')]
      const paper = slots.find((el) => middle >= el.getBoundingClientRect().top && middle < el.getBoundingClientRect().bottom)!
      const sheet = paper.getBoundingClientRect()
      const per = 21000 / sheet.width
      const [x, y, w] = [at.left - sheet.left, at.bottom - 5 - sheet.top, at.right - at.left].map((length) => Math.round(length * per)) as [number, number, number]
      const index = Number(paper.closest<HTMLElement>('.nw-page-slot')!.dataset.index)
      store.apply([{ op: 'add', block: { id: name, r: 0, type: 'ink', page: store.doc.pages[index]!, x, y, w, h: 60, strokes: [{ pts: [0, 0, 128, w, 60, 128], color: 'ink', width: 'm' }] } }], { origin: 'layout' })
    }, [id, box] as const)
  }
  await page.waitForTimeout(1000)
  await under('old1', 'Thursday')
  await page.locator('.nw-desk').evaluate((desk) => desk.scrollTo(0, desk.scrollHeight))
  await page.waitForTimeout(1000)
  await under('old2', 'harbour')
  const kept = (): Promise<boolean> => page.evaluate(() => window.__shellnote!.keptRev === window.__shellnote!.doc.rev)
  await expect.poll(kept).toBe(true)
  expect(await ties(page)).toEqual([undefined, undefined])
  const rev = await page.evaluate(() => window.__shellnote!.doc.rev)

  await page.reload()
  await page.waitForFunction(() => window.__shellnote !== undefined)
  await expect(page.locator('.nw-page .nw-text').first()).toBeVisible()
  await expect.poll(async () => (await ties(page))[0]).toMatchObject({ at: 'over', word: 'Thursday' })
  await page.locator('.nw-desk').evaluate((desk) => desk.scrollTo(0, desk.scrollHeight))
  await expect.poll(async () => (await ties(page))[1]).toMatchObject({ at: 'over', word: 'harbour.' })
  expect(await page.evaluate(() => window.__shellnote!.doc.rev)).toBe(rev)
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()

  await page.locator('.nw-desk').evaluate((desk) => desk.scrollTo(0, 0))
  await drawn(page)
  const mark = page.locator('.nw-pages .nw-ink[data-id="old1"] g')
  const box = (await mark.boundingBox())!
  const start = await wordAt(page, 'Thursday')
  await top(page)
  await page.keyboard.press('Home')
  await page.keyboard.type('Today:')
  await page.keyboard.press('Enter')
  await expect.poll(async () => Math.round((await mark.boundingBox())!.y - (await wordAt(page, 'Thursday')).top - (box.y - start.top))).toBe(0)
  expect((await mark.boundingBox())!.y).toBeGreaterThan(box.y + 10)
})

test('a mark prints on its word, on the page the word prints on', async ({ page }) => {
  await pagesOf(page, [...FULL, ...FULL.map((words) => words.replace('lighthouse', 'harbour')), 'The end.'])
  const words = ['lighthouse', 'harbour']
  await chooseTool(page, 'pen')
  for (const word of words) {
    const at = await wordAt(page, word)
    await page.locator('.nw-desk').evaluate((desk, y) => desk.scrollBy(0, y - 500), at.top)
    await drawn(page)
    await draw(page, ring(await wordAt(page, word)))
  }
  await expect.poll(async () => (await ties(page)).length).toBe(2)
  const middle = ({ left, top: y, right, bottom }: Rect): { x: number; y: number } => ({ x: (left + right) / 2, y: (y + bottom) / 2 })
  await page.evaluate(() => {
    window.print = () => void (document.body.dataset.printed = 'yes')
  })
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes')
  await page.emulateMedia({ media: 'print' })
  const marks = await inkAt(page, '.nw-print')
  for (const [i, word] of words.entries()) {
    // The words as this page draws them: a page's part of the text shows only its own lines.
    const mark = middle(marks[i]!)
    const seen = await page.evaluate(([find, x, y]) => {
      const node = document.elementsFromPoint(x, y).flatMap((el) => [...el.childNodes]).find((one) => one.nodeType === Node.TEXT_NODE && one.textContent!.includes(find))
      if (!node) return undefined
      const range = document.createRange()
      range.setStart(node, node.textContent!.indexOf(find))
      range.setEnd(node, node.textContent!.indexOf(find) + find.length)
      const { left, top: y0, right, bottom } = range.getBoundingClientRect()
      return { left, top: y0, right, bottom }
    }, [word, mark.x, mark.y] as const)
    if (seen) expect(Math.hypot(middle(seen).x - mark.x, middle(seen).y - mark.y), word).toBeLessThan(4)
    else {
      // Below the fold, where the browser finds no element under a spot: the word nearest it.
      const all = await page.evaluate((find) => {
        const out: { x: number; y: number }[] = []
        const walker = document.createTreeWalker(document.querySelector('.nw-print')!, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const at = node.textContent!.indexOf(find)
          if (at === -1) continue
          const range = document.createRange()
          range.setStart(node, at)
          range.setEnd(node, at + find.length)
          const rect = range.getBoundingClientRect()
          out.push({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
        }
        return out
      }, word)
      expect(Math.min(...all.map((one) => Math.hypot(one.x - mark.x, one.y - mark.y))), word).toBeLessThan(4)
    }
  }
})

test.describe('in a browser that cannot break a text over pages by itself', () => {
  test('the same note has its marks at their words, and they go with them there', async ({ page, context }) => {
    const long = Array.from({ length: 20 }, (_, i) => (i === 12 ? `${LINE}Remember the lighthouse. ${LINE}`.trim() : LINE.repeat(2 + ((i * 7) % 4)).trim()))
    await pagesOf(page, long)
    await page.locator('[data-id="t12"]').scrollIntoViewIfNeeded()
    await chooseTool(page, 'pen')
    await draw(page, ring(await wordAt(page, 'lighthouse')))
    await expect.poll(() => ties(page)).toEqual([expect.objectContaining({ text: 't12', word: 'lighthouse.' })])
    const was = from((await inkAt(page))[0]!, await wordAt(page, 'lighthouse'))
    await expect.poll(() => page.evaluate(() => window.__shellnote!.keptRev === window.__shellnote!.doc.rev)).toBe(true)
    const url = page.url()
    await page.goto('about:blank')

    const other = await context.newPage()
    await other.addInitScript(() => {
      const supports = CSS.supports.bind(CSS) as (...asked: string[]) => boolean
      CSS.supports = ((...asked: string[]) => !/column-(?:height|wrap)/u.test(asked[0]!) && supports(...asked)) as typeof CSS.supports
    })
    await other.goto(url)
    await expect(other.locator('.nw-frame[data-run]').first()).toHaveAttribute('data-run', 'pushed')
    await other.locator('[data-id="t12"]').scrollIntoViewIfNeeded()
    await near(other, 'lighthouse', was)
    await top(other)
    await other.keyboard.press('Home')
    for (let i = 0; i < 12; i++) await other.keyboard.press('Enter')
    await near(other, 'lighthouse', was)
    expect(await sheetAt(other, (await inkAt(other))[0]!.bottom)).toBe((await inks(other))[0]!.page)
  })
})
