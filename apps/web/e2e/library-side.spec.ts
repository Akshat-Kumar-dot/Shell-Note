// The library's column beside every screen: its folders and notes, a note opened in one click, a folder named in
// place, a search by name, and the column hidden, shown or moved to the window's other side, as it was left.
import { expect, test } from './fixtures.js'
import { paper } from './shell.js'

test('the library column opens a note in one click, makes and names a folder, finds by name, and stays as it was left', async ({ page }) => {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  const side = page.getByRole('navigation', { name: 'Library' })
  const desk = page.locator('.nw-desk')
  /** Whether the library is left of the pages; undefined while either is not drawn. */
  const onTheLeft = async (): Promise<boolean | undefined> => {
    const [library, pages] = [await side.boundingBox(), await desk.boundingBox()]
    return library && pages ? library.x < pages.x : undefined
  }
  /** One of the column's own places, from its menu. */
  const place = async (name: string): Promise<void> => {
    await side.getByRole('button', { name: 'Sort and place' }).click()
    await page.getByRole('menuitem', { name, exact: true }).click()
  }
  // A laptop's window has room for it: it shows from the start, on the left.
  await expect.poll(onTheLeft).toBe(true)
  const title = page.getByRole('textbox', { name: 'Title' })
  await title.fill('Waves')
  await title.press('Enter')
  await expect(side.getByRole('button', { name: 'Waves', exact: true })).toHaveAttribute('aria-current', 'page')
  const waves = page.url()

  // A folder, named in place.
  await side.getByRole('button', { name: 'Add a folder' }).click()
  const name = side.getByRole('textbox', { name: 'New name for Untitled folder' })
  await expect(name).toBeFocused()
  await name.fill('Physics')
  await name.press('Enter')
  const physics = side.getByRole('button', { name: 'Physics: 0 notes' })
  await expect(physics).toBeVisible()

  // A note in it, from the folder's own +: open, in its folder, opened on its own.
  await physics.hover()
  await side.getByRole('button', { name: 'Add a note to Physics' }).click()
  await paper(page)
  await expect(page).not.toHaveURL(waves)
  await expect(side.getByRole('button', { name: 'Physics: 1 note' })).toHaveAttribute('aria-expanded', 'true')
  await expect(side.getByRole('button', { name: 'Untitled', exact: true })).toHaveAttribute('aria-current', 'page')

  // One click opens the other note, as it was kept.
  await side.getByRole('button', { name: 'Waves', exact: true }).click()
  await expect(page).toHaveURL(waves)
  await expect(title).toHaveValue('Waves')

  // Found by name in the command box ("Open or run…" at the column's top), with where it is; Escape closes it.
  await side.getByRole('button', { name: /^Open or run/u }).click()
  const box = page.getByRole('combobox', { name: 'Open a note, or run a command' })
  await expect(box).toBeFocused()
  await box.fill('untit')
  await expect(page.getByRole('option', { name: /Untitled.*Physics/u })).toBeVisible()
  await box.press('Escape')
  await expect(box).toHaveCount(0)
  await expect(side.getByRole('button', { name: 'Physics: 1 note' })).toBeVisible()

  // Moved to the right, it stays there after a reload, and comes back.
  await place('Move the library to the right')
  await expect.poll(onTheLeft).toBe(false)
  await page.reload()
  await expect.poll(onTheLeft).toBe(false)
  await place('Move the library to the left')
  await expect.poll(onTheLeft).toBe(true)

  // Hidden, it stays hidden after a reload; shown again from the tabs' row, it stays shown, the folder still open.
  await place('Hide the library')
  await expect(side).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Show the library' })).toBeVisible()
  await page.getByRole('button', { name: 'Show the library' }).click()
  await page.reload()
  await expect(side.getByRole('button', { name: 'Physics: 1 note' })).toHaveAttribute('aria-expanded', 'true')
  // Its own top hides it, and the rail's mark shows it again, one press each way: the app's name is in words over the
  // column, and the mark is there only while the column is not.
  const mark = page.locator('.rail-mark')
  await expect(side.getByText('Shell Note', { exact: true })).toBeVisible()
  await expect(mark).toHaveCount(0)
  await page.getByRole('button', { name: 'Hide the library', exact: true }).click()
  await expect(side).toHaveCount(0)
  await page.mouse.move(700, 400)
  await expect(mark).toBeVisible()
  await page.getByRole('button', { name: 'Show the library', exact: true }).click()
  await expect(side).toBeVisible()
})

test('the library button, pressed while the column searches, shows the library in the column too', async ({ page }) => {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  const places = page.getByRole('navigation', { name: 'Places' })
  await places.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Search in every note' })).toBeVisible()
  await places.getByRole('button', { name: 'Library', exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Library', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible()
  await expect(places.getByRole('button', { name: 'Search', exact: true })).toHaveAttribute('aria-pressed', 'false')
})

// From one tab to another only the note changes: what is round it is never taken down, so nothing blinks or moves.
test('from one tab to another, the tabs, the library, the tool bar and the panel stay as they are', async ({ page }) => {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  await title.fill('One')
  const first = page.url()
  await page.evaluate(() => (location.hash = '#/new'))
  await expect(page).not.toHaveURL(first)
  await expect(title).toHaveValue(/^Untitled/u)
  await title.fill('Two')
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'AI panel' }).click()
  await expect(page.locator('.sh-panel')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Library' }).getByRole('button', { name: 'Two', exact: true })).toBeVisible()
  // Each part marked, and watched on every frame while the tabs change.
  await page.evaluate(() => {
    const parts = ['.sh-tabs', '.tree', '.nw-bar', '.sh-panel'].map((name) => [name, document.querySelector(name)] as const)
    const gone = new Set<string>()
    Object.assign(window, { __gone: gone })
    const look = (): void => {
      for (const [name, part] of parts) if (document.querySelector(name) !== part) gone.add(name)
      if (document.querySelector('.opening')) gone.add('.opening')
      requestAnimationFrame(look)
    }
    look()
  })
  for (const to of ['One', 'Two', 'One']) {
    await page.locator('.sh-tab-open', { hasText: to }).click()
    await expect(title).toHaveValue(to)
    await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  }
  expect(await page.evaluate(() => [...(window as unknown as { __gone: Set<string> }).__gone])).toEqual([])
})

test("the rail's search opens search in every note in the column, the caret in its box, the column shown for it if it was hidden", async ({ page }) => {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  const rail = page.getByRole('navigation', { name: 'Places' })
  const side = page.getByRole('navigation', { name: 'Library' })
  const search = page.getByRole('navigation', { name: 'Search in every note' })
  await rail.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(search.getByRole('searchbox', { name: 'Search in every note' })).toBeFocused()
  await expect(rail.getByRole('button', { name: 'Search', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // Escape with no words: the library's column is back.
  await page.keyboard.press('Escape')
  await expect(side).toBeVisible()
  await side.getByRole('button', { name: 'Sort and place' }).click()
  await page.getByRole('menuitem', { name: 'Hide the library', exact: true }).click()
  await expect(side).toHaveCount(0)
  // Hidden, the column shows for the search, as Ctrl+Shift+F asks.
  await page.keyboard.press('Control+Shift+F')
  await expect(search.getByRole('searchbox', { name: 'Search in every note' })).toBeFocused()
})
