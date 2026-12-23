// What a canvas's cards show besides words: a note of the library as it is now, chosen by its name, dragged from the
// library's list or named in a line, drawn again as it changes, scrolled in its card and opened by a double-click; a
// PDF to be read in its card, a picture, and any other file by its name, dropped, pasted or chosen, saved with the
// canvas and given back whole; words pasted; a card whose note is gone; and pictures on a flowchart.
import { expect, test, type Locator, type Page } from './fixtures.js'

type At = { x: number; y: number }
interface Given {
  name: string
  type: string
  /** Its bytes, as base64. */
  bytes: string
}

const base64 = (words: string): string => Buffer.from(words, 'latin1').toString('base64')
const CSV: Given = { name: 'numbers.csv', type: 'text/csv', bytes: base64('a,b\n1,2\n') }
const PDF: Given = { name: 'report.pdf', type: '', bytes: base64('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF') }
/** A picture 2 by 1 pixels. */
const PNG: Given = { name: 'dot.png', type: 'image/png', bytes: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwyBNAAy4AX7m0aBUQAAAABJRU5ErkJggg==' }

/** Lines typed into the terminal, which is then closed, so it covers nothing. */
async function terminal(page: Page, ...lines: string[]): Promise<string[]> {
  await page.keyboard.press('Control+Shift+P')
  const box = page.getByRole('textbox', { name: 'Terminal line' })
  const outputs = page.locator('.nw-terminal-out')
  const said: string[] = []
  for (const line of lines) {
    const before = await outputs.count()
    await box.fill(line)
    await box.press('Enter')
    await expect(outputs).toHaveCount(before + 1)
    said.push(await outputs.last().innerText())
  }
  await box.press('Escape')
  await expect(box).toBeHidden()
  return said
}

/** Notes made, then a board open: a canvas called Ideas, or a flowchart. */
async function board(page: Page, type: 'canvas' | 'board', ...before: string[]): Promise<{ desk: Locator; area: { x: number; y: number; width: number; height: number } }> {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, ...before, `note.new type=${type} name="Ideas"`)
  const desk = page.locator('div.nw-board')
  await expect.poll(async () => (await desk.boundingBox())!.height).toBeGreaterThan(500)
  return { desk, area: (await desk.boundingBox())! }
}

/** Files, or a note of the library's list, let go at a point of the screen; whether anything took them. */
const drop = (page: Page, at: At, given: { files?: Given[]; note?: string }): Promise<boolean> =>
  page.evaluate(
    ({ spot, files = [], note }) => {
      const data = new DataTransfer()
      for (const file of files) data.items.add(new File([Uint8Array.from(atob(file.bytes), (c) => c.charCodeAt(0))], file.name, { type: file.type }))
      if (note !== undefined) data.setData('application/x-shellnote-note', note)
      const el = document.elementFromPoint(spot.x, spot.y)!
      const send = (type: string): boolean => !el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: spot.x, clientY: spot.y, dataTransfer: data }))
      send('dragover')
      return send('drop')
    },
    { spot: at, ...given },
  )

/** Files or words pasted with nothing typed in. */
const paste = (page: Page, given: { files?: Given[]; words?: string }): Promise<void> =>
  page.evaluate(({ files = [], words }) => {
    const data = new DataTransfer()
    for (const file of files) data.items.add(new File([Uint8Array.from(atob(file.bytes), (c) => c.charCodeAt(0))], file.name, { type: file.type }))
    if (words !== undefined) data.setData('text/plain', words)
    window.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  }, given)

/** Whether this browser reads PDFs itself: Edge and Chrome do, the small Chromium the tests may run in does not. */
const readsPdf = (page: Page): Promise<boolean> => page.evaluate(() => navigator.pdfViewerEnabled)
const embeds = (desk: Locator, name: string): Locator => desk.locator('.nw-embed', { hasText: name })
const blocks = (page: Page): Promise<Record<string, unknown>[]> => page.evaluate(() => window.__shellnote!.doc.block.list().map((block) => ({ ...block })))
const GOA = ['note.new type=text name="Trip to Goa"', 'text.add role=heading level=1\nPacking\nend', ...Array.from({ length: 14 }, (_, i) => `text.add role=paragraph\nLine ${i + 1}: the beach in the morning, the market in the evening, and a boat on the river when the sea is calm.\nend`)]

test('a note chosen by its name is shown on its card, scrolled there, opened, and drawn again as it changes', async ({ page }) => {
  const { desk, area } = await board(page, 'canvas', ...GOA, 'note.new type=text name="Bills"')
  await page.getByRole('button', { name: 'Note', exact: true }).click()
  const pick = page.getByRole('dialog', { name: 'Put a note on the canvas' })
  await expect(pick.getByRole('combobox')).toBeFocused()
  // The last edited first, and never this canvas itself.
  await expect(pick.getByRole('option')).toHaveText(['Bills', 'Trip to Goa'])
  await page.keyboard.type('goa')
  await expect(pick.getByRole('option')).toHaveText(['Trip to Goa'])
  await page.keyboard.press('Enter')
  await expect(pick).toHaveCount(0)
  const card = embeds(desk, 'Trip to Goa')
  await expect(card.locator('.nw-embed-over')).toHaveText('Trip to Goa')
  await expect(card.locator('h1')).toHaveText('Packing')
  // Nothing drawn in the card can be found as this note's own.
  expect(await card.locator('.nw-embed-body [data-id], .nw-embed-body [data-page]').count()).toBe(0)

  // Chosen as it is put there: the wheel over it scrolls it, and the canvas stays.
  const body = card.locator('.nw-embed-body')
  const box = (await card.boundingBox())!
  await page.mouse.move(box.x + 60, box.y + 80)
  await page.mouse.wheel(0, 150)
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(50)
  expect((await card.boundingBox())!.y).toBeCloseTo(box.y, 0)
  // Let go of, the wheel moves the canvas again.
  await page.mouse.click(area.x + 30, area.y + 300)
  await page.mouse.move(box.x + 60, box.y + 80)
  await page.mouse.wheel(0, 40)
  await expect.poll(async () => (await card.boundingBox())!.y).toBeLessThan(box.y - 20)
  await page.mouse.wheel(0, -40)

  // A double-click opens the note itself; what is written there shows on the card.
  await page.mouse.dblclick(box.x + 60, box.y + 80)
  await expect(page.locator('.sh-tab[aria-selected="true"]')).toHaveAttribute('aria-label', 'Trip to Goa')
  await terminal(page, 'text.rewrite block="Packing"\nPacking list\nend', 'note.rename name="Goa in March"', 'note.open note="Ideas"')
  await expect(desk.locator('.nw-embed h1')).toHaveText('Packing list')
  await expect(desk.locator('.nw-embed-over')).toHaveText('Goa in March')
})

test('a note dragged from the list becomes a card, at the right it opens beside; its card says when it is gone', async ({ page }) => {
  const { desk, area } = await board(page, 'canvas', 'note.new type=text name="Bills"', 'text.add role=paragraph\nPay the rent\nend', 'note.new type=board name="How we decide"', 'board.draw\nflowchart TD\nA([Start]) --> B[End]\nend')
  const ids = await page.evaluate(async () => Object.fromEntries((await window.__shellnote!.commands.places.notes!.list()).map((note) => [note.title, note.id])))
  expect(await drop(page, { x: area.x + 300, y: area.y + 300 }, { note: ids['Bills']! })).toBe(true)
  await expect(embeds(desk, 'Bills').locator('.nw-embed-body')).toContainText('Pay the rent')
  // A board is drawn whole, its steps in it.
  await terminal(page, 'board.note note="How we decide" after="Bills"')
  await expect(embeds(desk, 'How we decide').locator('.nw-step')).toHaveCount(2)
  expect((await blocks(page)).filter((block) => block.type === 'embed').map((block) => block.note)).toEqual([ids['Bills'], ids['How we decide']])
  // Itself, never: nothing is put there.
  await drop(page, { x: area.x + 200, y: area.y + 200 }, { note: ids['Ideas']! })
  await expect(desk.locator('.nw-embed')).toHaveCount(2)

  // The note deleted, its card keeps its name and says so.
  await terminal(page, 'library.open', 'note.delete note="Bills"', 'note.open note="Ideas"')
  await expect(embeds(desk, 'Bills')).toContainText('Not in this library')

  // Over the right quarter, a note opens beside the canvas, as beside any note.
  expect(await drop(page, { x: area.x + area.width - 60, y: area.y + 300 }, { note: ids['How we decide']! })).toBe(true)
  await expect(page.locator('div.nw-board')).toHaveCount(2)
})

test('a note changed beside the canvas is drawn again on its card', async ({ page }) => {
  const { desk } = await board(page, 'canvas', 'note.new type=text name="Bills"', 'text.add role=paragraph\nPay the rent\nend')
  await terminal(page, 'board.note note="Bills"')
  await expect(desk.locator('.nw-embed-body')).toContainText('Pay the rent')
  await page.evaluate(() => window.__shellnote!.commands.press('note.beside', { note: 'Bills' }))
  const words = page.locator('.nw-page .ProseMirror').getByText('Pay the rent')
  await words.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' on Friday')
  await expect(desk.locator('.nw-embed-body')).toContainText('Pay the rent on Friday')
})

test('files dropped are cards: a PDF read in its own, a picture, any other by name; kept, given back, undone together', async ({ page }) => {
  const { desk, area } = await board(page, 'canvas')
  await drop(page, { x: area.x + 300, y: area.y + 200 }, { files: [PDF, CSV, PNG] })
  const reads = await readsPdf(page)
  const pdf = embeds(desk, 'report.pdf')
  await expect(pdf.locator('.nw-embed-over')).toHaveCount(reads ? 1 : 0)
  if (reads) await expect(pdf.locator('iframe')).toHaveAttribute('src', /^blob:/u)
  const csv = embeds(desk, 'numbers.csv')
  await expect(csv).toContainText('8 bytes')
  await expect(desk.locator('[data-free="image"] img')).toHaveCount(1)
  await expect(desk.locator('.nw-chosen')).toHaveCount(3)
  const kept = await page.evaluate(() => Object.values(window.__shellnote!.doc.asset).map((asset) => asset.mime))
  expect(kept.sort()).toEqual(['application/pdf', 'image/png', 'text/csv'])
  // None lies on another.
  const boxes = (await blocks(page)).filter((block) => 'page' in block) as unknown as { x: number; y: number; w: number; h: number }[]
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true)

  // Its viewer takes a press only once the card is gone into, and no longer after a press elsewhere.
  if (reads) {
    const presses = (): Promise<string> => pdf.locator('iframe').evaluate((el) => getComputedStyle(el).pointerEvents)
    expect(await presses()).toBe('none')
    const at = (await pdf.boundingBox())!
    await page.mouse.dblclick(at.x + 60, at.y + 60)
    await expect(pdf).toHaveAttribute('data-inside', '')
    expect(await presses()).toBe('auto')
    await page.mouse.click(area.x + 20, area.y + area.height - 30)
    await expect(pdf).not.toHaveAttribute('data-inside', '')
  }

  // The file given back, as it was.
  await csv.click()
  const saved = page.waitForEvent('download')
  await page.getByRole('toolbar', { name: 'The card' }).getByRole('button', { name: 'Save a copy' }).click()
  const file = await saved
  expect(file.suggestedFilename()).toBe('numbers.csv')
  const chunks: Buffer[] = []
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer)
  expect(Buffer.concat(chunks).toString()).toBe('a,b\n1,2\n')

  // Kept with the canvas in the library.
  await expect.poll(() => page.evaluate(() => window.__shellnote!.keptRev === window.__shellnote!.doc.rev)).toBe(true)
  await page.reload()
  if (reads) await expect(pdf.locator('iframe')).toHaveAttribute('src', /^blob:/u)
  await expect(csv).toContainText('8 bytes')
})

test('a browser that reads no PDFs shows one by its name, never gone into, and gives it back whole', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'pdfViewerEnabled', { get: () => false }))
  const { desk, area } = await board(page, 'canvas')
  await drop(page, { x: area.x + 300, y: area.y + 200 }, { files: [PDF] })
  const pdf = embeds(desk, 'report.pdf')
  await expect(pdf).toHaveCount(1)
  await expect(pdf).toContainText('bytes')
  await expect(desk.locator('iframe')).toHaveCount(0)
  const at = (await pdf.boundingBox())!
  await page.mouse.dblclick(at.x + 60, at.y + 60)
  await expect(pdf).not.toHaveAttribute('data-inside', '')
  const saved = page.waitForEvent('download')
  await page.getByRole('toolbar', { name: 'The card' }).getByRole('button', { name: 'Save a copy' }).click()
  const chunks: Buffer[] = []
  for await (const chunk of await (await saved).createReadStream()) chunks.push(chunk as Buffer)
  expect(Buffer.concat(chunks).toString('base64')).toBe(PDF.bytes)
})

test('one step of Undo takes back all that was dropped together; a file that cannot be kept says why', async ({ page }) => {
  const { desk, area } = await board(page, 'canvas')
  const told: string[] = []
  page.on('dialog', (dialog) => {
    told.push(dialog.message())
    void dialog.accept()
  })
  await drop(page, { x: area.x + 300, y: area.y + 200 }, { files: [CSV, { name: 'broken.png', type: 'image/png', bytes: base64('no picture') }] })
  await expect(embeds(desk, 'numbers.csv')).toHaveCount(1)
  await expect.poll(() => told).toEqual(['broken.png: This picture could not be read. The file may be damaged.'])
  await page.keyboard.press('Control+z')
  await expect(desk.locator('.nw-embed')).toHaveCount(0)
  expect(await page.evaluate(() => Object.keys(window.__shellnote!.doc.asset).length)).toBe(0)
})

test('words pasted on the bare canvas are a card, a picture pasted is one, and typing takes its own paste', async ({ page }) => {
  const { desk } = await board(page, 'canvas')
  await paste(page, { words: '# Shopping\n\n- bread\n- milk' })
  const card = desk.locator('.nw-frame[data-card]', { hasText: 'Shopping' })
  await expect(card.locator('h1')).toHaveText('Shopping')
  await expect(card).toContainText('bread')
  await paste(page, { files: [PNG] })
  await expect(desk.locator('[data-free="image"] img')).toHaveCount(1)
  await expect(desk.locator('.nw-frame[data-card]')).toHaveCount(1)
})

test('a flowchart takes pictures, and says that other files go on a canvas', async ({ page }) => {
  const { desk, area } = await board(page, 'board')
  const told: string[] = []
  page.on('dialog', (dialog) => {
    told.push(dialog.message())
    void dialog.accept()
  })
  await drop(page, { x: area.x + 300, y: area.y + 200 }, { files: [PNG] })
  await expect(desk.locator('[data-free="image"] img')).toHaveCount(1)
  await drop(page, { x: area.x + 300, y: area.y + 400 }, { files: [CSV] })
  await expect.poll(() => told).toEqual(['numbers.csv: A flowchart takes pictures: PNG, JPEG, GIF, WebP and AVIF. Any other file goes on a canvas.'])
  await paste(page, { words: 'words pasted' })
  expect((await blocks(page)).map((block) => block.type)).toEqual(['image'])
  // And its row's Picture button, under More.
  await page.getByRole('toolbar', { name: 'Board' }).getByRole('button', { name: 'More', exact: true }).click()
  const asked = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Picture' }).click()
  await (await asked).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from(PNG.bytes, 'base64') })
  await expect(desk.locator('[data-free="image"] img')).toHaveCount(2)
})

test('the bar and the AI button stay by what is chosen as the canvas zooms', async ({ page }) => {
  const { desk, area } = await board(page, 'canvas', 'note.new type=text name="Bills"')
  await terminal(page, 'board.note note="Bills"')
  const card = desk.locator('.nw-embed')
  await page.getByRole('button', { name: 'The whole canvas' }).click()
  await card.click({ position: { x: 40, y: 40 } })
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, 300)
  await page.keyboard.up('Control')
  await expect(async () => {
    const bar = (await desk.getByRole('toolbar', { name: 'The card' }).boundingBox())!
    const ai = (await page.locator('.nw-ai-button').boundingBox())!
    expect(Math.abs(ai.y + ai.height / 2 - (bar.y + bar.height / 2))).toBeLessThan(12)
    expect(Math.min(Math.abs(ai.x - (bar.x + bar.width)), Math.abs(ai.x + ai.width - bar.x))).toBeLessThan(20)
  }).toPass({ timeout: 4000 })
})

test('a canvas prints whole on one sheet, its notes on their cards; a chosen group alone; a file by its name', async ({ page }) => {
  const { desk, area } = await board(page, 'canvas', 'note.new type=text name="Bills"', 'text.add role=paragraph\nPay the rent\nend', 'diagram.add\nflowchart TD\nA --> B\nend')
  await page.evaluate(() => {
    window.print = () => void ((window as unknown as { printed: number }).printed = 1)
  })
  await terminal(page, 'board.note note="Bills"', 'board.add before="Bills"\n# The plan\nend', 'board.area block="The plan" words="Now"')
  await drop(page, { x: area.x + 200, y: area.y + 600 }, { files: [PDF] })
  await expect(embeds(desk, 'report.pdf')).toHaveCount(1)
  await expect(desk.locator('iframe')).toHaveCount((await readsPdf(page)) ? 1 : 0)
  const sheets = page.locator('.nw-print .nw-print-page')
  const done = async (): Promise<void> => {
    await page.waitForFunction(() => (window as unknown as { printed?: number }).printed === 1)
    await page.evaluate(() => {
      delete (window as unknown as { printed?: number }).printed
      window.dispatchEvent(new Event('afterprint'))
    })
    await expect(page.locator('.nw-print')).toHaveCount(0)
  }
  await terminal(page, 'edit.select what=none', 'note.print')
  await expect(sheets).toHaveCount(1)
  await expect(sheets.locator('.nw-embed-body')).toContainText('Pay the rent')
  // The diagram of the note shown is drawn, not its code.
  await expect(sheets.locator('.nw-embed-body .nw-diagram svg')).toHaveCount(1)
  await expect(sheets.locator('.nw-embed-over')).toHaveText('Bills')
  await expect(sheets.locator('.nw-area-name')).toHaveText('Now')
  await expect(sheets.locator('.nw-embed', { hasText: 'report.pdf' })).toBeAttached()
  expect(await sheets.locator('iframe').count()).toBe(0)
  await done()
  // The group chosen by its name: what lies in it, on a sheet of its own.
  await page.getByRole('button', { name: 'The whole canvas' }).click()
  await desk.locator('.nw-area-name').click()
  await terminal(page, 'note.print')
  await expect(sheets).toHaveCount(1)
  await expect(sheets).toContainText('The plan')
  await expect(sheets.locator('.nw-embed')).toHaveCount(0)
  await done()
})

test("find lights a card's words, a group's name, an arrow's words and a note's title, and replaces all but the title", async ({ page }) => {
  const { desk } = await board(page, 'canvas', 'note.new type=text name="The rent of March"')
  await terminal(page, 'board.note note="The rent of March"', 'board.add before="The rent of March"\nPay the rent\nend', 'board.link from="Pay the rent" to="The rent of March" label="rent day"', 'board.area block="Pay the rent" words="Rent"')
  await page.keyboard.press('Control+f')
  await page.getByRole('textbox', { name: 'Find', exact: true }).fill('rent')
  await expect(page.locator('.nw-find-count')).toHaveText(/of 4$/u)
  const lit = (): Promise<number> => page.evaluate(() => ['nw-found', 'nw-found-now'].reduce((sum, name) => sum + (CSS.highlights.get(name)?.size ?? 0), 0))
  await expect.poll(lit).toBe(4)
  await page.getByRole('button', { name: 'Replace', exact: true }).first().click()
  await page.getByRole('textbox', { name: 'Replace with' }).fill('bill')
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(page.locator('.nw-find-count')).toHaveText('3 replaced')
  await expect(desk.locator('.nw-area-name')).toHaveText('bill')
  await expect(desk.locator('.nw-link text')).toHaveText('bill day')
  await expect(desk.locator('.nw-embed-over')).toHaveText('The rent of March')
})
