// A canvas opened from a `.canvas` file (JSON Canvas, which Obsidian keeps its canvases in) and saved as one; core's
// io/jsonCanvas.ts reads and writes the file itself. The file holds only the paths of what its cards show. Opened, a
// path is a note of the library with that name, else one of the files chosen with it, or the others in its zip; what is
// nowhere is said. Saved, a canvas that shows nothing else is one `.canvas` file; one that does is a zip of it with its
// pictures, its files and the words of its notes, ready to be put in a folder of another program's notes.
import { canvasPaths, docFromCanvas, nameOf, readJsonCanvas, toMarkdown, unzipCanvas, writeJsonCanvas, zipCanvas, type Doc, type Shown } from '@shellnote/core'
import { AssetStore } from '@shellnote/editor'
import { EXTENSION, fileName, type LibraryStore } from '@shellnote/library'
import { hidden } from '@shellnote/library/tree'

const CANVAS = '.canvas'
const TYPES: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', pdf: 'application/pdf', mp4: 'video/mp4', webm: 'video/webm' }

const endingOf = (name: string): string => /\.([^.\\/]+)$/u.exec(name)?.[1]?.toLowerCase() ?? ''
const isCanvas = (name: string): boolean => name.toLowerCase().endsWith(CANVAS)

/** A canvas file and what came with it, by path. */
export interface Brought {
  name: string
  text: string
  with: ReadonlyMap<string, Blob>
}

/** The canvas among the files a person chose, or in the zip they chose; undefined when they are no canvas. */
export async function canvasAmong(files: readonly File[]): Promise<Brought | undefined> {
  const only = files.length === 1 && endingOf(files[0]!.name) === 'zip' ? files[0]! : undefined
  const all = new Map<string, Blob>(only ? [...unzipCanvas(new Uint8Array(await only.arrayBuffer()))].map(([path, bytes]) => [path, new Blob([bytes as Uint8Array<ArrayBuffer>])]) : files.map((file) => [file.name, file]))
  const canvases = [...all.keys()].filter(isCanvas)
  const [path] = canvases
  if (path === undefined) return undefined
  if (canvases.length > 1) throw new Error(`There are ${canvases.length} canvases here: ${canvases.slice(0, 4).map(nameOf).join(', ')}${canvases.length > 4 ? '…' : ''}. Open one at a time, with the files it shows.`)
  const text = await all.get(path)!.text()
  all.delete(path)
  return { name: nameOf(path).slice(0, -CANVAS.length), text, with: all }
}

/** What a title's file is called, whatever its capitals: how a path is matched with a note. */
const stemOf = (title: string): string => fileName(title).slice(0, -EXTENSION.length).toLowerCase()

/** A canvas brought in as a note: its document, its files' bytes, and what could not be kept, in words. */
export async function readCanvas(brought: Brought, store: Pick<LibraryStore, 'list'>): Promise<{ doc: Doc; assets: Map<string, Blob>; left: string[] }> {
  const data = readJsonCanvas(brought.text)
  const paths = canvasPaths(data)
  const byPath = new Map([...brought.with].map(([path, blob]) => [path.toLowerCase(), blob]))
  // A file chosen beside the canvas has no folder: its own name is enough.
  const byName = new Map([...brought.with].map(([path, blob]) => [nameOf(path).toLowerCase(), blob]))
  const library = paths.some((path) => endingOf(path) === 'md') ? await store.list() : undefined
  const notes = new Map((library?.notes ?? []).filter((note) => !hidden(library!, note)).map((note) => [stemOf(note.title), note]))
  const kept = new AssetStore()
  const shown = new Map<string, Shown>()
  const refused: string[] = []
  for (const path of paths) {
    const name = nameOf(path)
    const note = endingOf(path) === 'md' ? notes.get(stemOf(name.slice(0, -3))) : undefined
    const file = byPath.get(path.toLowerCase()) ?? byName.get(name.toLowerCase())
    if (note) shown.set(path, { kind: 'note', id: note.id, title: note.title })
    else if (file && endingOf(path) === 'md') shown.set(path, { kind: 'words', markdown: await file.text() })
    else if (file) {
      try {
        const { hash, meta } = await kept.addFile(new Blob([file], { type: TYPES[endingOf(path)] ?? 'application/octet-stream' }))
        shown.set(path, { kind: 'asset', hash, meta, name })
      } catch (error) {
        refused.push(`${name} (${error instanceof Error ? error.message : String(error)})`)
      }
    }
  }
  const { doc, left } = docFromCanvas(data, { title: brought.name.trim() === '' ? 'Canvas' : brought.name.trim(), shown })
  const assets = new Map(Object.keys(doc.asset).flatMap((hash) => (kept.blob(hash) ? [[hash, kept.blob(hash)!] as const] : [])))
  return { doc, assets, left: [...left, ...refused] }
}

/** A canvas as a file to save: its name, its bytes, and what the format has no place for. */
export async function canvasFile(doc: Doc, assets: Pick<AssetStore, 'blob'>, store: Pick<LibraryStore, 'list' | 'open'>): Promise<{ name: string; bytes: Blob; left: string[] }> {
  const stem = fileName(doc.title).slice(0, -EXTENSION.length)
  const library = await store.list()
  const out = writeJsonCanvas(doc, (id) => library.notes.find((note) => note.id === id)?.title)
  if (out.assets.length === 0 && out.notes.length === 0) return { name: `${stem}${CANVAS}`, bytes: new Blob([out.text], { type: 'application/json' }), left: out.left }
  const files = new Map<string, Uint8Array | string>([[`${stem}${CANVAS}`, out.text]])
  const left = [...out.left]
  const put = async (path: string, blob: Blob | undefined): Promise<void> => {
    if (blob) files.set(path, new Uint8Array(await blob.arrayBuffer()))
    else left.push(`${path}, whose bytes are not in the note`)
  }
  for (const { path, hash } of out.assets) await put(path, assets.blob(hash))
  for (const { path, id } of out.notes) {
    const entry = library.notes.find((note) => note.id === id)
    if (!entry || hidden(library, entry)) {
      left.push(`the words of ${path}, a note that is not here`)
      continue
    }
    const note = await store.open(id)
    const words = toMarkdown(note.doc, { title: false })
    files.set(path, words.markdown)
    for (const [picture, hash] of Object.entries(words.files)) await put(picture, note.assets.get(hash))
  }
  return { name: `${stem}.zip`, bytes: new Blob([zipCanvas(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), left }
}

/** What a canvas opened or saved could not keep, as the person is told it; empty when it kept everything. */
export const leftOut = (left: readonly string[]): string => (left.length === 0 ? '' : `Not kept: ${left.join('; ')}.`)
