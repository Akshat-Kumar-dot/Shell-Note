// Two notes side by side: one opened beside another from a tab's menu, the library's column or a tab dragged onto the
// right half; each typed in and undone on its own, the keys with the side last pressed; a pen's stroke written on the
// side it touches; the pair kept by a reload and found again by Back; a side closed by its ×; the bar between the two
// moved and put back in the middle; one side at a time in a narrow window; and a second browser tab showing both
// read-only.
import { expect, inApp, test, type Locator, type Page } from './fixtures.js'
import { paper } from './shell.js'

test.use({ viewport: { width: 1600, height: 900 } })

const idOf = (url: string): string => /#\/note\/([^/]+)/u.exec(url)![1]!

/** The side showing this note, and its words. */
const side = (page: Page, id: string): Locator => page.locator(`.sh-side[data-note="${id}"]`)
const words = (page: Page, id: string): Locator => side(page, id).locator('.nw-frame .ProseMirror').first()

/** The note that has the keys, kept in the library as it is now. */
const kept = (page: Page): Promise<unknown> => page.waitForFunction(() => window.__shellnote!.keptRev === window.__shellnote!.doc.rev)

/** The note on screen named, with words in it, kept in the library: its id. */
async function name(page: Page, title: string, text: string): Promise<string> {
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  const field = page.getByRole('textbox', { name: 'Title' })
  await expect(field).toHaveValue('Untitled')
  await field.fill(title)
  await field.press('Enter')
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.type(text)
  await kept(page)
  return idOf(page.url())
}

/** Notes of these names, each in a tab of its own, the last on screen: their ids. */
async function notes(page: Page, ...titles: string[]): Promise<string[]> {
  await page.goto('/#/new')
  const ids: string[] = []
  for (const title of titles) {
    if (ids.length > 0) {
      await page.getByRole('button', { name: 'New tab', exact: true }).click()
      await paper(page)
      await expect(page).not.toHaveURL(new RegExp(`${ids.at(-1)!}$`, 'u'))
    }
    ids.push(await name(page, title, `About ${title.toLowerCase()}`))
  }
  return ids
}

const tab = (page: Page, title: string): Locator => page.getByRole('tablist', { name: 'Open notes' }).getByRole('tab', { name: title, exact: true })
const pair = (left: string, right: string): RegExp => new RegExp(`#/note/${left}/beside/${right}$`, 'u')

/** A note opened beside the one shown, from the menu of its tab or of its line in the library's column. */
async function openBeside(page: Page, title: string, from: 'tab' | 'library'): Promise<void> {
  const line = from === 'tab' ? tab(page, title) : page.getByRole('navigation', { name: 'Library' }).getByRole('button', { name: title, exact: true })
  await line.click({ button: 'right' })
  await page.getByRole('menu', { name: `Actions for ${title}` }).getByRole('menuitem', { name: 'Open beside', exact: true }).click()
}

test('two notes side by side: each typed in and undone on its own, the keys with the side pressed, kept by a reload, a side closed by its ×', async ({ page }) => {
  const [waves, tides] = (await notes(page, 'Waves', 'Tides')) as [string, string]

  // A right click on the other note's tab opens it beside the one shown, on the right, with the keys.
  await openBeside(page, 'Waves', 'tab')
  await expect(page).toHaveURL(pair(tides, waves))
  await expect(page.locator('.sh-side')).toHaveCount(2)
  const [left, right] = [(await side(page, tides).boundingBox())!, (await side(page, waves).boundingBox())!]
  expect(left.x + left.width).toBeLessThanOrEqual(right.x + 1)
  expect(right.width).toBeGreaterThan(500)
  await expect(side(page, waves)).toHaveAttribute('data-active', '')
  await expect(page).toHaveTitle(/^Waves/u)
  // Its tab is the one on screen; the other's shows it is on screen too.
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Waves')
  await expect(page.locator(`.sh-tab[data-tab="${tides}"]`)).toHaveAttribute('data-beside', '')

  await words(page, waves).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' in the sea')
  await expect(words(page, waves)).toContainText('About waves in the sea')

  // A press on the other side gives it the keys: the line on its head, the window's title, the tab, what is typed.
  await words(page, tides).click()
  await expect(side(page, tides)).toHaveAttribute('data-active', '')
  await expect(side(page, waves)).not.toHaveAttribute('data-active', '')
  await expect(page).toHaveTitle(/^Tides/u)
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Tides')
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' and the moon')
  await expect(words(page, tides)).toContainText('About tides and the moon')
  await expect(words(page, waves)).toContainText('About waves in the sea')

  // Ctrl+Z undoes on the side with the keys, and only there.
  await page.keyboard.press('Control+z')
  await expect(words(page, tides)).not.toContainText('moon')
  await expect(words(page, waves)).toContainText('About waves in the sea')
  await words(page, waves).click()
  await page.keyboard.press('Control+z')
  await expect(words(page, waves)).not.toContainText('sea')
  await expect(words(page, tides)).toContainText('About tides')

  // Each kept in the library, a reload shows the pair again, each with its words.
  await kept(page)
  await words(page, tides).click()
  await page.waitForFunction(() => window.__shellnote!.doc.title === 'Tides')
  await kept(page)
  await page.reload()
  await expect(page).toHaveURL(pair(tides, waves))
  await expect(words(page, tides)).toHaveText('About tides')
  await expect(words(page, waves)).toHaveText('About waves')

  // The × on a side's head closes that side; the note keeps its tab.
  await page.getByRole('button', { name: 'Close Waves on this side', exact: true }).click()
  await expect(page.locator('.sh-side')).toHaveCount(1)
  await expect(page).toHaveURL(new RegExp(`#/note/${tides}$`, 'u'))
  await expect(page.getByRole('separator', { name: 'Between the two notes' })).toHaveCount(0)
  await expect(tab(page, 'Waves')).toBeVisible()
  await expect(words(page, tides)).toHaveText('About tides')
  // Back shows the pair again.
  await page.goBack()
  await expect(page).toHaveURL(pair(tides, waves))
  await expect(words(page, waves)).toHaveText('About waves')
  await expect(words(page, tides)).toHaveText('About tides')
})

test('the bar between two notes moves and comes back to the middle; a narrow window shows one at a time, with a switch', async ({ page }) => {
  const [waves, tides] = (await notes(page, 'Waves', 'Tides')) as [string, string]
  // From the library's column: a right click on a note's line.
  await openBeside(page, 'Waves', 'library')
  await expect(page).toHaveURL(pair(tides, waves))

  const bar = page.getByRole('separator', { name: 'Between the two notes' })
  const width = async (id: string): Promise<number> => (await side(page, id).boundingBox())!.width
  const apart = async (): Promise<number> => Math.abs((await width(tides)) - (await width(waves)))
  await expect.poll(apart).toBeLessThan(2)
  const at = (await bar.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x - 100, at.y + at.height / 2, { steps: 4 })
  await page.mouse.move(at.x - 200, at.y + at.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await width(waves)) - (await width(tides))).toBeGreaterThan(300)
  await expect(bar).not.toHaveAttribute('aria-valuenow', '50')
  // A double click puts it back in the middle; the arrow keys move it, Home back to the middle.
  await bar.dblclick()
  await expect(bar).toHaveAttribute('aria-valuenow', '50')
  await expect.poll(apart).toBeLessThan(2)
  await bar.focus()
  await page.keyboard.press('ArrowRight')
  await expect(bar).toHaveAttribute('aria-valuenow', '55')
  await page.keyboard.press('Home')
  await expect(bar).toHaveAttribute('aria-valuenow', '50')

  // Narrow, the side with the keys shows alone, and its head has a switch to the other.
  await page.setViewportSize({ width: 820, height: 900 })
  await expect(side(page, waves)).toBeVisible()
  await expect(side(page, tides)).toBeHidden()
  await expect(bar).toHaveCount(0)
  const toTides = side(page, waves).locator('.sh-side-switch')
  await expect(toTides).toHaveText('Tides')
  await toTides.click()
  await expect(side(page, tides)).toBeVisible()
  await expect(side(page, waves)).toBeHidden()
  await expect(page).toHaveTitle(/^Tides/u)
  // Wide again, both show.
  await page.setViewportSize({ width: 1600, height: 900 })
  await expect(side(page, waves)).toBeVisible()
  await expect(side(page, tides)).toBeVisible()
  await expect(bar).toBeVisible()
})

test('a tab dragged onto the right half opens its note there; another note opened takes the place of the side with the keys', async ({ page }) => {
  const [waves, tides, sand] = (await notes(page, 'Waves', 'Tides', 'Sand')) as [string, string, string]
  const row = page.locator('.sh-notes-row')
  const dropRight = async (title: string): Promise<void> => {
    const box = (await row.boundingBox())!
    await tab(page, title).dragTo(row, { targetPosition: { x: box.width * 0.75, y: box.height / 2 } })
  }
  // On the left half nothing opens.
  const box = (await row.boundingBox())!
  await tab(page, 'Waves').dragTo(row, { targetPosition: { x: box.width * 0.25, y: box.height / 2 } })
  await expect(page).toHaveURL(new RegExp(`#/note/${sand}$`, 'u'))
  await dropRight('Waves')
  await expect(page).toHaveURL(pair(sand, waves))
  await expect(words(page, waves)).toHaveText('About waves')
  // With two shown, a note dropped there takes the right side's place.
  await dropRight('Tides')
  await expect(page).toHaveURL(pair(sand, tides))
  await expect(words(page, tides)).toHaveText('About tides')
  await expect(page.locator('.sh-side')).toHaveCount(2)

  // Another note opened from its tab takes the place of the side with the keys (the one opened last, Tides).
  await tab(page, 'Waves').click()
  await expect(page).toHaveURL(pair(sand, waves))
  await expect(side(page, waves)).toHaveAttribute('data-active', '')
  // A press on the tab of the other note on screen gives it the keys, and opens nothing.
  await tab(page, 'Sand').click()
  await expect(side(page, sand)).toHaveAttribute('data-active', '')
  await expect(page).toHaveURL(pair(sand, waves))
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Sand')
})

/** A pen's stroke along these points of the screen, as the pen-touch tests draw one. */
async function pen(page: Page, points: readonly { x: number; y: number }[]): Promise<void> {
  await page.evaluate(async (points) => {
    for (const [i, at] of points.entries()) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      const kind = i === 0 ? 'pointerdown' : i === points.length - 1 ? 'pointerup' : 'pointermove'
      document.elementFromPoint(at.x, at.y)!.dispatchEvent(
        new PointerEvent(kind, { pointerId: 9, pointerType: 'pen', isPrimary: true, clientX: at.x, clientY: at.y, width: 1, height: 1, pressure: kind === 'pointerup' ? 0 : 0.5, button: kind === 'pointermove' ? -1 : 0, buttons: kind === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true, composed: true }),
      )
    }
  }, points)
}

test("a pen's stroke on the side without the keys writes on that note, and gives it the keys", async ({ page }) => {
  const [waves, tides] = (await notes(page, 'Waves', 'Tides')) as [string, string]
  await openBeside(page, 'Waves', 'tab')
  await expect(side(page, waves)).toHaveAttribute('data-active', '')
  await expect(words(page, tides)).toBeVisible()
  const inks = (): Promise<{ title: string; inks: number }> => page.evaluate(() => ({ title: window.__shellnote!.doc.title, inks: window.__shellnote!.doc.block.list().filter((b) => (b as { type: string }).type === 'ink').length }))
  const sheet = (await side(page, tides).locator('.nw-page').first().boundingBox())!
  const from = { x: sheet.x + 150, y: sheet.y + 320 }
  await pen(page, Array.from({ length: 12 }, (_, i) => ({ x: from.x + i * 8, y: from.y + i * 3 })))
  await expect(side(page, tides)).toHaveAttribute('data-active', '')
  await expect.poll(inks).toEqual({ title: 'Tides', inks: 1 })
  await expect(side(page, tides).locator('.nw-desk')).toHaveAttribute('data-tool', 'pen')
  // The other note has none, and keeps the tool it had.
  await words(page, waves).click()
  await expect.poll(inks).toEqual({ title: 'Waves', inks: 0 })
  await expect(side(page, waves).locator('.nw-desk')).toHaveAttribute('data-tool', 'type')
})

test('a second browser tab shows both notes of a pair read-only, each said to be open in the other, and follows their changes', async ({ page }) => {
  const [waves, tides] = (await notes(page, 'Waves', 'Tides')) as [string, string]
  await openBeside(page, 'Waves', 'tab')
  await expect(page).toHaveURL(pair(tides, waves))
  await expect(words(page, waves)).toBeVisible()
  await expect(words(page, tides)).toBeVisible()

  // Opened as a person opens it: a link to the pair, clicked with Ctrl. A new tab in a browser, a new window in the app.
  await page.evaluate((href) => {
    const a = Object.assign(document.createElement('a'), { href, id: 'again', textContent: 'these notes again' })
    Object.assign(a.style, { position: 'fixed', left: '0', top: '0', zIndex: '99999', background: '#fff' })
    document.body.append(a)
  }, page.url())
  const [second] = await Promise.all([page.context().waitForEvent('page'), page.locator('#again').click({ modifiers: ['Control'] })])
  await page.evaluate(() => document.getElementById('again')?.remove())
  const where = inApp ? 'window' : 'tab'
  await expect(second.locator('.sh-side')).toHaveCount(2)
  await expect(side(second, tides).getByRole('status').filter({ hasText: `open in another ${where}` })).toBeVisible()
  await expect(side(second, waves).getByRole('status').filter({ hasText: `open in another ${where}` })).toBeVisible()
  await expect(second.locator('.nw-frame .ProseMirror')).toHaveCount(0)
  await expect(side(second, waves).locator('.nw-page').first()).toContainText('About waves')

  // What is typed on either side in the first shows on that side in the second.
  await words(page, tides).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' and the moon')
  await expect(side(second, tides).locator('.nw-page').first()).toContainText('About tides and the moon')
  await words(page, waves).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' in the sea')
  await expect(side(second, waves).locator('.nw-page').first()).toContainText('About waves in the sea')
})
