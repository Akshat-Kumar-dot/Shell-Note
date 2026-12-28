// What the tests of marks at words share: where a word and a mark stand on the screen, and marks drawn by hand.
import { expect, type Page } from './fixtures.js'

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** Where a word stands on the screen: the first time it comes in the note, or in what is laid out to print. */
export const wordAt = (page: Page, word: string, root = '.nw-pages'): Promise<Rect> =>
  page.evaluate(([find, within]) => {
    const walker = document.createTreeWalker(document.querySelector(within!)!, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf(find!)
      if (at === -1) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + find!.length)
      const { left, top, right, bottom } = range.getBoundingClientRect()
      return { left, top, right, bottom }
    }
    throw new Error(`no ${find} on the page`)
  }, [word, root])

/** Where the note's ink blocks are drawn on the screen, the first drawn first. */
export const inkAt = (page: Page, root = '.nw-pages'): Promise<Rect[]> =>
  page.evaluate(
    (within) =>
      window.__shellnote!.doc.block.list().filter((block) => block.type === 'ink').map((block) => {
        const { left, top, right, bottom } = document.querySelector(`${within} .nw-ink[data-id="${block.id}"] g`)!.getBoundingClientRect()
        return { left, top, right, bottom }
      }),
    root,
  )

export const ties = (page: Page): Promise<unknown[]> => page.evaluate(() => window.__shellnote!.doc.block.list().filter((block) => block.type === 'ink').map((block) => (block as { tie?: unknown }).tie))

/** Drawn with the mouse through these points of the screen. */
export async function draw(page: Page, points: readonly { x: number; y: number }[]): Promise<void> {
  await page.mouse.move(points[0]!.x, points[0]!.y)
  await page.mouse.down()
  for (const point of points.slice(1)) await page.mouse.move(point.x, point.y)
  await page.mouse.up()
}

/** A ring drawn by hand round a box on the screen, wobbling so that it stays handwriting. */
export const ring = (box: Rect, pad = 6): { x: number; y: number }[] =>
  Array.from({ length: 41 }, (_, i) => {
    const angle = (i / 40) * 2 * Math.PI * 1.02
    const wobble = 1 + 0.06 * Math.sin(i * 1.3)
    return { x: (box.left + box.right) / 2 + ((box.right - box.left) / 2 + pad) * wobble * Math.cos(angle), y: (box.top + box.bottom) / 2 + ((box.bottom - box.top) / 2 + pad / 2) * wobble * Math.sin(angle) }
  })

/** How far a mark lies from a word: across and down, in screen pixels. */
export const from = (mark: Rect, word: Rect): { x: number; y: number } => ({ x: mark.left - word.left, y: mark.top - word.top })

/** The note's ink block of this place among them is drawn as far from a word as it was, to a pixel. */
export async function near(page: Page, word: string, was: { x: number; y: number }, index = 0): Promise<void> {
  await expect
    .poll(async () => {
      const now = from((await inkAt(page))[index]!, await wordAt(page, word))
      return Math.round(Math.max(Math.abs(now.x - was.x), Math.abs(now.y - was.y)))
    })
    .toBeLessThanOrEqual(1)
}
