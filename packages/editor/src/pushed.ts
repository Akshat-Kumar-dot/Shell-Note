// A text that runs on through a note's pages, in a browser that cannot put its lines in rows by itself (Safari and
// Firefox, for now; running.ts). There the text is one column from page to page, and each of its blocks that would lie
// across a page's foot is pushed down whole to the top of the next page, a heading with what follows it, by a spacer
// above it. A block taller than a page runs on across.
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
  const blocks: Drawn[] = []
  let above: Element | undefined
  let spaced = false
  for (const child of root.children) {
    if (child.classList.contains(SPACER)) {
      spaced = true
      continue
    }
    const id = (child as HTMLElement).dataset.id ?? child.querySelector<HTMLElement>('[data-id]')?.dataset.id
    const rect = child.getBoundingClientRect()
    if (id === undefined || rect.height === 0) continue
    const gap = !above ? 0 : spaced ? Math.max(margin(above, 'marginBottom'), margin(child, 'marginTop')) : (rect.top - above.getBoundingClientRect().bottom) * rows.per
    blocks.push({ id, tall: rect.height * rows.per, gap, heading: /^H[1-3]$/u.test(child.tagName) || /^h[1-3]$/u.test((child as HTMLElement).dataset.role ?? '') })
    above = child
    spaced = false
  }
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
      const sides = i === 0 ? 0 : sidesOf(root, blocks[i - 1]!.id, blocks[i]!.id)
      out.set(blocks[i]!.id, Math.max(0, Math.round(next - foot - sides)))
      foot = next + height
    } else foot = top + height
    i = to + 1
  }
  return out
}

function sidesOf(root: Element, before: Id, after: Id): number {
  const child = (id: Id): Element | undefined => {
    let at = root.querySelector(`[data-id="${CSS.escape(id)}"]`)
    while (at && at.parentElement !== root) at = at.parentElement
    return at ?? undefined
  }
  const [one, two] = [child(before), child(after)]
  return one && two ? margin(one, 'marginBottom') + margin(two, 'marginTop') : 0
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
