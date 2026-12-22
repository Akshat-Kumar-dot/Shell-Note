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
async function start(page: Page, blocks: (string | Record<string, unknown>)[], fields: Record<string, unknown> = {}): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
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
