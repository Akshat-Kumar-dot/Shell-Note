// A page left at once: closed, loaded again or hidden the moment something is typed, before the note is kept. What was
// typed is in the note when it is next opened, on whatever screen, and once only (library/unkept.ts).
import type { Doc } from '@shellnote/core'
import { expect, inApp, test, type Locator, type Page } from './fixtures.js'

/** Open a new note and wait until it can be typed in. */
async function start(page: Page): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
}

/** A flowchart of three steps, two of them linked, with its code beside it, kept, and what comes next not (holdSaving). */
async function chart(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('group', { name: 'Start a note' }).getByRole('button', { name: /^Board/u }).click()
  await page.getByRole('dialog', { name: 'A new board' }).getByRole('button', { name: /^Flowchart/u }).click()
  await page.getByRole('radiogroup', { name: 'Show the flowchart as' }).getByRole('radio', { name: 'Code and chart', exact: true }).click()
  await code(page).fill('flowchart TD\n  A[Begin] --> B[Middle]\n  C[Aside]')
  await expect(page.locator('.nw-step')).toHaveCount(3)
  await kept(page)
  await holdSaving(page)
}

const code = (page: Page): Locator => page.getByRole('region', { name: "The flowchart's code" }).getByRole('textbox')

/** Wait until the library keeps the note as it is now, and nothing is left beside it. */
async function kept(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__shellnote !== undefined && window.__shellnote.keptRev === window.__shellnote.doc.rev)
  expect(await left(page)).toEqual([])
}

/** What stands in localStorage of notes left before they were kept. */
const left = (page: Page): Promise<string[]> => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('shellnote:unkept:')))

/** The words of each paragraph and step. */
const words = (page: Page): Promise<string[]> => page.evaluate(() => window.__shellnote!.doc.block.list().flatMap((block) => ('md' in block ? [block.md] : [])))

/** Load the page again at once, from inside it, so that nothing comes between. */
async function reload(page: Page): Promise<void> {
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => location.reload())])
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
}

/** The page's own saving a moment after each change held off, so that what is tested is what it does as it goes. */
const holdSaving = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const real = window.setTimeout
    window.setTimeout = ((work: () => void, ms?: number, ...rest: unknown[]) => real(work, ms !== undefined && ms > 300 && ms <= 400 ? 60_000 : ms, ...rest)) as typeof setTimeout
  })

test('a page loaded again the moment something is typed has every letter, once, and its title', async ({ page }) => {
  await start(page)
  await page.keyboard.type('Kept before.')
  await kept(page)
  await holdSaving(page)
  await page.keyboard.type(' Typed last.')
  await page.keyboard.press('Enter')
  await page.keyboard.type('And a line of its own')
  await page.getByRole('textbox', { name: 'Title' }).first().fill('Left at once')
  await reload(page)
  expect(await words(page)).toEqual(['Kept before. Typed last.', 'And a line of its own'])
  await expect(page.getByRole('textbox', { name: 'Title' }).first()).toHaveValue('Left at once')
  // What was left is in the library now, and gone from where it was.
  await kept(page)
})

for (const ended of [true, false])
  test(`a write under way as the page goes, that ${ended ? 'ends after all' : 'never ends'}: the words are there, and not twice`, async ({ page }) => {
    await start(page)
    await page.keyboard.type('One')
    await kept(page)
    await holdSaving(page)
    // The write begins as the page is hidden.
    await page.evaluate((ended) => {
      Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true })
      if (!ended) IDBObjectStore.prototype.put = () => { throw new Error('held') }
    }, ended)
    await page.keyboard.type(' two')
    await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
    await page.keyboard.type(' three')
    await reload(page)
    expect(await words(page)).toEqual(['One two three'])
    await kept(page)
  })

test('typing without a pause is kept as it goes', async ({ page }) => {
  await start(page)
  await page.keyboard.type('x')
  const kept = await page.evaluate(async () => {
    const { store } = window.__shellnote!
    const text = store.doc.block.list().find((block) => block.type === 'text')!
    const seen = new Set<number | undefined>()
    // A letter each 100 ms for 5 seconds, never the 400 ms after which a note is kept.
    for (let i = 0; i < 50; i++) {
      store.apply([{ op: 'update', id: text.id, set: { md: 'x'.repeat(i + 1) } }], { key: `type:${text.id}` })
      await new Promise((done) => setTimeout(done, 100))
      seen.add(window.__shellnote!.keptRev)
    }
    return seen.size
  })
  // As it was opened, then every two seconds.
  expect(kept).toBeGreaterThanOrEqual(3)
})

test('a change from another device that arrives while the next letters wait to be kept stays in the note', async ({ page }) => {
  await start(page)
  await page.keyboard.type('Here')
  await kept(page)
  // The library as a slow folder that another device writes into: the next time the note is kept takes a while, and
  // brings a paragraph typed elsewhere.
  await page.evaluate(async () => {
    const from = '/src/library/chosen.ts'
    const { library } = (await import(from)) as { library: { exchange(given: { doc: Doc }): Promise<unknown> } }
    const exchange = library.exchange.bind(library)
    let slow = true
    library.exchange = async (given) => {
      if (!slow) return exchange(given)
      slow = false
      await new Promise((done) => setTimeout(done, 1200))
      const { doc } = given
      const text = doc.block.list().find((block) => block.type === 'text')!
      const store = new (window.__shellnote!.store.constructor as new (doc: Doc) => { doc: Doc; apply(ops: unknown[]): void })(doc)
      store.apply([{ op: 'add', block: { ...text, id: 'phone', md: 'From the phone' } }])
      return { ...((await exchange({ ...given, doc: store.doc })) as object), merged: { doc: store.doc, assets: new Map() } }
    }
  })
  await page.keyboard.type(' and')
  // The first write has begun: these wait for it, and are asked to be kept before it ends.
  await page.waitForTimeout(500)
  await page.keyboard.type(' now')
  await expect.poll(() => words(page)).toEqual(['Here and now', 'From the phone'])
  await kept(page)
  await reload(page)
  expect(await words(page)).toEqual(['Here and now', 'From the phone'])
})

test('a page that was only hidden keeps the note itself and leaves nothing behind', async ({ page }) => {
  await start(page)
  await holdSaving(page)
  await page.keyboard.type('Looked away')
  const left = await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    return Object.keys(localStorage).filter((key) => key.startsWith('shellnote:unkept:')).length
  })
  // Left first, in case the page never comes back; then kept, and taken away.
  expect(left).toBe(1)
  await kept(page)
  await page.keyboard.type(' and back')
  expect(await words(page)).toEqual(['Looked away and back'])
})

test('a step’s words typed last are on the board when it is loaded again', async ({ page }) => {
  await chart(page)
  await page.locator('.nw-step', { hasText: 'Aside' }).dblclick()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('A step typed last')
  await reload(page)
  await expect(page.locator('.nw-step', { hasText: 'A step typed last' })).toHaveCount(1)
})

test('a flowchart’s code is read as the page goes, before the pause it waits for', async ({ page }) => {
  await chart(page)
  await code(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('D[Drawn by code]')
  await reload(page)
  await expect(page.locator('.nw-step', { hasText: 'Drawn by code' })).toHaveCount(1)
})

test('a link’s words with no Enter yet are on it when the board is loaded again', async ({ page }) => {
  await chart(page)
  const middle = await page.locator('.nw-link-line').first().evaluate((path: SVGPathElement) => {
    const at = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!)
    return { x: at.x, y: at.y }
  })
  await page.mouse.click(middle.x, middle.y)
  await page.getByRole('textbox', { name: 'Words' }).fill('no Enter yet')
  await reload(page)
  await expect(page.locator('.nw-link-words text')).toHaveText('no Enter yet')
})

test('an area’s name with no Enter yet is on it when the board is loaded again', async ({ page }) => {
  await chart(page)
  const board = (await page.locator('.nw-board').boundingBox())!
  await page.getByRole('button', { name: 'Area', exact: true }).click()
  await page.mouse.move(board.x + 60, board.y + 60)
  await page.mouse.down()
  await page.mouse.move(board.x + board.width * 0.5, board.y + board.height * 0.6, { steps: 6 })
  await page.mouse.up()
  await page.getByRole('textbox', { name: "The area's name" }).fill('Week 1')
  await reload(page)
  await expect(page.locator('.nw-area-name')).toHaveText('Week 1')
})

test('a note whose tab closes is whole in the tabs still open: the library, and the same note shown read-only', async ({ page, context }) => {
  test.skip(inApp, 'the app keeps the note before its window goes')
  await start(page)
  await page.keyboard.type('First words')
  await page.getByRole('textbox', { name: 'Title' }).first().fill('In two tabs')
  await kept(page)
  const address = page.url()
  const [library, same] = [await context.newPage(), await context.newPage()]
  await Promise.all([library.goto('/'), same.goto(address)])
  await expect(library.locator('.card')).toContainText('In two tabs')
  await expect(same.getByRole('status').filter({ hasText: 'open in another tab' })).toBeVisible()

  await page.bringToFront()
  await holdSaving(page)
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(', and the last')
  await page.getByRole('textbox', { name: 'Title' }).first().fill('Closed at once')
  // Nothing it begins to write as it closes comes to its end.
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new Error('held') }
  })
  await Promise.all([page.waitForEvent('close'), page.close({ runBeforeUnload: true })])
  await expect(library.locator('.card')).toContainText('Closed at once')
  await expect(same.locator('.nw-page').first()).toContainText('First words, and the last')
  // Open nowhere else now, it can be typed in.
  await expect(same.locator('.nw-frame .ProseMirror').first()).toHaveText('First words, and the last')
  await expect(same.getByRole('status').filter({ hasText: 'read-only here' })).toHaveCount(0)
})

test('where the last words cannot be left, the browser asks before the page goes, and they are kept', async ({ page }) => {
  await start(page)
  await kept(page)
  await holdSaving(page)
  await page.evaluate(() => {
    const real = Storage.prototype.setItem
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (key.startsWith('shellnote:unkept:')) throw new DOMException('full', 'QuotaExceededError')
      real.call(this, key, value)
    }
  })
  // With nothing to lose, nothing is asked.
  const asked: string[] = []
  page.on('dialog', (dialog) => {
    asked.push(dialog.type())
    void dialog.dismiss()
  })
  await page.keyboard.type('No room for this')
  await page.evaluate(() => void setTimeout(() => location.reload(), 0))
  await expect.poll(() => asked).toEqual(['beforeunload'])
  await kept(page)
  await reload(page)
  expect(asked).toHaveLength(1)
  expect(await words(page)).toEqual(['No room for this'])
})

test('a picture put in a moment ago, whose bytes cannot be left, is asked about too', async ({ page }) => {
  await start(page)
  await kept(page)
  await holdSaving(page)
  const asked: string[] = []
  page.on('dialog', (dialog) => {
    asked.push(dialog.type())
    void dialog.dismiss()
  })
  await page.keyboard.type('Before it')
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 30 })
    canvas.getContext('2d')!.fillRect(0, 0, 40, 30)
    const blob = await new Promise<Blob>((done) => canvas.toBlob((made) => done(made!), 'image/png'))
    const data = new DataTransfer()
    data.items.add(new File([blob], 'dark.png', { type: 'image/png' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('.nw-page img')).toBeVisible()
  await page.evaluate(() => void setTimeout(() => location.reload(), 0))
  await expect.poll(() => asked).toEqual(['beforeunload'])
  await kept(page)
  await reload(page)
  expect(asked).toHaveLength(1)
  await expect(page.locator('.nw-page img')).toHaveJSProperty('naturalWidth', 40)
})

test('what was left and makes no sense, or belongs to a note that is gone, is passed over and taken away', async ({ page }) => {
  await start(page)
  await page.keyboard.type('As it was')
  await kept(page)
  await page.evaluate(() => {
    const { id } = window.__shellnote!.doc
    localStorage.setItem(`shellnote:unkept:${id}`, '{"steps": [{"ops": [{"op": "erase"}]}]}')
    localStorage.setItem('shellnote:unkept:gone', '{"steps":[]}')
    localStorage.setItem('shellnote:unkept:', 'not even that')
  })
  await reload(page)
  expect(await words(page)).toEqual(['As it was'])
  expect(await left(page)).toEqual([])
})
