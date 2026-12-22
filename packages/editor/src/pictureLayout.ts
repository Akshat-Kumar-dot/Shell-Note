// How a picture lies, chosen as in Word: a small button in a chosen picture's corner, drawn as the picture lies now, opens
// five ways to lay it (PictureLayoutMenu.tsx; core's note/pictureLayout.ts makes the changes). And a picture that lies
// behind the text, found under the words over it, for the Select tool.
import { idTaken, layoutOps, newId, sizedPage, type Doc, type Id, type Op, type OnPage, type PictureLayout } from '@shellnote/core'
import { unitsPerPx } from './geometry.js'
import { chooseObject } from './objectDrag.js'
import { drawnLay, sheetAt } from './running.js'
import type { EditorStore } from './store.js'
import { Shared } from './video/state.js'

export const LAYOUT_NAMES: Record<PictureLayout, string> = {
  text: 'In the text',
  left: 'Text on its right',
  right: 'Text on its left',
  behind: 'Behind the text',
  front: 'In front of the text',
}

/** Each way drawn 28 by 20: the lines of words, and the picture. */
export const LAYOUT_DRAWINGS: Record<PictureLayout, { lines: string; picture: [x: number, y: number, width: number, height: number] }> = {
  text: { lines: 'M2 2h24M2 18h24', picture: [8, 5, 12, 10] },
  left: { lines: 'M2 2h24M16 7.3h10M16 12.7h10M2 18h24', picture: [2, 5, 11, 10] },
  right: { lines: 'M2 2h24M2 7.3h10M2 12.7h10M2 18h24', picture: [15, 5, 11, 10] },
  behind: { lines: 'M2 2h24M2 7.3h24M2 12.7h24M2 18h24', picture: [7, 4, 14, 12] },
  front: { lines: 'M2 2h24M2 7.3h24M2 12.7h24M2 18h24', picture: [7, 4, 14, 12] },
}

const SVG = 'http://www.w3.org/2000/svg'

/** A way's little drawing, for the button of a picture in a text, whose view is not React's (frame/pictureView.ts). */
export function layoutDrawing(layout: PictureLayout): SVGSVGElement {
  const { lines, picture } = LAYOUT_DRAWINGS[layout]
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 28 20')
  svg.setAttribute('class', 'nw-layout-drawing')
  svg.setAttribute('data-layout', layout)
  svg.setAttribute('aria-hidden', 'true')
  const words = document.createElementNS(SVG, 'path')
  words.setAttribute('d', lines)
  const box = document.createElementNS(SVG, 'rect')
  ;(['x', 'y', 'width', 'height'] as const).forEach((name, i) => box.setAttribute(name, String(picture[i])))
  // Behind the words, the picture is drawn first; else over them.
  svg.append(...(layout === 'behind' ? [box, words] : [words, box]))
  return svg
}

/** The picture whose ways are open, and the button that opened them. */
export const layoutOpen = new Shared<{ store: EditorStore; id: Id; button: HTMLElement } | undefined>(undefined)

/** A press on a picture's layout button: its ways open under it, or close when they are open. */
export function openLayout(store: EditorStore, id: Id, button: HTMLElement): void {
  const now = layoutOpen.value
  layoutOpen.set(now?.id === id && now.store === store ? undefined : { store, id, button })
}

/** Where a picture in a text is drawn on its page, in the page's units; undefined when it is not on the screen. */
function drawnOnPage(doc: Doc, id: Id): OnPage | undefined {
  const picture = document.querySelector(`.nw-page .ProseMirror [data-id="${CSS.escape(id)}"] > .nw-image-pic`)
  const box = picture?.getBoundingClientRect()
  const sheet = picture && box ? sheetAt(picture, box.top + 1) : null
  const page = sizedPage(doc.page[sheet?.dataset.page ?? ''])
  if (!box || box.width === 0 || !sheet || !page) return undefined
  const paper = sheet.getBoundingClientRect()
  const per = unitsPerPx(doc, page, sheet)
  return { page: page.id, x: Math.round((box.left - paper.left) * per), y: Math.round((box.top - paper.top) * per), w: Math.round(box.width * per), h: Math.round(box.height * per) }
}

function change(store: EditorStore, id: Id, ops: Op[]): void {
  if (ops.length === 0) return
  try {
    store.apply(ops, { origin: 'picture-layout' })
    chooseObject(store, id)
  } catch (error) {
    console.warn('shellnote: the picture could not be laid so', error)
  }
}

/** Lay a picture so, as one undo step; it stays chosen. */
export function layPicture(store: EditorStore, id: Id, layout: PictureLayout): void {
  const { doc } = store
  change(store, id, layoutOps(doc, id, layout, drawnLay(doc), () => newId((candidate) => idTaken(doc, candidate)), drawnOnPage(doc, id)))
}

/** On an endless sheet: a picture on the page stays in its place, or moves with the words it lies by. */
export function keepInPlace(store: EditorStore, id: Id, fixed: boolean): void {
  const picture = store.doc.block.get(id)
  if (picture?.type !== 'image' || !('page' in picture) || (picture.fixed === true) === fixed) return
  change(store, id, [{ op: 'update', id, set: { fixed: fixed ? true : null } }])
}

/** The box of the picture drawn behind the text at a point on the screen, whatever words lie over it there. */
export function behindAt(x: number, y: number): HTMLElement | undefined {
  for (const element of document.elementsFromPoint(x, y)) {
    const box = element.closest<HTMLElement>('.nw-box[data-behind]')
    if (box) return box
  }
  return undefined
}

/** A press on words over a chosen picture that lies behind them, handed on to the picture: a drag moves it. */
export function pressBehind(picture: HTMLElement, down: PointerEvent): void {
  const { button, buttons, clientX, clientY, pointerId, pointerType, isPrimary } = down
  picture.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button, buttons, clientX, clientY, pointerId, pointerType, isPrimary }))
}
