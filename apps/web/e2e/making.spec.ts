// What a note is kept as in a folder, made in the app's worker: the same as made on the page, and made on the page
// when the worker does not start. The library in a folder itself is tested inside the desktop app (folder.spec.ts).
import { contentId, parseDoc, sameContent, unpack } from '@shellnote/core'
import type { Making } from '@shellnote/library'
import { expect, test, type Page } from './fixtures.js'

const LINEAGE = { v: 1, by: 'AAAAAAAA', at: 5, id: '0123456789abcdef0123456789abcdef', seen: { AAAAAAAA: 3 } }

/** The note on the page made through the app's own worker, and the note itself. */
async function made(page: Page): Promise<{ print: string; copy: string; file: number[]; doc: string }> {
  return page.evaluate(async (lineage) => {
    const w = window as unknown as { making?: Making }
    const from = '/src/library/folder/madeInWorker.ts'
    w.making ??= ((await import(/* @vite-ignore */ from)) as { madeInWorker: () => Making }).madeInWorker()
    const doc = window.__shellnote!.doc
    const [print, copy, file] = await Promise.all([w.making.fingerprint(doc), w.making.copy(doc), w.making.file(doc, {}, lineage as Parameters<Making['file']>[2])])
    return { print, copy: new TextDecoder().decode(copy), file: [...file], doc: JSON.stringify(doc) }
  }, LINEAGE)
}

async function check(page: Page): Promise<void> {
  const { print, copy, file, doc } = await made(page)
  const note = parseDoc(JSON.parse(doc))
  expect(print).toBe(await contentId(note))
  expect(sameContent(parseDoc(JSON.parse(copy)), note)).toBe(true)
  const opened = unpack(new Uint8Array(file))
  expect(sameContent(opened.doc, note)).toBe(true)
  expect(opened.lineage).toEqual(LINEAGE)
}

async function start(page: Page): Promise<void> {
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.type('Kept in a folder')
}

test('a note is made into its file in the worker, again as it changes', async ({ page }) => {
  await start(page)
  await check(page)
  expect(page.workers()).toHaveLength(1)
  await page.keyboard.type(' and changed')
  await check(page)
  expect(page.workers()).toHaveLength(1)
})

test('where the worker does not start, the page makes it', async ({ page }) => {
  await page.route('**/library/folder/worker.ts*', (route) => route.abort())
  await start(page)
  await check(page)
  await check(page)
  expect(page.workers()).toHaveLength(0)
})
