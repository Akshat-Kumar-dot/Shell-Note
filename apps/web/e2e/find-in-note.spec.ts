// Find and replace in the open note: Ctrl+F, Ctrl+H.
import { expect, test, type Page } from './fixtures.js'

/** How many places are lit, and the words of the one the bar is at. */
const lit = (page: Page): Promise<{ others: number; now: string | undefined }> =>
  page.evaluate(() => {
    const words = (name: string): string[] => [...(CSS.highlights.get(name) ?? [])].map((range) => (range as Range).toString())
    return { others: words('nw-found').length, now: words('nw-found-now')[0] }
  })
const mds = (page: Page): Promise<(string | undefined)[]> =>
  page.evaluate(() => {
    const { doc } = window.__shellnote!
    const frame = doc.block.get(doc.page[doc.pages[0]!]!.free[0]!) as unknown as { kids: string[] }
    return frame.kids.map((id) => (doc.block.get(id) as unknown as { md?: string }).md)
  })

async function newNote(page: Page, lines: string[]): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Enter')
    await page.keyboard.type(line)
  }
}
/** The caret at the note's beginning, once the editor has heard of it, which is a moment after the key. */
async function toTop(page: Page): Promise<void> {
  await page.keyboard.press('Control+Home')
  await page.waitForFunction(() => (document.activeElement as (Element & { editor?: { state: { selection: { from: number } } } }) | null)?.editor?.state.selection.from === 1)
}
const bar = (page: Page) => page.getByRole('search', { name: 'Find in this note' })
const count = (page: Page) => bar(page).getByRole('status')

test('Ctrl+F lights every place, Enter and Shift+Enter go from one to the next, Escape leaves it selected', async ({ page }) => {
  await newNote(page, ['A wave, a **wa**ve', 'nothing', 'Waves and a microwave'])
  await toTop(page)
  await page.keyboard.press('Control+f')
  const box = bar(page).getByRole('textbox', { name: 'Find' })
  await expect(box).toBeFocused()
  await page.keyboard.type('wave')
  await expect(count(page)).toHaveText('1 of 4')
  await expect.poll(() => lit(page)).toEqual({ others: 3, now: 'wave' })
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(count(page)).toHaveText('3 of 4')
  await expect.poll(() => lit(page)).toEqual({ others: 3, now: 'Wave' })
  await page.keyboard.press('Shift+Enter')
  await expect(count(page)).toHaveText('2 of 4')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.press('Shift+Enter')
  await expect(count(page)).toHaveText('4 of 4')
  await bar(page).getByRole('button', { name: 'Whole words' }).click()
  // None whole after this one: from the first again.
  await expect(count(page)).toHaveText('1 of 2')
  await bar(page).getByRole('button', { name: 'Whole words' }).click()
  await expect(count(page)).toHaveText('4 of 4')
  await bar(page).getByRole('button', { name: 'Match case' }).click()
  await expect(count(page)).toHaveText('3 of 3')
  await box.fill('Waves')
  await expect(count(page)).toHaveText('1 of 1')
  await page.keyboard.press('Escape')
  await expect(bar(page)).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe('Waves')
  await expect.poll(() => lit(page)).toEqual({ others: 0, now: undefined })
  // Typed over at once.
  await page.keyboard.type('Tides')
  expect((await mds(page))[2]).toBe('Tides and a microwave')
})

test('the words selected are looked for, and words typed in the note meanwhile are found too', async ({ page }) => {
  await newNote(page, ['alpha beta', 'beta'])
  await page.locator('.nw-frame .nw-text').first().getByText('alpha beta').dblclick({ position: { x: 8, y: 8 } })
  await page.keyboard.press('Control+f')
  await expect(bar(page).getByRole('textbox', { name: 'Find' })).toHaveValue('alpha')
  await expect(count(page)).toHaveText('1 of 1')
  await page.locator('.nw-frame .nw-text').nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' alpha')
  await expect(count(page)).toHaveText('1 of 2')
  await expect.poll(() => lit(page)).toEqual({ others: 1, now: 'alpha' })
})

test('Ctrl+H replaces one, or all in one step of Undo, each keeping its look', async ({ page }) => {
  await newNote(page, ['old **old** older', 'very old'])
  await toTop(page)
  await page.keyboard.press('Control+h')
  await page.keyboard.type('old')
  await bar(page).getByRole('textbox', { name: 'Replace with' }).fill('cold')
  await expect(count(page)).toHaveText('1 of 4')
  // The words put in hold the ones looked for: it goes on past them.
  await page.keyboard.press('Enter')
  expect((await mds(page))[0]).toBe('cold **old** older')
  await expect(count(page)).toHaveText('2 of 4')
  await bar(page).getByRole('textbox', { name: 'Replace with' }).fill('new')
  await bar(page).getByRole('button', { name: 'All' }).click()
  await expect(count(page)).toHaveText('4 replaced')
  expect(await mds(page)).toEqual(['cnew **new** newer', 'very new'])
  await page.keyboard.press('Control+z')
  expect(await mds(page)).toEqual(['cold **old** older', 'very old'])
})

test('a place on a page far down is brought into sight, and one in a table or a caption is lit', async ({ page }) => {
  await page.goto('/?sample=physics')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.evaluate(() => {
    const { store } = window.__shellnote!
    const { w, h, bg } = store.doc.page[store.doc.pages[0]!] as { w: number; h: number; bg: 'blank' }
    const pages = Array.from({ length: 14 }, (_, i) => `far0000${String(i).padStart(2, '0')}`)
    store.apply([
      ...pages.map((id) => ({ op: 'page' as const, add: { id, w, h, bg, free: [] } })),
      { op: 'add', block: { id: 'farframe1', r: 0, type: 'frame', page: pages.at(-1)!, x: 2000, y: 20000, w: 12000, h: 0, kids: [] } },
      { op: 'add', block: { id: 'fartable1', r: 0, type: 'table', parent: 'farframe1', rows: [['one', 'a zebra'], ['zebra', 'two']], caption: 'Every zebra' } },
    ] as never)
  })
  await page.keyboard.press('Control+f')
  await page.keyboard.type('zebra')
  await expect(count(page)).toHaveText('1 of 3')
  await expect.poll(() => lit(page)).toEqual({ others: 2, now: 'zebra' })
  await expect(page.locator('[data-id="fartable1"]').getByText('a zebra')).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe('zebra')
})

test("on a board, a step's words and a link's are found and brought into sight, and replaced", async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('tab', { name: 'Library' })).toBeVisible()
  const lines = ['note.new type=board name="Yes"', ['board.draw', 'flowchart TD', '  A([Start]) --> B[Write **yes**] --> C[Review] --> D{Passed?}', '  D -->|yes| E([Publish])', '  D -->|no| B', 'end'].join('\n')]
  await page.keyboard.press('Control+Shift+P')
  const line = page.getByRole('textbox', { name: 'Terminal line' })
  for (const [i, words] of lines.entries()) {
    await line.fill(words)
    await line.press('Enter')
    await expect(page.locator('.nw-terminal-out')).toHaveCount(i + 1)
  }
  await line.press('Escape')
  await expect(page.locator('.nw-step')).toHaveCount(5)
  await page.keyboard.press('Control+f')
  await page.keyboard.type('yes')
  await expect(count(page)).toHaveText('1 of 2')
  await expect.poll(() => lit(page)).toEqual({ others: 1, now: 'yes' })
  await page.keyboard.press('Enter')
  await expect(count(page)).toHaveText('2 of 2')
  // Far out, where words are drawn as bars, the next one is brought near enough to read.
  for (let i = 0; i < 12; i++) await page.locator('.nw-desk').dispatchEvent('wheel', { deltaY: 400, ctrlKey: true, clientX: 600, clientY: 400 })
  await expect(page.locator('.nw-step-words[data-far]').first()).toBeAttached()
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await lit(page)).now).toBe('yes')
  await page.keyboard.press('Control+h')
  await bar(page).getByRole('textbox', { name: 'Replace with' }).fill('sure')
  await bar(page).getByRole('button', { name: 'All' }).click()
  await expect(count(page)).toHaveText('2 replaced')
  const words = await page.evaluate(() => {
    const { doc } = window.__shellnote!
    return doc.page[doc.pages[0]!]!.free.map((id) => doc.block.get(id) as unknown as { md?: string; to?: { label?: string }[] }).flatMap((step) => [step.md, ...(step.to ?? []).map((link) => link.label)])
  })
  expect(words.filter((word) => word?.includes('sure'))).toEqual(expect.arrayContaining(['Write **sure**', 'sure']))
  await page.keyboard.press('Escape')
})
