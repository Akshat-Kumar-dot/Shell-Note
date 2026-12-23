// The library's home page (the design pass's exit checks): new notes and
// folders, folders inside folders, rename, move (never a folder into itself),
// Recently deleted with Undo, restore and delete for good, search, sort, a
// reload keeping everything, the note storage version 1 kept moved in exactly,
// two tabs on one note never overwriting each other, and a board started from
// an empty library, from New and from Home, its card's picture and the Boards
// filter.
import { readFile } from 'node:fs/promises'
import { expect, inApp, test, type Locator, type Page } from './fixtures.js'
import { paper, toLibrary } from './shell.js'

/** Open the home page and wait for it. */
async function home(page: Page, address = '/'): Promise<void> {
  await page.goto(address)
  await expect(page.locator('.home')).toBeVisible()
}

const exact = (text: string): RegExp => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}$`, 'u')

/** The card with this name. */
function card(page: Page, name: string): Locator {
  return page.locator('.card').filter({ has: page.locator('.card-name', { hasText: exact(name) }) })
}

/** The names on the cards, in order. */
function names(page: Page): Promise<string[]> {
  return page.locator('.card .card-name').allInnerTexts()
}

/** Which board a new one is, answered: a flowchart. */
const flowchart = (page: Page): Promise<void> => page.getByRole('dialog', { name: 'A new board' }).getByRole('button', { name: /^Flowchart/u }).click()

/**
 * A new item from the library's New menu: a note of a kind, its paper the one marked for it (Mixed: pages, as a new
 * note always had), a flowchart board, or a folder.
 */
async function newFrom(page: Page, item: 'Mixed' | 'Text note' | 'Sketch' | 'Board' | 'Folder'): Promise<void> {
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: new RegExp(`^${item}`, 'u') }).click()
  if (item === 'Board') await flowchart(page)
  else if (item !== 'Folder') await paper(page)
}

/** Settings, a tab of its own, opened from the rail at one of its sections. */
async function settingsAt(page: Page, section: string): Promise<Locator> {
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: section, exact: true }).click()
  await expect(page.getByRole('heading', { name: section, level: 1, exact: true })).toBeVisible()
  return page.locator('.set')
}

async function menu(page: Page, name: string, action: string): Promise<void> {
  await card(page, name).locator('.card-more').click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

/** Rename the card in focus by F2, typing the new name. */
async function renameWithF2(page: Page, from: string, to: string): Promise<void> {
  await card(page, from).locator('.card-open').focus()
  await page.keyboard.press('F2')
  const field = page.getByRole('textbox', { name: `New name for ${from}` })
  await expect(field).toBeFocused()
  await field.fill(to)
  await field.press('Enter')
  await expect(card(page, to)).toBeVisible()
}

async function newNoteHere(page: Page, title: string): Promise<void> {
  await newFrom(page, 'Mixed')
  await expect(page.locator('.nw-page').first()).toBeVisible()
  const field = page.getByRole('textbox', { name: 'Title' })
  await field.fill(title)
  await field.press('Enter')
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.type(`Notes about ${title}`)
  await toLibrary(page)
  await expect(page.locator('.home')).toBeVisible()
  await expect(card(page, title)).toBeVisible()
}

test('a new library is friendly and empty; New note opens a note, and back home it is a card with a thumbnail of its first page', async ({ page }) => {
  await home(page)
  await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible()
  // A note of each kind to start, a board's among them.
  await expect(page.getByRole('group', { name: 'Start a note' }).getByRole('button')).toHaveText([/^Text note/u, /^Sketch/u, /^Mixed/u, /^Board/u])
  await newNoteHere(page, 'Waves')
  await expect(card(page, 'Waves').locator('.card-meta')).toContainText('just now')
  // Changes not yet in a file: a dot.
  await expect(card(page, 'Waves').locator('.card-dot')).toHaveCount(1)
  const thumb = card(page, 'Waves').locator('img.card-thumb')
  await expect(thumb).toBeVisible()
  await expect(thumb).toHaveJSProperty('naturalWidth', 240)
})

test('folders hold folders and notes; a path leads back up; rename by F2 or the menu; a reload keeps everything', async ({ page }) => {
  await home(page)
  await newFrom(page, 'Folder')
  // A new folder's name is ready to type.
  const field = page.getByRole('textbox', { name: 'New name for Untitled folder' })
  await expect(field).toBeFocused()
  await field.fill('Physics')
  await field.press('Enter')
  await card(page, 'Physics').locator('.card-open').click()
  await expect(page.getByRole('heading', { name: 'Physics', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'This folder is empty' })).toBeVisible()

  // A folder inside it, and a note inside that.
  await newFrom(page, 'Folder')
  await page.getByRole('textbox', { name: 'New name for Untitled folder' }).press('Enter')
  await renameWithF2(page, 'Untitled folder', 'Lab')
  await card(page, 'Lab').locator('.card-open').click()
  await newNoteHere(page, 'Pendulum')
  await expect(page.getByRole('navigation', { name: 'Folder path' })).toHaveText(/Library.*Physics/u)
  await expect(page.getByRole('heading', { name: 'Lab', level: 1 })).toBeVisible()

  // Up the path, and the folder says what it holds.
  await page.getByRole('navigation', { name: 'Folder path' }).getByRole('link', { name: 'Physics' }).click()
  await expect(card(page, 'Lab').locator('.card-meta')).toHaveText('1 note')
  await menu(page, 'Lab', 'Rename')
  const rename = page.getByRole('textbox', { name: 'New name for Lab' })
  await rename.fill('Lab work')
  await rename.press('Enter')
  await expect(card(page, 'Lab work')).toBeVisible()

  // New items get "Untitled", then "Untitled 2", even beside each other.
  await newFrom(page, 'Mixed')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Untitled')
  await page.getByRole('button', { name: 'New tab' }).click()
  await paper(page)
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Untitled 2')
  await toLibrary(page)
  await expect.poll(() => names(page)).toEqual(expect.arrayContaining(['Lab work', 'Untitled', 'Untitled 2']))

  await page.reload()
  await expect(card(page, 'Lab work')).toBeVisible()
  await card(page, 'Lab work').locator('.card-open').click()
  await expect(card(page, 'Pendulum')).toBeVisible()
})

test('a folder cannot move into itself or one of its own folders; notes and folders move anywhere else', async ({ page }) => {
  await home(page)
  for (const name of ['Physics', 'Maths']) {
    await newFrom(page, 'Folder')
    const field = page.getByRole('textbox', { name: /New name for Untitled folder/u })
    await field.fill(name)
    await field.press('Enter')
    await expect(card(page, name)).toBeVisible()
  }
  await card(page, 'Physics').locator('.card-open').click()
  await newFrom(page, 'Folder')
  await page.getByRole('textbox', { name: 'New name for Untitled folder' }).fill('Waves')
  await page.keyboard.press('Enter')
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Library', exact: true }).click()

  await menu(page, 'Physics', 'Move to…')
  const dialog = page.getByRole('dialog', { name: 'Move “Physics”' })
  await expect(dialog.getByRole('radio', { name: /Physics/u })).toBeDisabled()
  await expect(dialog.getByRole('radio', { name: /Waves/u })).toBeDisabled()
  await dialog.getByRole('radio', { name: /Maths/u }).click()
  await dialog.getByRole('button', { name: 'Move here' }).click()
  await expect(page.getByRole('status')).toContainText('Moved “Physics” to “Maths”')
  await expect.poll(() => names(page)).toEqual(['Maths'])
  await card(page, 'Maths').locator('.card-open').click()
  await expect(card(page, 'Physics')).toBeVisible()

  // Escape closes the dialog and moves nothing.
  await menu(page, 'Physics', 'Move to…')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(card(page, 'Physics')).toBeVisible()
})

test('Delete goes to Recently deleted with Undo; restore brings it back; delete for good and emptying ask first', async ({ page }) => {
  await home(page)
  await newNoteHere(page, 'Draft')
  await newNoteHere(page, 'Keep')

  // Delete, then Undo in the toast.
  await menu(page, 'Draft', 'Delete')
  await expect(card(page, 'Draft')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(card(page, 'Draft')).toBeVisible()

  // Delete with the Delete key, then restore from Recently deleted.
  await card(page, 'Draft').locator('.card-open').focus()
  await page.keyboard.press('Delete')
  await expect(card(page, 'Draft')).toHaveCount(0)
  await page.getByRole('link', { name: /Recently deleted/u }).click()
  await expect(card(page, 'Draft').locator('.card-meta')).toContainText('30 days left')
  await menu(page, 'Draft', 'Restore')
  await expect(page.getByRole('status')).toContainText('Restored “Draft” to the top level')
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Library', exact: true }).click()
  await expect(card(page, 'Draft')).toBeVisible()

  // Delete for good asks first; Cancel keeps it.
  await menu(page, 'Draft', 'Delete')
  await page.getByRole('link', { name: /Recently deleted/u }).click()
  await menu(page, 'Draft', 'Delete for good')
  const ask = page.getByRole('dialog', { name: 'Delete for good?' })
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(card(page, 'Draft')).toBeVisible()
  await menu(page, 'Draft', 'Delete for good')
  await ask.getByRole('button', { name: 'Delete for good' }).click()
  await expect(page.getByRole('heading', { name: 'Recently deleted is empty' })).toBeVisible()

  // Emptying asks first too.
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Library', exact: true }).click()
  await menu(page, 'Keep', 'Delete')
  await page.getByRole('link', { name: /Recently deleted/u }).click()
  await page.getByRole('button', { name: 'Empty Recently deleted' }).click()
  await page.getByRole('dialog', { name: 'Empty Recently deleted?' }).getByRole('button', { name: 'Empty it' }).click()
  await expect(page.getByRole('heading', { name: 'Recently deleted is empty' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Library', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible()
})

test('search finds titles anywhere in the library, and sorting puts the oldest or newest first', async ({ page }) => {
  await home(page)
  await newNoteHere(page, 'Résumé of waves')
  await newFrom(page, 'Folder')
  await page.getByRole('textbox', { name: 'New name for Untitled folder' }).fill('Physics')
  await page.keyboard.press('Enter')
  await card(page, 'Physics').locator('.card-open').click()
  await newNoteHere(page, 'Newton')
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Library', exact: true }).click()
  // The top level is a view of its own, made afresh once the address has changed: typed into before, the old one's search box is gone.
  await expect(card(page, 'Physics')).toBeVisible()

  const search = page.getByRole('searchbox', { name: 'Search notes' })
  await search.fill('NEWTON')
  await expect.poll(() => names(page)).toEqual(['Newton'])
  await expect(card(page, 'Newton').locator('.card-meta')).toHaveText('In Library › Physics')
  await search.fill('resume')
  await expect.poll(() => names(page)).toEqual(['Résumé of waves'])
  await search.fill('nothing like it')
  await expect(page.getByRole('heading', { name: 'Nothing matches “nothing like it”' })).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveValue('')

  await newNoteHere(page, 'Later')
  // Folders first, then notes; newest first by default.
  await expect.poll(() => names(page)).toEqual(['Physics', 'Later', 'Résumé of waves'])
  await page.getByRole('combobox', { name: 'Sort' }).selectOption('created-oldest')
  await expect.poll(() => names(page)).toEqual(['Physics', 'Résumé of waves', 'Later'])
  // The choice is remembered.
  await page.reload()
  await expect.poll(() => names(page)).toEqual(['Physics', 'Résumé of waves', 'Later'])
})

test('Home: the top as a home, its starts, the three notes to go on with, the folders, then everything; a folder keeps cards or a list', async ({ page }) => {
  await home(page)
  for (const title of ['One', 'Two', 'Three', 'Four']) await newNoteHere(page, title)
  await newFrom(page, 'Folder')
  await page.getByRole('textbox', { name: 'New name for Untitled folder' }).fill('Physics')
  await page.keyboard.press('Enter')
  await expect(card(page, 'Physics')).toBeVisible()

  const look = page.getByRole('group', { name: 'Show as' })
  await look.getByRole('button', { name: 'Home', exact: true }).click()
  await expect(look.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // The four starts, a board's among them; the three edited last; the folders; every other note, as a list.
  const starts = page.getByRole('group', { name: 'Start a note' })
  await expect(starts.getByRole('button')).toHaveCount(4)
  await expect(starts.getByRole('button', { name: /^Board/u })).toBeEnabled()
  await expect(page.getByRole('region', { name: 'Go on with' }).locator('.card-name')).toHaveText(['Four', 'Three', 'Two'])
  await expect(page.getByRole('region', { name: 'Folders' }).locator('.card-name')).toHaveText(['Physics'])
  const everything = page.getByRole('region', { name: 'Everything' })
  await expect(everything.locator('.lib-list .card-name')).toHaveText(['One'])
  // One kind only: Everything says what it hides, and shows every note again.
  await everything.getByRole('group', { name: 'Which notes show' }).getByRole('button', { name: 'Sketch' }).click()
  await expect(everything).toContainText('No other sketches: one note of another kind is hidden.')
  await everything.getByRole('button', { name: 'Show every note' }).click()
  await expect(everything.locator('.lib-list .card-name')).toHaveText(['One'])

  // A search shows what it finds in Home's place.
  const search = page.getByRole('searchbox', { name: 'Search notes' })
  await search.fill('two')
  await expect(starts).toHaveCount(0)
  await expect.poll(() => names(page)).toEqual(['Two'])
  await search.press('Escape')
  await expect(starts).toBeVisible()

  // A start makes a note of its kind.
  await starts.getByRole('button', { name: /^Text note/u }).click()
  await paper(page)
  // The tab's title: a text note also shows its own at the top of its page.
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toBeVisible()
  await toLibrary(page)
  await expect(page.getByRole('region', { name: 'Go on with' }).locator('.card').first()).toHaveAttribute('data-note', 'text')

  // In a folder, cards or a list, no Home; a list chosen there leaves the top as Home.
  await card(page, 'Physics').locator('.card-open').click()
  await expect(page.getByRole('heading', { name: 'Physics', level: 1 })).toBeVisible()
  await expect(look.getByRole('button')).toHaveCount(2)
  await look.getByRole('button', { name: 'List', exact: true }).click()
  await expect(look.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('navigation', { name: 'Folder path' }).getByRole('link', { name: 'Library' }).click()
  await expect(starts).toBeVisible()
  // Kept after a reload, and the choice Customise shows.
  await page.reload()
  await expect(starts).toBeVisible()
  const set = await settingsAt(page, 'Customise')
  await expect(set.getByRole('radiogroup', { name: 'The library opens as' }).getByRole('radio', { name: 'Home' })).toHaveAttribute('aria-checked', 'true')
})

test('a board is started from an empty library, from New and from Home; its card is a picture of the whole board, and Boards shows the boards alone', async ({ page }) => {
  await home(page)

  // From the empty library's starts: a board, its endless page and its row; named, and a flowchart drawn on it from the
  // terminal.
  await page.getByRole('group', { name: 'Start a note' }).getByRole('button', { name: /^Board/u }).click()
  await flowchart(page)
  await expect(page.locator('div.nw-board')).toBeVisible()
  await expect(page.getByRole('toolbar', { name: 'Board' })).toBeVisible()
  const title = page.getByRole('textbox', { name: 'Title' })
  await title.fill('Release')
  await title.press('Enter')
  await page.keyboard.press('Control+Shift+P')
  const line = page.getByRole('textbox', { name: 'Terminal line' })
  await line.fill(['board.draw', 'flowchart TD', '  A([Start]) --> B[Write] --> C{Passed?}', '  C -->|yes| D([Publish])', '  C -->|no| B', 'end'].join('\n'))
  await line.press('Enter')
  await expect(page.locator('div.nw-board .nw-step')).toHaveCount(4)
  await line.press('Escape')
  await toLibrary(page)

  // Its card is a board's, and its picture the whole board, the shape of a card's picture: its steps drawn on white.
  const release = card(page, 'Release')
  await expect(release).toHaveAttribute('data-note', 'board')
  const picture = release.locator('img.card-thumb')
  await expect(picture).toBeVisible()
  await expect(picture).toHaveJSProperty('naturalWidth', 240)
  await expect(picture).toHaveJSProperty('naturalHeight', 150)
  // The steps' outlines are dark, where a bare board's picture is white with pale dots.
  const dark = (): Promise<number> =>
    picture.evaluate((img: HTMLImageElement) => {
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const g = canvas.getContext('2d')!
      g.drawImage(img, 0, 0)
      const { data } = g.getImageData(0, 0, canvas.width, canvas.height)
      let count = 0
      for (let i = 0; i < data.length; i += 4) if (data[i]! + data[i + 1]! + data[i + 2]! < 450) count++
      return count
    })
  await expect.poll(dark).toBeGreaterThan(100)

  // From New, another board; and a note of pages.
  await newFrom(page, 'Board')
  await expect(page.locator('div.nw-board')).toBeVisible()
  await title.fill('Plan')
  await title.press('Enter')
  await toLibrary(page)
  await expect(card(page, 'Plan')).toHaveAttribute('data-note', 'board')
  await newNoteHere(page, 'Waves')

  // From Home's start, a third board.
  const look = page.getByRole('group', { name: 'Show as' })
  await look.getByRole('button', { name: 'Home', exact: true }).click()
  await page.getByRole('group', { name: 'Start a note' }).getByRole('button', { name: /^Board/u }).click()
  await flowchart(page)
  await expect(page.locator('div.nw-board')).toBeVisible()
  await title.fill('Ideas')
  await title.press('Enter')
  await toLibrary(page)
  await expect(card(page, 'Ideas')).toHaveAttribute('data-note', 'board')

  // Boards: the boards alone, and every note again with All.
  await look.getByRole('button', { name: 'Cards', exact: true }).click()
  const kinds = page.getByRole('group', { name: 'Which notes show' })
  await kinds.getByRole('button', { name: 'Boards' }).click()
  await expect(kinds.getByRole('button', { name: 'Boards' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await names(page)).sort()).toEqual(['Ideas', 'Plan', 'Release'])
  await kinds.getByRole('button', { name: 'All' }).click()
  await expect.poll(async () => (await names(page)).sort()).toEqual(['Ideas', 'Plan', 'Release', 'Waves'])
})

test('cards are reached with Tab and the arrows; Enter opens; a right-click opens the menu', async ({ page }) => {
  await home(page)
  await newNoteHere(page, 'One')
  await newNoteHere(page, 'Two')
  await card(page, 'Two').locator('.card-open').focus()
  await page.keyboard.press('ArrowRight')
  await expect(card(page, 'One').locator('.card-open')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(card(page, 'Two').locator('.card-open')).toBeFocused()
  await card(page, 'One').locator('.card-open').click({ button: 'right' })
  await expect(page.getByRole('menu', { name: 'Actions for One' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await card(page, 'One').locator('.card-open').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('One')
})

test('a long press with a finger or a pen opens a card’s menu, as a right-click does', async ({ page }) => {
  await home(page)
  await newNoteHere(page, 'Pressed')
  const target = card(page, 'Pressed').locator('.card-open')
  const box = (await target.boundingBox())!
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerType: 'pen', isPrimary: true, bubbles: true }
  await target.dispatchEvent('pointerdown', at)
  await expect(page.getByRole('menu', { name: 'Actions for Pressed' })).toBeVisible()
  await target.dispatchEvent('pointerup', at)
  // The click that ends the press opens nothing.
  await target.dispatchEvent('click', at)
  await expect(page.locator('.home')).toBeVisible()
  await expect(page.getByRole('menu', { name: 'Actions for Pressed' })).toBeVisible()
})

test('the note this browser kept before the library moves in exactly, and the old store is kept', async ({ page }) => {
  const raw = JSON.parse(await readFile(new URL('../../../packages/core/test/fixtures/mixed.json', import.meta.url), 'utf8')) as { id: string; title: string; rev: number; block: Record<string, unknown>; asset: Record<string, unknown> }
  // An empty page of the same site, to make storage version 1 as the old app did, before the app first runs.
  await page.route('**/seed', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>seed</title>' }))
  await page.goto('/seed')
  await page.evaluate(async (doc) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('shellnote', 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('note')
        request.result.createObjectStore('assets')
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction(['note', 'assets'], 'readwrite')
        tx.objectStore('note').put({ doc, file: { name: 'waves.shellnote', rev: 3, savedAt: 1000 } }, 'current')
        for (const hash of Object.keys(doc.asset)) tx.objectStore('assets').put(new Blob(['picture']), hash)
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
    })
  }, raw)

  await home(page)
  await expect(card(page, raw.title)).toBeVisible()
  await card(page, raw.title).locator('.card-open').click()
  await page.waitForURL(/#\/note\//u)
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(raw.title)
  // Just as it was, but for a text that was written in a box on each page, which opens as texts that run on by themselves.
  const { fa, ...others } = raw.block
  const { next, ...text } = fa as { next: string; r: number }
  expect(next).toBe('fc')
  expect(await page.evaluate(() => JSON.parse(JSON.stringify(window.__shellnote!.doc)) as unknown)).toEqual({ ...raw, rev: raw.rev + 1, block: { ...others, fa: { ...text, r: raw.rev + 1 } } })
  await expect(page.getByRole('status')).toContainText('Changed since saved to waves.shellnote')
  // The old store is still there, with the note in it, and the move is not done twice.
  const old = await page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const request = indexedDB.open('shellnote')
        request.onsuccess = () => {
          const get = request.result.transaction('note').objectStore('note').get('current')
          get.onsuccess = () => resolve((get.result as { doc: { id: string } } | undefined)?.doc.id)
        }
      }),
  )
  expect(old).toBe(raw.id)
  await toLibrary(page)
  await expect(page.locator('.home')).toBeVisible()
  await page.reload()
  await expect(page.locator('.card')).toHaveCount(1)
})

test('two tabs on one note: the second shows it read-only, and "Edit here instead" moves the editing over', async ({ page }) => {
  await page.goto('/#/new')
  // Editable once it has checked that no other tab edits it.
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.type('First tab')
  await page.waitForFunction(() => window.__shellnote!.keptRev === window.__shellnote!.doc.rev)

  // Opened as a person opens it: a link to the note, clicked with Ctrl. A new tab in a browser, a new window in the app.
  await page.evaluate((href) => {
    const a = Object.assign(document.createElement('a'), { href, id: 'again', textContent: 'this note again' })
    Object.assign(a.style, { position: 'fixed', left: '0', top: '0', zIndex: '99999', background: '#fff' })
    document.body.append(a)
  }, page.url())
  const [second] = await Promise.all([page.context().waitForEvent('page'), page.locator('#again').click({ modifiers: ['Control'] })])
  await page.evaluate(() => document.getElementById('again')?.remove())
  // A tab in a browser, a window in the app.
  const tab = inApp ? 'window' : 'tab'
  await expect(second.getByRole('status').filter({ hasText: `open in another ${tab}` })).toBeVisible()
  await expect(second.locator('.nw-frame .ProseMirror')).toHaveCount(0)
  await expect(second.locator('.nw-page')).toContainText('First tab')

  // The first tab's changes show in the second.
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' and more')
  await expect(second.locator('.nw-page')).toContainText('First tab and more')

  await second.getByRole('button', { name: 'Edit here instead' }).click()
  await expect(second.locator('.nw-frame .ProseMirror').first()).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: `being edited in another ${tab}` })).toBeVisible()
  await expect(page.locator('.nw-frame .ProseMirror')).toHaveCount(0)
  await second.locator('.nw-frame .ProseMirror').first().click()
  await second.keyboard.press('Control+End')
  await second.keyboard.type(' from the second')
  await expect(page.locator('.nw-page')).toContainText('First tab and more from the second')
})

test("the app's own links open apart with Ctrl+click: a tab of their own in a browser, a window of their own in the app", async ({ page }) => {
  await home(page)
  // Inside the app such a page must never go to the person's browser, which cannot open the app's pages (found 18 October 2026).
  const [other] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('link', { name: 'Recently deleted' }).click({ modifiers: ['Control'] })])
  await expect(other.getByRole('heading', { name: 'Recently deleted', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Recently deleted', exact: true })).toHaveCount(0)
  await expect(page.locator('.home')).toBeVisible()
})

test('the settings show the storage used and change between light and dark, the paper staying white unless chosen dark', async ({ page }) => {
  await home(page)
  const dialog = await settingsAt(page, 'Sync and storage')
  await expect(dialog.getByTestId('storage-used')).toContainText('Your notes and pictures use')
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Appearance', exact: true }).click()
  await dialog.getByRole('radiogroup', { name: 'Appearance' }).getByRole('radio', { name: 'Dark' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(dialog.getByRole('radiogroup', { name: 'Paper in dark' }).getByRole('radio', { name: 'White' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(27, 27, 27)')
  // The app's own colour: graphite until another is chosen.
  await expect(dialog.getByRole('radio', { name: 'Graphite' })).toHaveAttribute('aria-checked', 'true')
  await dialog.getByRole('radio', { name: 'Blue' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'blue')
  // Its tab closed, the screen it was opened from shows again.
  await page.getByRole('button', { name: 'Close Settings' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.home')).toBeVisible()
  await newFrom(page, 'Mixed')
  await expect(page.locator('.nw-page').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  // Remembered in this browser.
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'blue')
})

test('asking the browser to keep the notes always shows its answer, a silent no included (found in Edge)', async ({ page }) => {
  // Edge and Chrome answer at once and show nothing: here the browser's answer is set by the test.
  await page.addInitScript(() => {
    const answer = { keep: false }
    Object.assign(window, { __keepAnswer: answer })
    Object.defineProperty(navigator.storage, 'persisted', { configurable: true, value: async () => false })
    Object.defineProperty(navigator.storage, 'persist', { configurable: true, value: async () => answer.keep })
  })
  await home(page)
  const dialog = await settingsAt(page, 'Sync and storage')
  // Inside the app, WebView2 keeps the notes, and the settings say so.
  const keeper = inApp ? 'WebView2, which the app runs in,' : 'The browser'
  await expect(dialog).toContainText(`${keeper} may clear them by itself when space runs low.`)

  await dialog.getByRole('button', { name: inApp ? 'Ask WebView2 to keep them' : 'Ask the browser to keep them' }).click()
  await expect(dialog.getByRole('status')).toContainText(inApp ? 'WebView2 said no, for now' : 'The browser said no, for now.')
  await expect(dialog.getByRole('status')).toContainText(inApp ? 'Ask again later' : 'a site you bookmark, install or use often')

  await page.evaluate(() => {
    ;(window as unknown as { __keepAnswer: { keep: boolean } }).__keepAnswer.keep = true
  })
  await dialog.getByRole('button', { name: 'Ask again' }).click()
  await expect(dialog).toContainText(`${keeper} has agreed not to clear them by itself.`)
  await expect(dialog.getByRole('status')).toBeEmpty()
  await expect(dialog.getByRole('button', { name: /Ask/u })).toHaveCount(0)
})
