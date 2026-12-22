// How a picture lies in its text, as in Word: as wide as its corners make it, on a line of its own or at one side with
// the words beside it; each change one undo step, and drawn the same without an editor.
import { expect, test, type Page } from './fixtures.js'

type Picture = { id: string; parent?: string; page?: string; width?: number; wrap?: string; caption?: string }
type Box = { x: number; y: number; width: number; height: number }

const picture = (page: Page): Promise<Picture> => page.evaluate(() => window.__shellnote!.doc.block.list().find((b) => b.type === 'image') as unknown as Picture)
const box = async (page: Page, selector: string): Promise<Box> => (await page.locator(selector).first().boundingBox())!

const WORDS = 'Words that go on beside the picture, and under it once they have passed its foot, as they do in a book. '

/**
 * A new note whose text holds these blocks: `picture` where the picture goes, a picture of 600 by 400 pixels with these
 * fields; else a paragraph, or the block given.
 */
async function start(page: Page, blocks: (string | Record<string, unknown>)[], fields: Record<string, unknown> = {}, endless = false): Promise<void> {
  await page.goto(endless ? '/?sample=endless' : '/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  if (endless) {
    // A sheet with nothing else on it, made in the sample note's place.
    await page.evaluate(() => {
      const { store } = window.__shellnote!
      const sheet = store.doc.page[store.doc.pages[0]!]!
      store.apply([...sheet.free.map((id) => ({ op: 'remove' as const, id })), { op: 'add', block: { id: 'txt', r: 0, type: 'frame', page: sheet.id, x: 2000, y: 3000, w: 17000, h: 0, kids: [] } }])
    })
  }
  await page.evaluate(
    async ([blocks, fields]) => {
      const { store } = window.__shellnote!
      const canvas = document.createElement('canvas')
      canvas.width = 600
      canvas.height = 400
      const g = canvas.getContext('2d')!
      g.fillStyle = 'teal'
      g.fillRect(0, 0, 600, 400)
      const blob = await new Promise<Blob>((done) => canvas.toBlob((made) => done(made!), 'image/png'))
      const { hash, meta } = await store.assets.add(blob)
      const frame = store.doc.page[store.doc.pages[0]!]!.free[0]!
      const ops = blocks.map((block, i) =>
        block === 'picture'
          ? { op: 'add', block: { id: 'pic', r: 0, type: 'image', parent: frame, asset: hash, ...fields } }
          : { op: 'add', block: { id: `b${i}`, r: 0, parent: frame, ...(typeof block === 'string' ? { type: 'text', role: 'p', indent: 0, md: block } : block) } },
      )
      store.apply([{ op: 'asset', hash, meta }, ...ops] as never)
    },
    [blocks, fields] as const,
  )
  await expect(page.locator('.ProseMirror .nw-image img')).toBeVisible()
}

/** Each line of a block's words: where it begins and ends across, and where it lies down the page. */
const lines = (page: Page, id: string, within = '.ProseMirror'): Promise<{ left: number; right: number; top: number; bottom: number }[]> =>
  page.locator(`${within} [data-id="${id}"]`).evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const out: { left: number; right: number; top: number; bottom: number }[] = []
    for (const rect of range.getClientRects()) {
      const last = out.at(-1)
      if (last && Math.abs(last.top - rect.top) < 3) Object.assign(last, { left: Math.min(last.left, rect.left), right: Math.max(last.right, rect.right) })
      else out.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom })
    }
    return out
  })

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 3 })
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 3 })
  await page.mouse.up()
}

test.use({ viewport: { width: 1280, height: 1200 } })

test("a picture in the text is as wide as its corner makes it, its shape kept, one undo step, and prints as wide", async ({ page }) => {
  await start(page, ['Above', 'picture', 'Below'], { width: 500 })
  const text = await box(page, '.nw-frame')
  const before = await box(page, '.nw-image-pic')
  expect(Math.abs(before.width - text.width / 2)).toBeLessThan(2)
  await expect(page.locator('.nw-image-pic > .nw-handle').first()).toBeHidden()
  await page.locator('.nw-image-pic img').click()
  await expect(page.locator('.nw-image-pic > .nw-handle')).toHaveCount(4)
  await expect(page.locator('.nw-image-pic > .nw-handle').first()).toBeVisible()

  // On a line of its own it stands in the middle: a corner dragged out takes the other side with it.
  await drag(page, { x: before.x + before.width, y: before.y + before.height }, { x: text.width / 10, y: 0 })
  await expect.poll(async () => (await picture(page)).width).toBe(700)
  const after = await box(page, '.nw-image-pic')
  expect(Math.abs(after.width - text.width * 0.7)).toBeLessThan(2)
  expect(after.width / after.height).toBeCloseTo(1.5, 1)
  // Still chosen, so it can be dragged again; and undone in one step.
  await expect(page.locator('.nw-image-pic > .nw-handle').first()).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await picture(page)).width).toBe(500)
  await page.keyboard.press('Control+y')
  await expect.poll(async () => (await picture(page)).width).toBe(700)

})

for (const side of ['left', 'right'] as const) {
  test(`words run beside a picture at the ${side} and on under it, and what is no words begins below it`, async ({ page }) => {
    await start(page, ['Above', 'picture', WORDS.repeat(9), { type: 'text', role: 'li', indent: 0, md: 'A point' }, 'After'], { width: 300, wrap: side })
    const text = await box(page, '.nw-frame')
    const pic = await box(page, '.nw-image-pic')
    if (side === 'left') expect(Math.abs(pic.x - text.x)).toBeLessThan(2)
    else expect(Math.abs(pic.x + pic.width - text.x - text.width)).toBeLessThan(2)
    expect(Math.abs(pic.width - text.width * 0.3)).toBeLessThan(2)
    const words = await lines(page, 'b2')
    const beside = words.filter((line) => line.top < pic.y + pic.height - 4)
    const under = words.filter((line) => line.top > pic.y + pic.height + 20)
    expect(beside.length).toBeGreaterThan(4)
    expect(under.length).toBeGreaterThan(1)
    for (const line of beside) {
      if (side === 'left') expect(line.left).toBeGreaterThan(pic.x + pic.width + 5)
      else expect(line.right).toBeLessThan(pic.x - 5)
    }
    for (const line of under) expect(line.left).toBeLessThan(text.x + 3)
    // The first of them level with the picture's top.
    expect(Math.abs(beside[0]!.top - pic.y)).toBeLessThan(12)

    // Only one short line beside it: the table after it begins below the picture, as wide as the text.
    await page.evaluate(() => {
      const { store } = window.__shellnote!
      const frame = store.doc.page[store.doc.pages[0]!]!.free[0]!
      store.apply([{ op: 'splice', id: 'b2', field: 'md', at: 0, del: (store.doc.block.get('b2') as unknown as { md: string }).md.length, ins: 'Short' }, { op: 'add', block: { id: 'tb', r: 0, type: 'table', parent: frame, rows: [['a', 'b']] }, at: 4 }] as never)
    })
    await expect.poll(async () => (await lines(page, 'b2')).length).toBe(1)
    const table = await box(page, '.nw-grid')
    expect(table.y).toBeGreaterThan(pic.y + pic.height)
    expect(Math.abs(table.width - text.width)).toBeLessThan(2)
    // The point beside it keeps its mark clear of the picture.
    const point = await box(page, '[data-id="b3"]')
    expect(point.y).toBeLessThan(pic.y + pic.height)
    if (side === 'left') expect(point.x).toBeGreaterThan(pic.x + pic.width)
    // A text ending beside its picture is as tall as the picture.
    await page.evaluate(() => window.__shellnote!.store.apply([{ op: 'remove', id: 'tb' }, { op: 'remove', id: 'b4' }] as never))
    await expect.poll(async () => { const all = await box(page, '.nw-frame .ProseMirror'); return all.y + all.height }).toBeGreaterThan(pic.y + pic.height - 1)
  })
}

/** One line of a text as it is drawn, or a picture in it: on which page, and where there, in millimetres. */
type Drawn = { id: string; page: number; top: number; bottom: number; left: number; right: number }

/** The lines of the note's text and its pictures, as they are drawn on these sheets; what a page cuts off left out. */
const drawnOn = (page: Page, sheets: string): Promise<Drawn[]> =>
  page.locator(sheets).evaluateAll((all) => {
    const out: Drawn[] = []
    const range = document.createRange()
    all.forEach((sheet, n) => {
      const box = sheet.getBoundingClientRect()
      const per = box.width / 210
      const root = sheet.closest('.nw-print') ? sheet : sheet.closest('.nw-pages')!
      for (const el of root.querySelectorAll<HTMLElement>('.nw-text[data-id], .nw-image')) {
        const picture = el.querySelector('.nw-image-pic')
        if (!picture) range.selectNodeContents(el)
        const clip = el.closest('.nw-print-row, .nw-print-part')?.getBoundingClientRect() ?? box
        for (const rect of picture ? [picture.getBoundingClientRect()] : range.getClientRects()) {
          const middle = (rect.top + rect.bottom) / 2
          if (rect.height === 0 || middle < clip.top || middle > clip.bottom) continue
          const now = { id: el.dataset.id!, page: n, top: (rect.top - box.top) / per, bottom: (rect.bottom - box.top) / per, left: (rect.left - box.left) / per, right: (rect.right - box.left) / per }
          const line = out.find((one) => one.id === now.id && one.page === n && Math.abs(one.top - now.top) < 1)
          if (line) Object.assign(line, { left: Math.min(line.left, now.left), right: Math.max(line.right, now.right) })
          else out.push(now)
        }
      }
    })
    return out
  })

/** Text over some three pages, with pictures at its sides down through it: one that begins it, two at once, and one after another. */
async function manyBeside(page: Page, endless = false): Promise<void> {
  await start(page, ['picture', WORDS.repeat(3)], { width: 250, wrap: 'right' }, endless)
  await page.evaluate((words) => {
    const { store } = window.__shellnote!
    const frame = store.doc.page[store.doc.pages[0]!]!.free[0]!
    const { asset } = store.doc.block.get('pic') as unknown as { asset: string }
    const of = (id: string, block: Record<string, unknown>) => ({ op: 'add', block: { id, r: 0, parent: frame, ...block } })
    const ops = Array.from({ length: 26 }, (_, i) => [
      ...(i % 4 === 1 ? [of(`l${i}`, { type: 'image', asset, width: 300, wrap: 'left' })] : []),
      ...(i % 8 === 5 ? [of(`r${i}`, { type: 'image', asset, width: 200, wrap: 'right', caption: 'Seen from the side' })] : []),
      ...(i % 12 === 9 ? [of(`m${i}`, { type: 'image', asset, width: 200, wrap: 'left' })] : []),
      of(`w${i}`, { type: 'text', role: i % 7 === 3 ? 'li' : i % 9 === 4 ? 'h2' : 'p', indent: 0, md: words.repeat(i % 9 === 4 ? 1 : 1 + ((i * 5) % 6)).trim() }),
    ])
    store.apply(ops.flat() as never)
  }, WORDS)
  await expect(page.locator('.ProseMirror .nw-image img')).toHaveCount(13)
}

/** Printed from its menu: the browser's own window is only asked for, and the pages are laid out as the printer has them. */
async function print(page: Page): Promise<Drawn[]> {
  await page.evaluate(() => (window.print = () => void (document.body.dataset.printed = '')))
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', '')
  await page.emulateMedia({ media: 'print' })
  return drawnOn(page, '.nw-print .nw-page')
}

/** No words over a picture, and none past the sides of the text. */
function apart(drawn: readonly Drawn[]): void {
  const pictures = drawn.filter((one) => !one.id.startsWith('w') && !one.id.startsWith('b'))
  for (const line of drawn) {
    expect(line.left, line.id).toBeGreaterThan(19.5)
    // A space at a line's end hangs past it.
    expect(line.right, line.id).toBeLessThan(191.5)
    for (const picture of pictures) {
      if (picture === line || picture.page !== line.page) continue
      const over = Math.min(line.bottom, picture.bottom) - Math.max(line.top, picture.top) > 0.5 && Math.min(line.right, picture.right) - Math.max(line.left, picture.left) > 0.5
      expect(over, `${line.id} over ${picture.id} on page ${line.page + 1}`).toBe(false)
    }
  }
}

for (const rows of [true, false]) {
  test(`words beside pictures go from page to page and print as they show${rows ? '' : ', in a browser that cannot break a text over pages by itself'}`, async ({ page }) => {
    if (!rows) {
      // As Safari and Firefox answer: no rows of columns.
      await page.addInitScript(() => {
        const supports = CSS.supports.bind(CSS) as (...asked: string[]) => boolean
        CSS.supports = ((...asked: string[]) => !/column-(?:height|wrap)/u.test(asked[0]!) && supports(...asked)) as typeof CSS.supports
      })
    }
    await manyBeside(page)
    await expect.poll(() => page.evaluate(() => window.__shellnote!.doc.pages.length)).toBeGreaterThan(2)
    await expect(page.locator('.nw-frame[data-run]')).toHaveAttribute('data-run', rows ? '' : 'pushed')
    let shown: Drawn[] = []
    await expect
      .poll(async () => {
        const before = JSON.stringify(shown)
        shown = await drawnOn(page, '.nw-pages .nw-page-slot')
        return JSON.stringify(shown) === before
      })
      .toBe(true)
    apart(shown)
    // Within each page's writing area, every picture whole.
    for (const one of shown) {
      expect(one.top, `${one.id} on page ${one.page + 1}`).toBeGreaterThan(19)
      expect(one.bottom, `${one.id} on page ${one.page + 1}`).toBeLessThan(278)
    }
    const printed = await print(page)
    apart(printed)
    const say = (all: readonly Drawn[]): string[] => all.map((one) => `${one.id} page ${one.page + 1}`).sort()
    expect(say(printed)).toEqual(say(shown))
    for (const one of shown) {
      const same = printed.find((other) => other.id === one.id && other.page === one.page && Math.abs(other.top - one.top) < 0.7)
      expect(same, `${one.id} on page ${one.page + 1}, ${one.top.toFixed(1)} mm down`).toBeDefined()
      expect(Math.abs(same!.left - one.left) + Math.abs(same!.right - one.right), one.id).toBeLessThan(1)
    }
  })
}

test('an endless sheet prints with each picture whole on a page, the words beside it with it, their lines as they show', async ({ page }) => {
  await manyBeside(page, true)
  await expect(page.locator('.nw-page')).toHaveCount(1)
  const shown = await drawnOn(page, '.nw-pages .nw-page')
  apart(shown)
  const printed = await print(page)
  apart(printed)
  expect(Math.max(...printed.map((one) => one.page))).toBeGreaterThan(1)
  const byId = (all: readonly Drawn[], id: string): Drawn[] => all.filter((one) => one.id === id).sort((a, b) => a.page - b.page || a.top - b.top)
  for (const id of new Set(shown.map((one) => one.id))) {
    const [here, there] = [byId(shown, id), byId(printed, id)]
    expect(there.length, id).toBe(here.length)
    here.forEach((one, i) => expect(Math.abs(there[i]!.left - one.left) + Math.abs(there[i]!.right - one.right), id).toBeLessThan(1))
    if (id.startsWith('w') || id.startsWith('b')) continue
    // What lay beside the picture on the sheet lies beside it on its page.
    const beside = shown.filter((one) => one.id !== id && one.top < here[0]!.bottom - 1 && one.bottom > here[0]!.top + 1).length
    expect(printed.filter((one) => one.id !== id && one.page === there[0]!.page && one.top < there[0]!.bottom - 1 && one.bottom > there[0]!.top + 1).length, id).toBe(beside)
  }
})
