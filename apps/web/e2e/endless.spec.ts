// A note that is one endless sheet (?sample=endless: a note of two pages joined into one, as a note made before is when
// it becomes Endless). It is written anywhere, its margins too, and nothing jumps: a line drawn across where page 1
// would end stays where it is drawn. The sheet grows down as text is typed at its foot, and to the right as well when it
// is endless every way. A text that ran over the two pages is one text, in one editor, so ↓, Backspace and a selection
// run on where the pages met. It is made pages as it prints, and pages one sheet again, each in one change. A new note
// asks how its paper is laid out: A4 pages, endless down or endless every way, the way usual for its kind marked.
import { expect, test, type Page } from './fixtures.js'
import { chooseTool, paper, toLibrary, type Paper } from './shell.js'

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

/**
 * Write through points (millimetres on the sheet) with the mouse, as a hand does, the middle of them scrolled into view
 * first: where they were on the screen.
 */
async function write(page: Page, points: readonly [number, number][]): Promise<{ x: number; y: number }[]> {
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
  return screen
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

test('endless every way: the sheet grows to the right as things are put near its edge; endless down again, it keeps what is on it', async ({ page }) => {
  await open(page)
  // As wide as the paper: the text's column, 20 to 190 mm, fits it.
  expect((await sheetSize(page)).w).toBe(210)
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Endless every way', exact: true }).click()
  // As far as what lies on it reaches, and a third of the paper's width more to go on.
  await expect.poll(async () => (await sheetSize(page)).w).toBeCloseTo(190 + 70, 0)
  await expect(page.locator('.sh-status')).toContainText('endless every way')
  await chooseTool(page, 'pen')
  // A timeline written on to the right, a stroke at a time, each from the sheet as it then is to past its edge.
  for (const from of [150, 230, 300]) {
    expect(from).toBeLessThan((await sheetSize(page)).w - 10)
    await write(page, wave(from, 60, 70))
    await expect.poll(() => reach(page)).toBeGreaterThan(from + 69)
    await expect.poll(async () => (await sheetSize(page)).w - (await reach(page))).toBeCloseTo(70, 0)
  }
  expect(await reach(page)).toBeGreaterThan(369)
  // Endless down again, as wide as the paper: no room past what lies on it, and nothing on it hidden or moved.
  const drawn = await inks(page)
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Endless down', exact: true }).click()
  await expect.poll(async () => (await sheetSize(page)).w).toBeCloseTo(await reach(page), 0)
  expect(await inks(page)).toEqual(drawn)
})

/**
 * The note as it is kept, to compare with itself: how it shows, its pages and their paper, and what lies on them. Each
 * block's revision is left out: a change taken back by Undo is a change too, and counts.
 */
const kept = (page: Page): Promise<unknown> =>
  page.evaluate(() => {
    const doc = window.__shellnote!.doc
    const blocks = doc.block.list().map((block) => Object.fromEntries(Object.entries(block).filter(([key]) => key !== 'r')))
    return JSON.parse(JSON.stringify({ view: doc.view ?? null, pages: doc.pages, page: doc.page, blocks })) as unknown
  })

/** The note's texts as they lie: each text box's page, its paragraphs, which text it runs on to, and any room kept. */
const texts = (page: Page): Promise<{ page: string; kids: string[]; next: string | null; above: number }[]> =>
  page.evaluate(() => {
    const doc = window.__shellnote!.doc
    return doc.block
      .list()
      .filter((block) => block.type === 'frame')
      .map((block) => {
        const frame = block as unknown as { page: string; kids: string[]; next?: string }
        const above = frame.kids.filter((id) => (doc.block.get(id) as unknown as { above?: number }).above !== undefined).length
        return { page: frame.page, kids: frame.kids, next: frame.next ?? null, above }
      })
  })

/** Show the note another way, from its menu's Page level. */
async function shownAs(page: Page, choice: string): Promise<void> {
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await page.getByRole('menuitemradio', { name: choice, exact: true }).click()
}

test('an endless sheet is made pages as it prints, and pages one endless sheet again: each one change, which Undo takes back exactly', async ({ page }) => {
  await open(page)
  const sheet = await kept(page)
  const [text] = await texts(page)
  // The paragraph that had gone whole onto page 2, below the room kept where page 1 ended: it begins page 2 in print.
  const moved = await page.locator('.nw-page .nw-above').evaluate((el) => (el.nextElementSibling as HTMLElement).dataset.id!)
  const split = text!.kids.indexOf(moved)
  expect(split).toBeGreaterThan(10)

  // Pages: two, cut as it prints, the text running on from page 1 to page 2 where the moved paragraph begins it.
  await shownAs(page, 'Pages, one below another')
  await expect(page.locator('.nw-pages[data-long]')).toHaveCount(0)
  await expect(page.locator('.nw-page')).toHaveCount(2)
  const pages = await page.evaluate(() => window.__shellnote!.doc.pages)
  const parts = await texts(page)
  expect(parts).toHaveLength(2)
  expect(parts[0]).toMatchObject({ page: pages[0], kids: text!.kids.slice(0, split), next: expect.any(String), above: 0 })
  expect(parts[1]).toMatchObject({ page: pages[1], kids: text!.kids.slice(split), next: null, above: 0 })
  await expect(page.locator('.sh-status')).not.toContainText('endless')
  const cut = await kept(page)
  // One change: Undo gives the endless sheet back as it was.
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => kept(page)).toEqual(sheet)
  await expect(page.locator('.nw-pages[data-long]')).toBeVisible()

  // No page breaks: the same pages, shown as one sheet, in the one change.
  await shownAs(page, 'No page breaks')
  await expect(page.locator('.nw-pages[data-long]')).toHaveCount(0)
  await expect(page.locator('.sh-status')).toContainText('no page breaks')
  expect(await kept(page)).toEqual({ ...(cut as object), view: 'seamless' })
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => kept(page)).toEqual(sheet)

  // Pages again, the same pages; then endless every way: one sheet again, the text whole, in one change.
  await shownAs(page, 'Pages, one below another')
  await expect.poll(() => kept(page)).toEqual(cut)
  await shownAs(page, 'Endless every way')
  await expect(page.locator('.nw-pages[data-long]')).toBeVisible()
  await expect(page.locator('.sh-status')).toContainText('endless every way')
  const joined = await texts(page)
  expect(joined).toHaveLength(1)
  expect(joined[0]!.kids).toEqual(text!.kids)
  expect(await page.evaluate(() => window.__shellnote!.doc.pages.length)).toBe(1)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => kept(page)).toEqual(cut)
  // Endless down: one sheet as wide as its paper.
  await shownAs(page, 'Endless down')
  await expect(page.locator('.sh-status')).toContainText('endless down')
  expect(await page.evaluate(() => (window.__shellnote!.doc.page[window.__shellnote!.doc.pages[0]!] as { wide?: true }).wide)).toBeUndefined()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => kept(page)).toEqual(cut)
})

test('endless every way: the sheet grows left as things are put near its left edge, and what was under the pen stays there', async ({ page }) => {
  await open(page)
  await shownAs(page, 'Endless every way')
  // Room left of the paper's edge at once, a third of the paper's width left of the text's column, 20 mm in; shown
  // from the paper's edge, as any sheet is.
  const room = page.locator('.nw-page-left')
  const roomWidth = (): Promise<number> => room.evaluate((el) => Number.parseFloat((el as HTMLElement).style.width))
  await expect.poll(roomWidth).toBeCloseTo(70 - 20, 0)
  const edge = async (): Promise<number> => (await page.locator('.nw-page').boundingBox())!.x - (await page.locator('.nw-desk').boundingBox())!.x
  expect(Math.abs(await edge())).toBeLessThan(2)
  await chooseTool(page, 'pen')
  // A line written in that room, from 40 mm left of the paper's edge: kept whole, never cut at the edge.
  const drawn = await write(page, wave(-40, 60, 30))
  await expect.poll(async () => (await inks(page)).length).toBe(1)
  const [ink] = await inks(page)
  const xs = ink!.strokes.flatMap((stroke) => stroke.pts.filter((_, i) => i % 3 === 0).map((x) => (ink!.x + x) / 100))
  expect(Math.min(...xs)).toBeLessThan(-38)
  // The sheet grew left past it, with room beside it again; and where it was written on the screen, it still is.
  await expect.poll(roomWidth).toBeCloseTo(-Math.min(...xs) + 70, 0)
  const shown = await page.locator('.nw-page svg.nw-ink path').evaluateAll((paths) => Math.min(...paths.map((path) => path.getBoundingClientRect().left)))
  expect(Math.abs(shown - Math.min(...drawn.map((at) => at.x)))).toBeLessThan(3)
  // Endless down again: the line still shows, nothing on the sheet hidden or moved.
  await shownAs(page, 'Endless down')
  await expect.poll(roomWidth).toBeCloseTo(-Math.min(...xs), 0)
  expect(await inks(page)).toEqual([ink])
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

/** A line of a text as it prints, from the top of its paper, in millimetres. */
interface PrintedLine {
  top: number
  bottom: number
}

/** A page as it prints, in millimetres: its size, the part of the long page it shows and where on it, what is drawn. */
interface Printed {
  w: number
  h: number
  /** Where its part of the long page begins, and where on the paper that part lies, from its top to its foot. */
  from: number
  top: number
  bottom: number
  /** Each block of a text drawn on it, with its lines; and each handwriting's box. */
  kids: { id: string; lines: PrintedLine[] }[]
  inks: PrintedLine[]
}

/**
 * Print the note from its menu and read its pages as they print. The print window is the browser's: here it is only
 * asked for, once, after the pages are worked out and drawn; then the pages are laid out as the printer has them.
 */
async function printed(page: Page): Promise<Printed[]> {
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = String(Number(document.body.dataset.printed ?? 0) + 1)
    }
  })
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', '1')
  await page.emulateMedia({ media: 'print' })
  return page.locator('.nw-print').evaluate((print) => {
    const mm = (px: number): number => (px * 25.4) / 96
    const range = document.createRange()
    return [...print.querySelectorAll<HTMLElement>('.nw-print-page > .nw-page')].map((sheet) => {
      const box = sheet.getBoundingClientRect()
      const part = sheet.querySelector('.nw-print-part')!.getBoundingClientRect()
      const on = (rect: DOMRect): PrintedLine => ({ top: mm(rect.top - box.top), bottom: mm(rect.bottom - box.top) })
      const kids = [...sheet.querySelectorAll<HTMLElement>('.nw-print-kid > [data-id]')].map((el) => {
        range.selectNodeContents(el)
        const lines: PrintedLine[] = []
        for (const rect of range.getClientRects()) if (rect.height > 0 && !lines.some((line) => Math.abs(line.top - on(rect).top) < 0.3)) lines.push(on(rect))
        return { id: el.dataset.id!, lines }
      })
      return {
        w: mm(box.width),
        h: mm(box.height),
        from: -Number.parseFloat(sheet.querySelector<HTMLElement>('.nw-print-long')!.style.top),
        top: mm(part.top - box.top),
        bottom: mm(part.bottom - box.top),
        kids,
        inks: [...sheet.querySelectorAll('[data-free="ink"]')].map((el) => on(el.getBoundingClientRect())),
      }
    })
  })
}

/** The lines of a page's texts that print on it: those inside its part. None may lie across its part's edges. */
function shownLines(sheet: Printed): Map<string, PrintedLine[]> {
  const shown = new Map<string, PrintedLine[]>()
  for (const kid of sheet.kids) {
    for (const line of kid.lines) {
      const inside = line.top >= sheet.top - 0.05 && line.bottom <= sheet.bottom + 0.05
      const outside = line.bottom <= sheet.top + 0.05 || line.top >= sheet.bottom - 0.05
      expect(inside || outside, `a line of ${kid.id} cut by the page's edge`).toBe(true)
      if (inside) shown.set(kid.id, [...(shown.get(kid.id) ?? []), line])
    }
  }
  return shown
}

/** Where a block's first line of words begins on the sheet, in millimetres from its top. */
const sheetTop = (page: Page, id: string): Promise<number> =>
  page.evaluate((block) => {
    const el = document.querySelector<HTMLElement>(`.nw-page .ProseMirror [data-id="${block}"]`)!
    const sheet = el.closest<HTMLElement>('.nw-page')!
    const words = document.createRange()
    words.selectNodeContents(el)
    const box = sheet.getBoundingClientRect()
    return ((words.getClientRects()[0]!.top - box.top) / box.height) * Number.parseFloat(sheet.style.height)
  }, id)

/** A PDF's pages' sizes, in millimetres, in order: each page's box as the PDF names it. */
function pdfPages(pdf: Buffer): { w: number; h: number }[] {
  const text = pdf.toString('latin1')
  return [...text.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/gu)].map(([, w, h]) => ({ w: (Number(w) * 25.4) / 72, h: (Number(h) * 25.4) / 72 }))
}

test('printed and as a PDF, a note joined from two pages prints as its two pages, each line whole on one of them', async ({ page }) => {
  await open(page)
  const moved = await page.locator('.nw-page .nw-above').evaluate((el) => (el.nextElementSibling as HTMLElement).dataset.id!)
  const movedTop = await sheetTop(page, moved)
  const pages = await printed(page)
  expect(pages).toHaveLength(2)
  for (const sheet of pages) {
    expect(sheet.w).toBeCloseTo(210, 1)
    expect(sheet.h).toBeCloseTo(297, 1)
  }
  // Page 1 from the paper's top (the long page begins with its top margin) to where its writing ends, 277 mm down.
  expect(pages[0]!.from).toBeCloseTo(0, 2)
  expect(pages[0]!.top).toBeCloseTo(0, 1)
  expect(pages[0]!.bottom).toBeCloseTo(277, 1)
  // Page 2 from there, below its top margin, beginning with the paragraph that had gone whole onto it, as far below
  // where the page begins as it lies on the sheet.
  expect(pages[1]!.from).toBeCloseTo(277, 1)
  expect(pages[1]!.top).toBeCloseTo(20, 1)
  const [first, second] = pages.map(shownLines)
  expect(first!.has(moved)).toBe(false)
  expect(Math.abs(second!.get(moved)![0]!.top - 20 - (movedTop - 277))).toBeLessThan(0.3)
  // Every block of the text prints once, all its lines on one page.
  const kids = await page.evaluate(() => window.__shellnote!.doc.block.list().filter((block) => block.type === 'text').map((block) => block.id))
  for (const id of kids) expect([first!.has(id), second!.has(id)].filter(Boolean), id).toHaveLength(1)
  // The PDF is the same two pages, A4.
  const sizes = pdfPages(await page.pdf({ preferCSSPageSize: true }))
  expect(sizes).toHaveLength(2)
  for (const size of sizes) {
    expect(Math.abs(size.w - 210)).toBeLessThan(0.6)
    expect(Math.abs(size.h - 297)).toBeLessThan(0.6)
  }
  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page.locator('.nw-print')).toHaveCount(0)
})

test('empty lines print as tall as they show, so every line on page 1 prints where the sheet has it', async ({ page }) => {
  await open(page)
  const ids = await page.locator('.nw-page .ProseMirror > [data-id]').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.id!))
  await page.locator(`.nw-page [data-id="${ids[0]}"]`).click()
  await page.keyboard.press('End')
  await caretTaken(page)
  await page.keyboard.press('Enter')
  await caretTaken(page)
  await page.keyboard.press('Enter')
  await expect(page.locator('.nw-page .ProseMirror > [data-id]')).toHaveCount(ids.length + 2)
  const shown = new Map<string, number>()
  for (const id of [ids[1]!, ids[10]!, ids[30]!]) shown.set(id, await sheetTop(page, id))
  const [first] = (await printed(page)).map(shownLines)
  for (const [id, top] of shown) expect(Math.abs(first!.get(id)![0]!.top - top), id).toBeLessThan(0.3)
})

test('handwriting where page 1 would end prints at the top of page 2, and what lies below it as much lower', async ({ page }) => {
  await open(page)
  await chooseTool(page, 'pen')
  // In the left margin, across 277 mm, where page 1's writing area ends.
  await write(page, wave(5, 279, 12))
  await expect.poll(async () => (await inks(page)).length).toBe(1)
  const [ink] = await inks(page)
  const inkTop = Math.min(...ink!.strokes.flatMap((stroke) => stroke.pts.filter((_, i) => i % 3 === 1).map((y) => (ink!.y + y) / 100)))
  expect(inkTop).toBeLessThan(277)
  // Where the paragraph below it begins on the sheet.
  const moved = await page.locator('.nw-page .nw-above').evaluate((el) => (el.nextElementSibling as HTMLElement).dataset.id!)
  const below = await sheetTop(page, moved)
  const pages = await printed(page)
  expect(pages).toHaveLength(2)
  // Page 1 ends above it; page 2 begins with it, at its top margin.
  expect(pages[0]!.bottom).toBeCloseTo(inkTop, 1)
  expect(pages[0]!.inks.every((box) => box.top >= pages[0]!.bottom - 1)).toBe(true)
  expect(pages[1]!.from).toBeCloseTo(inkTop, 1)
  expect(pages[1]!.inks).toHaveLength(1)
  expect(pages[1]!.inks[0]!.top).toBeGreaterThan(18)
  expect(pages[1]!.inks[0]!.top).toBeLessThan(20.5)
  // The paragraph below it on the sheet, as far below it on paper.
  expect(Math.abs(shownLines(pages[1]!).get(moved)![0]!.top - 20 - (below - pages[1]!.from))).toBeLessThan(0.3)
  // The note itself is untouched: the handwriting where it was written.
  expect((await inks(page))[0]).toEqual(ink)
})

test('handwriting most of which lies above where page 1 would end prints whole on page 1, into its bottom margin', async ({ page }) => {
  await open(page)
  await chooseTool(page, 'pen')
  // In the left margin, from some 272 to 278 mm: across 277 mm, where page 1's writing area ends, most of it above.
  await write(page, wave(5, 275, 12))
  await expect.poll(async () => (await inks(page)).length).toBe(1)
  const [ink] = await inks(page)
  const ys = ink!.strokes.flatMap((stroke) => stroke.pts.filter((_, i) => i % 3 === 1).map((y) => (ink!.y + y) / 100))
  expect(Math.min(...ys)).toBeLessThan(277)
  expect(Math.max(...ys)).toBeGreaterThan(277)
  expect((277 - Math.min(...ys)) * 2).toBeGreaterThan(Math.max(...ys) - Math.min(...ys))
  const pages = await printed(page)
  expect(pages).toHaveLength(2)
  // Page 1 ends where its writing area does, and prints the handwriting whole, its foot in the bottom margin.
  expect(pages[0]!.bottom).toBeCloseTo(277, 0)
  expect(pages[0]!.inks).toHaveLength(1)
  expect(pages[0]!.inks[0]!.bottom).toBeGreaterThan(277.5)
  // Page 2 does not print it again.
  expect(pages[1]!.inks).toHaveLength(0)
})

test('a paragraph across where page 1 would end prints between two of its lines, two or more on each page', async ({ page }) => {
  await open(page)
  // Page 1's last line, written on until it runs some lines past where page 1's writing area ends.
  const last = await page.locator('.nw-page .nw-above').evaluate((el) => (el.previousElementSibling as HTMLElement).dataset.id!)
  await page.locator(`.nw-page [data-id="${last}"]`).click()
  await page.keyboard.press('End')
  await caretTaken(page)
  await page.keyboard.insertText(' And then the writing went on, '.repeat(24).trim())
  await expect.poll(() => page.evaluate((id) => (window.__shellnote!.doc.block.get(id) as unknown as { md: string }).md.length, last)).toBeGreaterThan(700)
  const pages = await printed(page)
  expect(pages).toHaveLength(2)
  const [first, second] = pages.map(shownLines)
  // Its first lines end page 1, the rest begin page 2 at its top margin: two or more on each.
  expect(first!.get(last)!.length).toBeGreaterThanOrEqual(2)
  expect(second!.get(last)!.length).toBeGreaterThanOrEqual(2)
  expect(second!.get(last)![0]!.top).toBeCloseTo(20, 0)
  // Every line of it prints, once: as many as it has.
  const kid = pages[0]!.kids.find((each) => each.id === last)!
  expect(first!.get(last)!.length + second!.get(last)!.length).toBe(kid.lines.length)
  // Page 1 ends between two of its lines, at the top of the first that page 2 begins with.
  expect(pages[1]!.from).toBeGreaterThan(260)
  expect(pages[1]!.from).toBeLessThanOrEqual(277)
})

test('endless every way: the whole note prints on A4 at one size, its farthest left and right across the paper, printed and as a PDF', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Endless every way', exact: true }).click()
  await chooseTool(page, 'pen')
  // A timeline written on to the right, a stroke at a time, past where the paper ends.
  for (const from of [150, 230, 300]) {
    await write(page, wave(from, 60, 70))
    await expect.poll(() => reach(page)).toBeGreaterThan(from + 69)
  }
  // How far the handwriting itself reaches, in millimetres.
  const wide = Math.max(...(await inks(page)).flatMap((ink) => ink.strokes.flatMap((stroke) => stroke.pts.filter((_, i) => i % 3 === 0).map((x) => (ink.x + x) / 100))))
  expect(wide).toBeGreaterThan(360)
  // From the text's left edge, 20 mm in, to the timeline's end, a margin beside each, made as small as A4 is wide:
  // each page takes as much more of the sheet, so the note's two pages of words and the timeline go on one.
  const pages = await printed(page)
  expect(pages).toHaveLength(1)
  expect(pages[0]!.w).toBeCloseTo(210, 1)
  expect(pages[0]!.h).toBeCloseTo(297, 1)
  const fit = 210 / (wide + 20)
  const shown = await page.locator('.nw-print').evaluate((print) => {
    const mm = (px: number): number => (px * 25.4) / 96
    const sheet = print.querySelector<HTMLElement>('.nw-print-page > .nw-page')!.getBoundingClientRect()
    const column = print.querySelector<HTMLElement>('.nw-print-page .nw-frame')!.getBoundingClientRect()
    const inks = [...print.querySelectorAll<SVGPathElement>('.nw-print-page [data-free="ink"] path')].map((el) => el.getBoundingClientRect())
    return { width: mm(column.width), left: mm(column.left - sheet.left), right: Math.max(...inks.map((box) => mm(box.right - sheet.left))) }
  })
  // The text as much smaller, from the paper's margin as much smaller; the timeline's end inside the paper's edge.
  expect(shown.width).toBeCloseTo(170 * fit, 0)
  expect(shown.left).toBeCloseTo(20 * fit, 0)
  expect(shown.right).toBeLessThan(210)
  expect(shown.right).toBeGreaterThan(210 - 20 * fit - 2)
  // It names A4 for the printer, and the PDF has the page at it.
  const named = [...(await page.locator('.nw-print style').textContent())!.matchAll(/size: ([\d.]+)mm ([\d.]+)mm/gu)].map(([, w, h]) => [Number(w), Number(h)])
  expect(named).toEqual([[210, 297]])
  const sizes = pdfPages(await page.pdf({ preferCSSPageSize: true }))
  expect(sizes).toHaveLength(1)
  expect(Math.abs(sizes[0]!.w - 210)).toBeLessThan(0.6)
})

/**
 * A new note of a kind from the library's New menu, its paper as the question it starts with is answered (Enter: the
 * way marked for it), open: which way was marked, its first page as the note has it, then back to the library.
 */
async function made(page: Page, kind: 'Text note' | 'Sketch' | 'Mixed', way?: Paper): Promise<{ marked: string | null; long: boolean; wide: boolean; bg: string; shown: boolean }> {
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: new RegExp(`^${kind}`, 'u') }).click()
  const marked = await page.getByRole('dialog', { name: /its paper$/u }).locator('[data-marked] b').textContent()
  await paper(page, way)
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
  return { marked, ...sheet, shown }
}

test('a new note asks how its paper is laid out, the way usual for its kind marked; Escape makes none, and a board is not asked', async ({ page }) => {
  await page.goto('/')
  // Enter: the way marked, a text note endless down, a sketch endless every way on dots, a mixed note A4 pages.
  expect(await made(page, 'Text note')).toMatchObject({ marked: 'A4, endless down', long: true, wide: false, shown: true })
  expect(await made(page, 'Sketch')).toEqual({ marked: 'Endless every way', long: true, wide: true, bg: 'dots', shown: true })
  expect(await made(page, 'Mixed')).toMatchObject({ marked: 'A4 pages', long: false, shown: false })
  // Any way for any kind, with a click.
  expect(await made(page, 'Sketch', 'A4 pages')).toMatchObject({ long: false, bg: 'dots', shown: false })
  expect(await made(page, 'Text note', 'A4 pages')).toMatchObject({ long: false, shown: false })
  expect(await made(page, 'Mixed', 'Endless every way')).toMatchObject({ long: true, wide: true, shown: true })
  // Escape: no note is made, so the board made next is the seventh note.
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Text note/u }).click()
  await expect(page.getByRole('dialog', { name: /its paper$/u })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: /its paper$/u })).toHaveCount(0)
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Board/u }).click()
  await expect.poll(() => page.evaluate(() => window.__shellnote?.doc.kind)).toBe('board')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Untitled 7')
  await expect(page.getByRole('dialog', { name: /its paper$/u })).toHaveCount(0)
})
