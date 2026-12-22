// The words found, where the note draws them: lit with the browser's own highlights, which leave the page's elements as
// they are, and brought into sight one after another.
import { findWords, type Doc, type FindOptions, type FoundWords, type Id } from '@shellnote/core'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { boardScreen } from '../board/active.js'
import { deskOf } from '../desks.js'
import { px } from '../geometry.js'
import type { EditorStore } from '../store.js'

/** The highlights' names in theme.css. */
const ALL = 'nw-found'
const NOW = 'nw-found-now'
/** Between a place found and the desk's edge, at least, in pixels: the bar is at the top. */
const CLEAR = 72

/** The element that draws a part of a block; none while it is not drawn, or drawn too small to read. */
function drawnPart(desk: HTMLElement, doc: Doc, { block, part }: FoundWords): Element | undefined {
  const id = CSS.escape(block)
  if (part.in === 'link') {
    const node = doc.block.get(block)
    const to = node?.type === 'node' ? node.to?.[part.at]?.node : undefined
    return (to && desk.querySelector(`.nw-link[data-from="${id}"][data-to="${CSS.escape(to)}"] text`)) || undefined
  }
  if (doc.block.get(block)?.type === 'node') {
    return desk.querySelector(`.nw-step-edit[data-for="${id}"] .ProseMirror`) ?? desk.querySelector(`.nw-step[data-id="${id}"] .nw-step-words > span`) ?? undefined
  }
  const element = desk.querySelector(`[data-id="${id}"]`)
  if (!element || part.in === 'md') return element ?? undefined
  if (part.in === 'caption') return element.querySelector('.nw-caption .ProseMirror') ?? element.querySelector('.nw-caption') ?? undefined
  return element.querySelectorAll('tr')[part.row]?.children[part.col]
}

/** A drawn part's words, each piece with the text node it is in; a formula is one sign no word holds. */
function wordsOf(element: Element): { text: string; pieces: { node: Text; at: number }[] } {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest('.nw-math-inline') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  })
  let text = ''
  const pieces: { node: Text; at: number }[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      pieces.push({ node, at: text.length })
      text += node.data
    } else if ((node as Element).classList.contains('nw-math-inline')) text += '\ufffc'
  }
  return { text, pieces }
}

function rangeOf(pieces: readonly { node: Text; at: number }[], start: number, end: number): Range | undefined {
  const from = pieces.findLast((piece) => piece.at <= start)
  const to = pieces.findLast((piece) => piece.at < end)
  if (!from || !to) return undefined
  const range = document.createRange()
  range.setStart(from.node, Math.min(start - from.at, from.node.data.length))
  range.setEnd(to.node, Math.min(end - to.at, to.node.data.length))
  return range
}

/**
 * Where each place found is drawn, as many as are drawn now. The words of a part are looked in again as the page has
 * them: the places come in the same order there, a formula counting for nothing in both.
 */
export function rangesOf(store: EditorStore, found: readonly FoundWords[], words: string, options: FindOptions): Map<number, Range> {
  const out = new Map<number, Range>()
  const desk = deskOf(store)
  if (!desk) return out
  for (let i = 0; i < found.length; ) {
    const first = found[i]!
    let next = i + 1
    while (next < found.length && found[next]!.block === first.block && found[next]!.part === first.part) next++
    const element = drawnPart(desk, store.doc, first)
    if (element) {
      const { text, pieces } = wordsOf(element)
      const here = findWords(text, words, options)
      // Fewer or more there than in the note: the page is a moment behind, and is looked at again when it is drawn.
      if (here.length === next - i) {
        here.forEach(([start, end], k) => {
          const range = rangeOf(pieces, start, end)
          if (range) out.set(i + k, range)
        })
      }
    }
    i = next
  }
  return out
}

/** Light the places found, the one the bar is at more strongly; none, all put out. */
export function light(ranges?: ReadonlyMap<number, Range>, at?: number): void {
  if (typeof Highlight === 'undefined' || typeof CSS === 'undefined' || !CSS.highlights) return
  const now = at === undefined ? undefined : ranges?.get(at)
  const others = ranges ? [...ranges].filter(([i]) => i !== at).map(([, range]) => range) : []
  if (others.length > 0) CSS.highlights.set(ALL, new Highlight(...others))
  else CSS.highlights.delete(ALL)
  if (now) CSS.highlights.set(NOW, new Highlight(now))
  else CSS.highlights.delete(NOW)
}

/** The free block on a page that holds a block: itself, or the text it is in. */
function holderOf(doc: Doc, id: Id): Id {
  const block = doc.block.get(id)
  return block && 'parent' in block ? block.parent : id
}

/**
 * Bring a place found into sight, moving the note no more than it takes. Where it is not drawn yet, what holds it is
 * brought there first: false then, and it is asked again once that is drawn.
 */
export function bring(store: EditorStore, { block }: FoundWords, range: Range | undefined): boolean {
  const desk = deskOf(store)
  if (!desk) return true
  const { doc } = store
  const board = doc.kind === 'board'
  const view = desk.getBoundingClientRect()
  if (range) {
    const at = range.getBoundingClientRect()
    const inside = at.top >= view.top + CLEAR && at.bottom <= view.bottom - CLEAR / 2 && at.left >= view.left && at.right <= view.right
    if (inside) return true
    if (board) boardScreen()?.show(block)
    else {
      desk.scrollTop += (at.top + at.bottom) / 2 - (view.top + view.bottom) / 2
      if (at.left < view.left || at.right > view.right) desk.scrollLeft += (at.left + at.right) / 2 - (view.left + view.right) / 2
    }
    return true
  }
  if (board) {
    boardScreen()?.show(block, true)
    return false
  }
  const holder = doc.block.get(holderOf(doc, block))
  if (!holder || !('page' in holder)) return true
  const slot = desk.querySelector(`.nw-page-slot[data-index="${doc.pages.indexOf(holder.page)}"]`)?.getBoundingClientRect()
  if (!slot) return true
  const zoom = Number(desk.querySelector<HTMLElement>('.nw-stage')?.style.getPropertyValue('--nw-zoom')) || 1
  const down = 'y' in holder ? px(holder.y, zoom) : 0
  desk.scrollTop += slot.top + Math.min(down, slot.height) - (view.top + CLEAR)
  return false
}

/** Leave the note at a place found: its words selected where they can be typed over, else what holds them chosen. */
export function leaveAt(store: EditorStore, found: FoundWords, range: Range | undefined): void {
  const holder = range?.startContainer.parentElement?.closest('.ProseMirror') as (Element & { editor?: Editor }) | null | undefined
  const editor = holder?.editor
  if (range && editor && editor.isEditable) {
    const { view } = editor
    const from = view.posAtDOM(range.startContainer, range.startOffset)
    const to = view.posAtDOM(range.endContainer, range.endOffset)
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)))
    view.focus()
    return
  }
  if (store.doc.block.has(found.block)) store.select({ blocks: [found.block] }, 'objects')
}
