// A picture in a frame's text, as Word shows one: as wide as it was made, on a line of its own or at one side with the
// words beside it (file format version 10), its caption typed under it. Chosen, it has a handle at each corner: a drag
// makes it wider or narrower, its shape kept, shown at once and handed to the editor on release, one undo step.
import { MIN_PICTURE, SHARE_TOTAL, type Asset } from '@shellnote/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView, NodeView, ViewMutationRecord } from '@tiptap/pm/view'
import { CORNERS, type Corner } from '../drag.js'
import { inText } from '../geometry.js'
import { track } from './track.js'

/** The widest a picture with words beside it is dragged: past this too little room is left for them. */
const MOST_BESIDE = 800

/**
 * How wide a picture is once its corner was dragged `dx` across and `dy` down, all as shares of its text's width: by
 * whichever of the two makes more of the picture's shape (`ratio`, its width over its height). One on a line of its own
 * stands in the middle, so it grows on both sides at once.
 */
export function draggedWidth(share: number, corner: Corner, dx: number, dy: number, ratio: number, wrap: 'left' | 'right' | null): number {
  const across = dx * (corner.endsWith('e') ? 1 : -1) * (wrap === null ? 2 : 1)
  const down = dy * (corner.startsWith('s') ? 1 : -1) * ratio
  const by = Math.abs(across) >= Math.abs(down) ? across : down
  return Math.round(Math.min(wrap === null ? SHARE_TOTAL : MOST_BESIDE, Math.max(MIN_PICTURE, share + by)))
}

export class PictureView implements NodeView {
  readonly dom: HTMLElement
  readonly contentDOM: HTMLElement
  readonly #picture: HTMLElement
  #node: PMNode
  #shown: string | undefined
  readonly #view: EditorView
  readonly #getPos: () => number | undefined
  readonly #assets: { assetUrl: (hash: string) => string | undefined; asset: (hash: string) => Asset | undefined }

  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined, assets: { assetUrl: (hash: string) => string | undefined; asset: (hash: string) => Asset | undefined }) {
    this.#node = node
    this.#view = view
    this.#getPos = getPos
    this.#assets = assets
    this.dom = document.createElement('figure')
    this.dom.className = 'nw-image'
    this.#picture = document.createElement('div')
    this.#picture.className = 'nw-image-pic'
    this.#picture.contentEditable = 'false'
    this.contentDOM = document.createElement('figcaption')
    this.contentDOM.className = 'nw-caption'
    for (const corner of CORNERS) {
      const handle = document.createElement('span')
      handle.className = 'nw-handle'
      handle.dataset.corner = corner
      handle.setAttribute('aria-hidden', 'true')
      handle.addEventListener('pointerdown', (event) => this.#drag(event, handle, corner))
      this.#picture.append(handle)
    }
    this.dom.append(this.#picture, this.contentDOM)
    this.#draw()
  }

  update(node: PMNode): boolean {
    if (node.type !== this.#node.type) return false
    this.#node = node
    this.#draw()
    return true
  }

  /** Only the caption is the editor's: the picture, its size and its handles are this view's. */
  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target)
  }

  /** A press on a corner is the corner's. */
  stopEvent(event: Event): boolean {
    return event.target instanceof Element && event.target.closest('.nw-handle') !== null
  }

  #draw(): void {
    const { id, asset, alt, width, wrap } = this.#node.attrs as { id: string | null; asset: string; alt: string | null; width: number | null; wrap: 'left' | 'right' | null }
    if (id) this.dom.dataset.id = id
    else delete this.dom.dataset.id
    if (wrap) this.dom.dataset.wrap = wrap
    else delete this.dom.dataset.wrap
    this.#size(width, wrap)
    const url = this.#assets.assetUrl(asset)
    const shown = `${url ?? ''} ${alt ?? ''}`
    if (shown === this.#shown) return
    this.#shown = shown
    this.#picture.querySelector('img, .nw-image-missing')?.remove()
    if (url) {
      const picture = document.createElement('img')
      picture.src = url
      picture.alt = alt ?? ''
      picture.draggable = false
      this.#picture.prepend(picture)
    } else {
      const missing = document.createElement('span')
      missing.className = 'nw-image-missing'
      missing.textContent = alt ?? 'Picture'
      this.#picture.prepend(missing)
    }
  }

  #size(width: number | null, wrap: 'left' | 'right' | null): void {
    const size = inText({ width, wrap }, this.#assets.asset(this.#node.attrs.asset as string))
    this.dom.style.width = size.figure?.width ?? ''
    this.#picture.style.width = size.picture.width
    this.#picture.style.aspectRatio = size.picture.aspectRatio ?? ''
  }

  #drag(down: PointerEvent, handle: HTMLElement, corner: Corner): void {
    if (down.button !== 0 || !this.#view.editable) return
    down.preventDefault()
    const text = this.dom.parentElement?.getBoundingClientRect().width
    const box = this.#picture.getBoundingClientRect()
    if (!text || box.height === 0) return
    const { width: before, wrap } = this.#node.attrs as { width: number | null; wrap: 'left' | 'right' | null }
    const share = (px: number): number => (px / text) * SHARE_TOTAL
    let width: number | undefined
    track(
      handle,
      down,
      (event) => {
        width = draggedWidth(share(box.width), corner, share(event.clientX - down.clientX), share(event.clientY - down.clientY), box.width / box.height, wrap)
        this.#size(width, wrap)
      },
      (done) => {
        const pos = this.#getPos()
        if (!done || width === undefined || width === before || pos === undefined) return this.#draw()
        const tr = this.#view.state.tr.setNodeMarkup(pos, undefined, { ...this.#node.attrs, width })
        this.#view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)))
      },
    )
  }
}
