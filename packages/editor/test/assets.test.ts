// A note's pictures in the page: each is kept under a kind ShellNote takes, or as plain bytes. A note can be someone
// else's file, and the file says what each of its assets is.
import { describe, expect, it } from 'vitest'
import { AssetStore, PICTURE_TYPES, shownType, VIDEO_TYPES } from '../src/assets.js'

describe("the type a note's asset is kept under", () => {
  it('is its own for the pictures and videos ShellNote takes', () => {
    for (const type of [...PICTURE_TYPES, ...VIDEO_TYPES]) expect(shownType(type)).toBe(type)
  })

  it('is plain bytes for anything else a file may call a picture', () => {
    // Each of these, opened by its address, would be a page or a drawing with a script of its own.
    for (const type of ['image/svg+xml', 'text/html', 'application/xhtml+xml', 'text/xml', 'application/xml', 'application/pdf', 'text/javascript', 'image/png2', 'IMAGE/PNG', '']) {
      expect(shownType(type), type).toBe('application/octet-stream')
    }
  })

  it('holds when a note is opened: the bytes get the safe type, whatever the file and the bytes say', async () => {
    const store = new AssetStore()
    const drawing = '<svg xmlns="http://www.w3.org/2000/svg"><script>document.title = "ran"</script></svg>'
    // As a file would have it: an asset called an SVG picture, its bytes typed so too.
    await store.put('aaaa', new Blob([drawing], { type: 'image/svg+xml' }), 'image/svg+xml')
    await store.put('bbbb', new Blob(['<script>document.title = "ran"</script>']), 'text/html')
    await store.put('cccc', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'text/html' }), 'image/png')
    expect(store.blob('aaaa')?.type).toBe('application/octet-stream')
    expect(store.blob('bbbb')?.type).toBe('application/octet-stream')
    // A page called a PDF is not one; a real PDF is.
    await store.put('dddd', new Blob(['<script>document.title = "ran"</script>'], { type: 'application/pdf' }), 'application/pdf')
    await store.put('eeee', new Blob(['%PDF-1.7 …']), 'application/pdf')
    expect(store.blob('dddd')?.type).toBe('application/octet-stream')
    expect(store.blob('eeee')?.type).toBe('application/pdf')
    // A real picture keeps its kind, and its bytes are untouched.
    expect(store.blob('cccc')?.type).toBe('image/png')
    expect(await store.blob('aaaa')?.text()).toBe(drawing)
  })
})

describe('any file, for a canvas\'s card', () => {
  it('keeps a PDF as one only when it begins as one, and anything else as plain bytes under its own name of type', async () => {
    const store = new AssetStore()
    const kept = async (words: string, type: string) => {
      const { hash, meta } = await store.addFile(new Blob([words], { type }))
      return { meta, shown: store.blob(hash)?.type, words: await store.blob(hash)?.text() }
    }
    expect(await kept('%PDF-1.4 a report', '')).toEqual({ meta: { mime: 'application/pdf', bytes: 17 }, shown: 'application/pdf', words: '%PDF-1.4 a report' })
    expect(await kept('not a report', 'application/pdf')).toMatchObject({ meta: { mime: 'application/octet-stream' }, shown: 'application/octet-stream' })
    expect(await kept('<b>a page</b>', 'text/html')).toMatchObject({ meta: { mime: 'text/html' }, shown: 'application/octet-stream' })
    expect(await kept('a,b', 'text/csv;charset=utf-8')).toMatchObject({ meta: { mime: 'application/octet-stream', bytes: 3 } })
  })

  it('refuses one too big, saying how big', async () => {
    const big = { size: 400 * 2 ** 20, type: 'application/zip' } as Blob
    await expect(new AssetStore().addFile(big)).rejects.toThrow('This file is 400 MiB. The largest that can be added is 300 MiB.')
  })
})
