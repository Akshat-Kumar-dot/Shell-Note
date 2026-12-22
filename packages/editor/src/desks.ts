// Each open note's desk, the element its pages scroll in, found by the note's store: with two notes side by side there
// are two desks, and what works on one note (the AI's button, a video's place, a page to go to) looks in its own.
import type { Id } from '@shellnote/core'
import { px } from './geometry.js'
import type { EditorStore } from './store.js'

const desks = new WeakMap<EditorStore, HTMLElement>()

/** A note's desk is drawn: it is found by the store from now on. Returns the function that lets it go. */
export function keepDesk(store: EditorStore, desk: HTMLElement): () => void {
  desks.set(store, desk)
  return () => {
    if (desks.get(store) === desk) desks.delete(store)
  }
}

/** The desk a note is drawn in; with no store, or one not drawn, the first desk on screen. */
export function deskOf(store: EditorStore | undefined): HTMLElement | null {
  const own = store === undefined ? undefined : desks.get(store)
  if (own?.isConnected) return own
  return typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.nw-desk')
}

/**
 * Whether an event came from inside the element that handles it. React also hands up what happens in a menu drawn over the
 * whole window for something inside that element, and a press there is no press on the note.
 */
export function landed({ currentTarget, target }: { currentTarget: EventTarget; target: EventTarget }): boolean {
  return !(target instanceof Node && target.isConnected && currentTarget instanceof Node && !currentTarget.contains(target))
}

/**
 * Move a note's desk to where what holds a block begins on its page, `clear` pixels under the desk's top, so that a page
 * too far off to be drawn is. True when it moved there; false when the block, or its page, has no place on the desk.
 */
export function toBlock(store: EditorStore, block: Id, clear = 0): boolean {
  const desk = deskOf(store)
  const { doc } = store
  const found = doc.block.get(block)
  const holder = found && 'parent' in found ? doc.block.get(found.parent) : found
  if (!desk || !holder || !('page' in holder)) return false
  const slot = desk.querySelector(`.nw-page-slot[data-index="${doc.pages.indexOf(holder.page)}"]`)?.getBoundingClientRect()
  if (!slot) return false
  const zoom = Number(desk.querySelector<HTMLElement>('.nw-stage')?.style.getPropertyValue('--nw-zoom')) || 1
  const down = 'y' in holder ? px(holder.y, zoom) : 0
  desk.scrollTop += slot.top + Math.min(down, slot.height) - (desk.getBoundingClientRect().top + clear)
  return true
}
