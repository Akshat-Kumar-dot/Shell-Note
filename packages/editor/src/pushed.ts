// A text that runs on through a note's pages, in a browser that cannot put its lines in rows by itself (Safari and
// Firefox, for now; running.ts). There the text is one column from page to page, and each of its blocks that would lie
// across a page's foot is pushed down whole to the top of the next page, a heading with what follows it, by a spacer
// above it. A block taller than a page runs on across. A picture at one side of the text goes with the words beside it,
// as one block.
import type { Doc, Frame, Id } from '@shellnote/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { rowsIn } from './running.js'

/** Whether the browser puts a text in rows by itself. */
export const ownRows = (): boolean => typeof CSS === 'undefined' || typeof CSS.supports !== 'function' || (CSS.supports('column-height', '100px') && CSS.supports('column-wrap', 'wrap'))

/** What a text's element says of its rows (theme.css, `data-run`): nothing for a text that stays on its page. */
export const runMark = (run: boolean): '' | 'pushed' | undefined => (!run ? undefined : ownRows() ? '' : 'pushed')

const SPACER = 'nw-push'

/** A block as it is drawn: its own height, and the room between it and the one above with no spacer there, in units. */
interface Drawn {
  id: Id
  tall: number
  gap: number
  heading: boolean
  /** The room a spacer put above it finds below what is above, and leaves above it. */
  sides: () => number
}

/** The room above and below a block, in pixels as laid out: 96 to the inch, 2540 units. */
const margin = (element: Element, side: 'marginTop' | 'marginBottom'): number => ((Number.parseFloat(getComputedStyle(element)[side]) || 0) * 2540) / 96

/**
 * How tall a spacer goes above which blocks of a text, by id, so that none lies across a page's foot: in units. The
 * spacers there now are taken off first. None for a text that is not in rows, or that the browser puts in rows itself.
 */
export function pushesIn(doc: Doc, frame: Frame, element: HTMLElement): Map<Id, number> {
  const out = new Map<Id, number>()
  if (element.dataset.run !== 'pushed') return out
  const rows = rowsIn(doc, frame, element)
  if (!rows) return out
  const root = element.querySelector('.ProseMirror') ?? element
  const blocks = [...root.children].some((child) => child.matches('.nw-image[data-wrap]')) ? withSides(element, root, rows.per) : stacked(root, rows.per)
  const { pitch, tall } = { pitch: rows.pitch * rows.per, tall: rows.tall * rows.per }
  let foot = Math.max(0, rows.start * rows.per)
  for (let i = 0; i < blocks.length; ) {
    // A heading goes with what follows it, when the two fit on a page together.
    let to = i
    while (blocks[to]!.heading && to + 1 < blocks.length) to++
    let height = 0
    for (let k = i; k <= to; k++) height += blocks[k]!.tall + (k > i ? blocks[k]!.gap : 0)
    if (height > tall) {
      to = i
      height = blocks[i]!.tall
    }
    const top = foot + blocks[i]!.gap
    const row = Math.floor((top + 5) / pitch)
    const ends = row * pitch + tall
    const inGap = top > ends - 5
    const across = top + height > ends + 5 && top > row * pitch + 5 && height <= tall
    if (inGap || across) {
      const next = (row + 1) * pitch
      // Between two spacers' sides the room below the one block and above the other both stay.
      out.set(blocks[i]!.id, Math.max(0, Math.round(next - foot - (i === 0 ? 0 : blocks[i]!.sides()))))
      foot = next + height
    } else foot = top + height
    i = to + 1
  }
  return out
}

const isHeading = (child: Element): boolean => /^H[1-3]$/u.test(child.tagName) || /^h[1-3]$/u.test((child as HTMLElement).dataset.role ?? '')
const idOf = (child: Element): Id | undefined => (child as HTMLElement).dataset.id ?? child.querySelector<HTMLElement>('[data-id]')?.dataset.id

/** A text's blocks one below another, as drawn. */
function stacked(root: Element, per: number): Drawn[] {
  const blocks: Drawn[] = []
  let above: Element | undefined
  let spaced = false
  for (const child of root.children) {
    if (child.classList.contains(SPACER)) {
      spaced = true
      continue
    }
    const id = idOf(child)
    const rect = child.getBoundingClientRect()
    if (id === undefined || rect.height === 0) continue
    const before = above
    const gap = !before ? 0 : spaced ? Math.max(margin(before, 'marginBottom'), margin(child, 'marginTop')) : (rect.top - before.getBoundingClientRect().bottom) * per
    blocks.push({ id, tall: rect.height * per, gap, heading: isHeading(child), sides: () => (before ? margin(before, 'marginBottom') + margin(child, 'marginTop') : 0) })
    above = child
    spaced = false
  }
  return blocks
}

/**
 * A text's blocks as drawn where pictures stand at its sides: each picture and the blocks beside it as one, whose words
 * are never parted from it. They are measured with the spacers there now out of the way, for a spacer beside a picture
 * says nothing of the room there was.
 */
function withSides(element: HTMLElement, root: Element, per: number): Drawn[] {
  element.dataset.bare = ''
  try {
    const blocks: Drawn[] = []
    /** The last of them, in pixels; whether a picture is in it; and where the next spacer would begin below it. */
    let last: { top: number; bottom: number; side: boolean; below: number } | undefined
    for (const child of root.children) {
      const id = child.classList.contains(SPACER) ? undefined : idOf(child)
      const rect = child.getBoundingClientRect()
      if (id === undefined || rect.height === 0) continue
      const side = child.matches('.nw-image[data-wrap]')
      const [above, below] = [margin(child, 'marginTop') / per, rect.bottom + margin(child, 'marginBottom') / per]
      const block = blocks.at(-1)
      if (last?.side && block && rect.top < last.bottom - 0.5) {
        // What the words beside a picture, or a second picture, add to the block they are one with.
        const { top, sides } = { top: Math.min(last.top, rect.top), sides: block.sides() }
        const raised = last.top - top
        last = { top, bottom: Math.max(last.bottom, rect.bottom), side: true, below: Math.max(last.below, below) }
        const [tall, room] = [(last.bottom - last.top) * per, Math.max(0, sides - raised * per)]
        Object.assign(block, { tall, gap: block.gap - (blocks.length > 1 ? raised * per : 0), heading: !side && isHeading(child), sides: () => room })
        continue
      }
      const room = last ? (last.below - last.bottom + above) * per : 0
      blocks.push({ id, tall: rect.height * per, gap: last ? (rect.top - last.bottom) * per : 0, heading: isHeading(child), sides: () => room })
      last = { top: rect.top, bottom: rect.bottom, side, below }
    }
    return blocks
  } finally {
    delete element.dataset.bare
  }
}

function spacer(height: number): HTMLElement {
  const element = document.createElement('div')
  element.className = SPACER
  element.style.height = `${height / 100}mm`
  element.setAttribute('aria-hidden', 'true')
  return element
}

/** A text drawn with no editor pushed over its pages' feet: as it is drawn, and again once its pictures are shown. */
export function pushDrawn(doc: Doc, frame: Frame, element: HTMLElement): void {
  for (const old of element.querySelectorAll(`:scope > .${SPACER}`)) old.remove()
  for (const [id, height] of pushesIn(doc, frame, element)) element.querySelector(`:scope > [data-id="${CSS.escape(id)}"]`)?.before(spacer(height))
}

const PUSHED = new PluginKey<ReadonlyMap<Id, number>>('shellnotePushed')

const sameHeights = (a: ReadonlyMap<Id, number>, b: ReadonlyMap<Id, number>): boolean => a.size === b.size && [...a].every(([id, height]) => Math.abs((b.get(id) ?? -100) - height) < 3)

/** Pushes an editor's text over its pages' feet, as it is typed in: `heights` works out where (pushesIn). */
export function pushedRows(heights: () => ReadonlyMap<Id, number>, outside: string): Plugin {
  return new Plugin<ReadonlyMap<Id, number>>({
    key: PUSHED,
    state: { init: () => new Map(), apply: (tr, now) => (tr.getMeta(PUSHED) as ReadonlyMap<Id, number> | undefined) ?? now },
    props: {
      decorations(state) {
        const now = PUSHED.getState(state)
        if (!now || now.size === 0) return DecorationSet.empty
        const out: Decoration[] = []
        state.doc.forEach((node, pos) => {
          const height = now.get(node.attrs.id as Id)
          if (height !== undefined) out.push(Decoration.widget(pos, () => spacer(height), { side: -2, key: `push:${height}`, ignoreSelection: true }))
        })
        return DecorationSet.create(state.doc, out)
      },
    },
    view: (view: EditorView) => {
      let waiting = false
      let gone = false
      const set = (): void => {
        waiting = false
        if (gone || view.isDestroyed || view.composing) return
        const next = heights()
        if (sameHeights(PUSHED.getState(view.state) ?? new Map(), next)) return
        view.dispatch(view.state.tr.setMeta(PUSHED, next).setMeta(outside, true).setMeta('addToHistory', false))
      }
      const soon = (): void => {
        if (waiting) return
        waiting = true
        queueMicrotask(set)
      }
      // Its size changes as it is typed in, as a picture loads, and as it begins to run on or its pages lie elsewhere.
      const resized = new ResizeObserver(set)
      const look = new MutationObserver(soon)
      const host = view.dom.parentElement
      resized.observe(view.dom)
      if (host) look.observe(host, { attributes: true, attributeFilter: ['data-run', 'style'] })
      soon()
      return {
        update: soon,
        destroy() {
          gone = true
          resized.disconnect()
          look.disconnect()
        },
      }
    },
  })
}
