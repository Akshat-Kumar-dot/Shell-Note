// "/" on an empty line: the list it opens, narrowed by typing and chosen from with the keys or the pointer; what each
// entry makes of the line; and a formula written, then changed.
import { expect, test, type Page } from './fixtures.js'

const list = (page: Page) => page.getByRole('listbox', { name: 'Make this line' })
const lines = (page: Page) => list(page).getByRole('option')
const chosen = (page: Page) => list(page).getByRole('option', { selected: true })

type Shown = { type: string; role?: string; md?: string; tex?: string; rows?: string[][] }
const blocks = (page: Page): Promise<Shown[]> =>
  page.evaluate(() => {
    const { doc } = window.__shellnote!
    const frame = doc.block.get(doc.page[doc.pages[0]!]!.free[0]!) as unknown as { kids: string[] }
    return frame.kids.map((id) => {
      const { type, role, md, tex, rows } = doc.block.get(id) as unknown as Shown
      return JSON.parse(JSON.stringify({ type, role, md, tex, rows })) as Shown
    })
  })

/** Once the editor has heard where the caret is, which is a moment after the key that moved it. */
const atLineEnd = (page: Page) =>
  page.waitForFunction(() => {
    const { $from } = (document.activeElement as Element & { editor: { state: { selection: { $from: { parentOffset: number; parent: { content: { size: number } } } } } } }).editor.state.selection
    return $from.parentOffset === $from.parent.content.size
  })

async function newNote(page: Page): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
}

test('"/" on an empty line opens the list; typing narrows it, the arrows and Enter choose, one Undo takes it back', async ({ page }) => {
  await newNote(page)
  await page.keyboard.type('/')
  await expect(lines(page)).toHaveCount(11)
  await expect(chosen(page)).toContainText('Heading 1')
  // The text names the line chosen to a screen reader, and keeps the caret.
  const text = page.locator('.nw-frame .ProseMirror').first()
  await expect(text).toHaveAttribute('aria-activedescendant', 'nw-slash-h1')
  await expect(text).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(chosen(page)).toContainText('Diagram')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(chosen(page)).toContainText('Heading 2')
  await page.keyboard.type('num')
  await expect(lines(page)).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(list(page)).toHaveCount(0)
  await page.keyboard.type('First')
  expect(await blocks(page)).toEqual([{ type: 'text', role: 'oli', md: 'First' }])
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  expect(await blocks(page)).toEqual([{ type: 'text', role: 'p', md: '/num' }])
  await expect(list(page)).toHaveCount(0)
})

test('it stays away inside words, after a paste, and at a word it does not know; Escape puts it away, and what was typed stays', async ({ page }) => {
  await newNote(page)
  await page.keyboard.type('and/or')
  await expect(list(page)).toHaveCount(0)
  await page.keyboard.press('Enter')
  await page.keyboard.type('/usr/bin')
  await expect(list(page)).toHaveCount(0)
  await page.keyboard.press('Enter')
  await page.keyboard.type('/h')
  await expect(lines(page)).toHaveCount(3)
  await page.keyboard.press('Escape')
  await expect(list(page)).toHaveCount(0)
  await page.keyboard.type('ea')
  await expect(list(page)).toHaveCount(0)
  // Enter is a line's own again.
  await page.keyboard.press('Enter')
  // A slip put right brings it back.
  await page.keyboard.type('/tabel')
  await expect(list(page)).toHaveCount(0)
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(chosen(page)).toContainText('Table')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/q')
  await expect(lines(page)).toHaveCount(1)
  // A press elsewhere puts it away too.
  await page.getByText('and/or').click()
  await expect(list(page)).toHaveCount(0)
  expect((await blocks(page)).map((block) => block.md)).toEqual(['and/or', '/usr/bin', '/hea', '/tab', '/q'])
})

test('a table of the size typed, with the caret in its first cell; a line chosen with the pointer', async ({ page }) => {
  await newNote(page)
  await page.keyboard.type('/table 4x2')
  await expect(chosen(page)).toContainText('4 × 2')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Wave')
  expect((await blocks(page))[0]).toEqual({ type: 'table', rows: [['Wave', '', '', ''], ['', '', '', '']] })
  // No list inside a cell.
  await page.keyboard.press('Tab')
  await page.keyboard.type('/')
  await expect(list(page)).toHaveCount(0)
  // Under the table, the line it was typed on is still there to go on in.
  await page.locator('.nw-frame .nw-text').last().click()
  await page.keyboard.type('/')
  await lines(page).filter({ hasText: 'Quote' }).click()
  await page.keyboard.type('Said')
  expect((await blocks(page))[1]).toEqual({ type: 'text', role: 'quote', md: 'Said' })
})

test('a formula is written in its box, refused with why when it is broken, and written again with a double-click', async ({ page }) => {
  await newNote(page)
  await page.keyboard.type('/form')
  await page.keyboard.press('Enter')
  const box = page.getByRole('dialog', { name: 'Formula' })
  const field = box.getByRole('textbox', { name: 'Formula in LaTeX' })
  await expect(field).toBeFocused()
  await page.keyboard.type('\\frac{1}{2')
  await page.keyboard.press('Enter')
  await expect(box.getByRole('alert')).toContainText('never closed')
  await page.keyboard.type('} m v^2')
  await expect(box.getByRole('alert')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(box).toHaveCount(0)
  await page.keyboard.type('is the energy')
  expect(await blocks(page)).toEqual([{ type: 'math', tex: '\\frac{1}{2} m v^2' }, { type: 'text', role: 'p', md: 'is the energy' }])
  await page.locator('.nw-frame .nw-math').dblclick()
  await expect(field).toHaveValue('\\frac{1}{2} m v^2')
  await field.fill('E = m c^2')
  await box.getByRole('button', { name: 'Change' }).click()
  expect((await blocks(page))[0]).toEqual({ type: 'math', tex: 'E = m c^2' })
  // Escape changes nothing, and a new one let go leaves what was typed. (A moment on, so that it is no third click.)
  await page.waitForTimeout(600)
  await page.locator('.nw-frame .nw-math').dblclick()
  await field.fill('F')
  await page.keyboard.press('Escape')
  expect((await blocks(page))[0]).toEqual({ type: 'math', tex: 'E = m c^2' })
  await page.locator('.nw-frame .nw-text').last().click()
  await page.keyboard.press('End')
  await atLineEnd(page)
  await page.keyboard.press('Enter')
  await page.keyboard.type('/eq')
  await page.keyboard.press('Enter')
  await expect(field).toBeFocused()
  await page.keyboard.press('Escape')
  await page.keyboard.type('!')
  expect((await blocks(page)).at(-1)).toEqual({ type: 'text', role: 'p', md: '/eq!' })
})

test('a picture is asked for from the files and goes in at the line, and a flowchart is drawn there', async ({ page }) => {
  await newNote(page)
  await page.keyboard.type('Before')
  await page.keyboard.press('Enter')
  const asked = page.waitForEvent('filechooser')
  await page.keyboard.type('/pic')
  await expect(lines(page)).toHaveCount(1)
  await page.keyboard.press('Enter')
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  await (await asked).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.locator('.nw-frame img')).toHaveCount(1)
  await page.keyboard.type('After')
  expect((await blocks(page)).map(({ type, md }) => md ?? type)).toEqual(['Before', 'image', 'After'])
  await page.keyboard.press('Enter')
  await page.keyboard.type('/diag')
  await page.keyboard.press('Enter')
  await expect(page.locator('.nw-frame .nw-diagram-svg svg')).toBeVisible()
  await page.keyboard.type('Then')
  expect((await blocks(page)).map(({ type, md }) => md ?? type)).toEqual(['Before', 'image', 'After', 'diagram', 'Then'])
})

test('on bare paper too, where "/" makes the text; and the list stays on the screen at the foot of the window', async ({ page }) => {
  await page.goto('/?sample=physics')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  const paper = (await page.locator('.nw-page').first().boundingBox())!
  await page.mouse.dblclick(paper.x + 120, Math.min(page.viewportSize()!.height - 60, paper.y + 480))
  await page.keyboard.type('/')
  await expect(lines(page)).toHaveCount(11)
  const box = (await list(page).boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  await page.keyboard.type('head')
  await page.keyboard.press('Enter')
  await page.keyboard.type('On paper')
  await expect(page.locator('.nw-frame h1, .nw-frame [data-role="h1"]').filter({ hasText: 'On paper' })).toHaveCount(1)
})
