// Things put on a board from outside it: pictures and other files dropped, pasted or chosen, notes dragged from the
// library, and words pasted. Files are read and kept first (assets.ts), then placed in one undo step, the first where
// it was let go and each other to the right of the last, or where there is room near there. A flowchart takes pictures;
// a canvas takes any file, each a card: a picture as itself, a PDF and a video to be read in their card, anything else
// by its name.
import { apply, CARD, cardTextOps, embedOp, FILE_CARD, idTaken, newCardOps, newId, NOTE_CARD, roomNear, type Box, type Doc, type Id, type Op, type Point } from '@shellnote/core'
import { PDF_TYPE, PICTURE_TYPES, VIDEO_TYPES, type NewPicture } from '../assets.js'
import { pictureSize } from '../pictures.js'
import type { EditorStore } from '../store.js'
import { boardScreen } from './active.js'
import { onDots } from './hand.js'

/** What a note dragged from the library's list or a tab carries: its id. */
export const NOTE_DRAG = 'application/x-shellnote-note'

/** How a thing is put at a point: its middle there; `free`, off the dots; `near`, in the nearest room to it. */
export interface Spot {
  point: Point
  free?: boolean
  near?: boolean
}

/** The room a picture is shrunk to fit when it is put on a board: as on a page 160 mm wide and 240 mm tall. */
const PICTURE_ROOM = { w: 16000, h: 24000 }

/** The room between two things put on a board together, side by side. */
const BETWEEN = 1000

/** The box a new thing takes: at its spot, or, put there with others, to the right of the last of them, their tops level. */
function boxAt(doc: Doc, page: Id, spot: Spot, size: { w: number; h: number }, last?: Box): Box {
  const box = last
    ? roomNear(doc, page, size, { x: last.x + last.w + BETWEEN + size.w / 2, y: last.y + size.h / 2 })
    : spot.near
      ? roomNear(doc, page, size, spot.point)
      : { x: Math.round(spot.point.x - size.w / 2), y: Math.round(spot.point.y - size.h / 2), ...size }
  return spot.free ? box : onDots(box)
}

/** Whether a board takes a file: a canvas any, a flowchart pictures. */
export const takesFile = (doc: Doc, file: Blob): boolean => doc.canvas === true || PICTURE_TYPES.includes(file.type)

/** The operations that put kept files on a board, each a picture or a card, and the ids of what they make. */
export function fileOps(doc: Doc, page: Id, files: readonly { kept: NewPicture; name: string }[], spot: Spot): { ops: Op[]; ids: Id[] } {
  const ops: Op[] = []
  const ids: Id[] = []
  let now = doc
  let last: Box | undefined
  for (const { kept, name } of files) {
    const { hash, meta } = kept
    const id = newId((one) => idTaken(now, one))
    const step: Op[] = now.asset[hash] === undefined ? [{ op: 'asset', hash, meta }] : []
    if (PICTURE_TYPES.includes(meta.mime)) {
      last = boxAt(now, page, spot, pictureSize(meta, PICTURE_ROOM), last)
      step.push({ op: 'add', block: { id, r: 0, type: 'image', page, ...last, asset: hash } })
    } else {
      const read = meta.mime === PDF_TYPE ? NOTE_CARD : VIDEO_TYPES.includes(meta.mime) ? { w: 10000, h: 5700 } : FILE_CARD
      last = boxAt(now, page, spot, read, last)
      step.push(embedOp(page, last, id, { asset: hash }, name))
    }
    now = apply(now, step).doc
    ops.push(...step)
    ids.push(id)
  }
  return { ops, ids }
}

/** Put files on a board and choose them. Those that cannot be kept are told to the person, with why; the rest go in. */
export async function putFiles(store: EditorStore, page: Id, files: readonly File[], spot: Spot): Promise<Id[]> {
  const kept: { kept: NewPicture; name: string }[] = []
  const refused: string[] = []
  for (const file of files) {
    try {
      if (!takesFile(store.doc, file)) throw new Error('A flowchart takes pictures: PNG, JPEG, GIF, WebP and AVIF. Any other file goes on a canvas.')
      kept.push({ kept: await store.assets.addFile(file), name: file.name })
    } catch (error) {
      refused.push(`${file.name || 'A file'}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  let ids: Id[] = []
  // The board may have gone while the files were read.
  if (kept.length > 0 && store.doc.page[page]) {
    const made = fileOps(store.doc, page, kept, spot)
    store.apply(made.ops, { origin: 'pictures' })
    ids = made.ids
    store.select({ blocks: ids }, 'objects')
  }
  if (refused.length > 0) window.alert(refused.join('\n'))
  return ids
}

/** Put a note of the library on a canvas: a card that shows it. */
export function putNote(store: EditorStore, page: Id, note: { id: Id; title: string }, spot: Spot): Id | undefined {
  if (note.id === store.doc.id) return undefined
  const id = newId((one) => idTaken(store.doc, one))
  store.apply([embedOp(page, boxAt(store.doc, page, spot, NOTE_CARD), id, { note: note.id }, note.title)])
  store.select({ blocks: [id] }, 'objects')
  return id
}

/** Words pasted on the bare canvas: a card of them, read as Markdown, as words written there are. */
export function putWords(store: EditorStore, page: Id, words: string, spot: Spot): Id | undefined {
  if (words.trim() === '') return undefined
  const taken = new Set<Id>()
  const fresh = (): Id => {
    const id = newId((one) => taken.has(one) || idTaken(store.doc, one))
    taken.add(id)
    return id
  }
  const id = fresh()
  const box = boxAt(store.doc, page, { ...spot, near: true }, CARD)
  store.apply([newCardOps(page, box, id, id)[0]!, ...cardTextOps(id, words, fresh)])
  store.select({ blocks: store.doc.block.get(id)?.type === 'frame' ? [...(store.doc.block.get(id) as { kids: Id[] }).kids] : [] }, 'objects')
  return id
}

/** Open the person's files to choose some for a board, of some types or any. In answer to a press or a key only, as browsers ask. */
export function chooseFiles(store: EditorStore, page: Id, spot: Spot, types: readonly string[] = []): void {
  const input = document.createElement('input')
  Object.assign(input, { type: 'file', multiple: true, hidden: true, accept: types.join(',') })
  const gone = (): void => input.remove()
  input.addEventListener('change', () => {
    void putFiles(store, page, Array.from(input.files ?? []), spot)
    gone()
  })
  input.addEventListener('cancel', gone)
  document.body.append(input)
  input.click()
}

/** Open the person's files to choose pictures for the board on the screen, put near the middle of its view. */
export function choosePictures(store: EditorStore): void {
  const page = store.doc.pages[0]
  if (page) chooseFiles(store, page, { point: boardScreen()?.middle() ?? { x: 0, y: 0 }, near: true }, PICTURE_TYPES)
}

/** Give a card's file back to the person, saved where the browser saves what it downloads. */
export function saveCopy(store: EditorStore, asset: string, name: string): void {
  const bytes = store.assets.blob(asset)
  if (!bytes) return window.alert('This file is not in the note.')
  const url = URL.createObjectURL(bytes)
  const link = document.createElement('a')
  link.href = url
  // A name is a file's own: nothing in it says where it goes.
  link.download = name.replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, '_') || 'file'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
