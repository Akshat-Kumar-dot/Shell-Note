// Where a note's words lie as the browser drew them, for the things fastened to them (core's tie/): each word on its
// line, each paragraph in its text, in 0.01 mm from the text box's top left corner. Asked for only where something is
// fastened or is put down; what is measured inside a paragraph is kept until the paragraph changes, so that typing in
// one costs only where the others lie now.
import { shownWords, wordsIn, type BlockSpan, type Doc, type Frame, type Id, type TextWords, type WordBox } from '@shellnote/core'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { blockLines, type Span } from './drawnLines.js'
import { frameEditors } from './frame/active.js'
import { editorOffset } from './frame/convert.js'

/** A CSS pixel, in 0.01 mm. */
const PX = 2540 / 96

/** What was measured inside a block, in CSS pixels from its own top left corner: its lines, and the words asked for. */
interface Inside {
  block: unknown
  w: number
  h: number
  lines: Span[]
  words?: WordBox[]
  letters: Map<number, { x: number; top: number; bottom: number } | undefined>
}
let inside = new WeakMap<HTMLElement, Inside>()

/** Fonts that arrive late change how wide words are, and nothing else says so: what was measured is let go. */
export function forgetWords(): void {
  inside = new WeakMap()
}

/** A block of a text as drawn: its element, its node in the editor and where that begins. */
interface Drawn {
  editor: Editor
  element: HTMLElement
  node: PMNode
  from: number
}

/** The words of `doc` where its editors draw them now. Made for one look: nothing drawn may change while it is used. */
export function drawnWords(doc: Doc): TextWords {
  /** Each text's box on the screen, and how many screen pixels a CSS pixel of it is. */
  const boxes = new Map<Id, { left: number; top: number; scale: number; holder: HTMLElement } | undefined>()
  const boxOf = (text: Id): { left: number; top: number; scale: number; holder: HTMLElement } | undefined => {
    if (!boxes.has(text)) {
      const holder = frameEditors.get(text)?.view.dom as HTMLElement | undefined
      const element = holder?.closest<HTMLElement>('.nw-frame')
      const box = element?.getBoundingClientRect()
      boxes.set(text, holder && element && box && box.width > 0 && element.offsetWidth > 0 ? { left: box.left, top: box.top, scale: box.width / element.offsetWidth, holder } : undefined)
    }
    return boxes.get(text)
  }
  /** Where each text's blocks begin in its editor: worked out once a text, as finding one means walking to it. */
  const starts = new Map<Id, number[]>()
  const elementAt = (frame: Frame, index: number): HTMLElement | undefined => {
    const holder = boxOf(frame.id)?.holder
    const id = frame.kids[index]
    if (!holder || id === undefined) return undefined
    const there = holder.children[index]
    if (there instanceof HTMLElement && there.dataset.id === id) return there
    return holder.querySelector<HTMLElement>(`:scope > [data-id="${CSS.escape(id)}"]`) ?? undefined
  }
  const frameOf = (id: Id): Frame | undefined => {
    const block = doc.block.get(id)
    const frame = block && 'parent' in block ? doc.block.get(block.parent) : undefined
    return frame?.type === 'frame' ? frame : undefined
  }
  const drawn = (id: Id): (Drawn & { frame: Frame }) | undefined => {
    const frame = frameOf(id)
    const editor = frame && frameEditors.get(frame.id)
    if (!frame || !editor) return undefined
    const index = frame.kids.indexOf(id)
    const element = elementAt(frame, index)
    const shown = editor.state.doc
    if (!element || index >= shown.childCount || shown.child(index).attrs.id !== id) return undefined
    let from = starts.get(frame.id)
    if (!from) {
      from = []
      let at = 0
      for (let i = 0; i < shown.childCount; i++) {
        from.push(at)
        at += shown.child(i).nodeSize
      }
      starts.set(frame.id, from)
    }
    return { frame, editor, element, node: shown.child(index), from: from[index]! }
  }

  /** What is known of the inside of a block, measured now unless it is as it was. */
  const insideOf = (id: Id, element: HTMLElement, scale: number): Inside => {
    const block = doc.block.get(id)
    const w = element.offsetWidth
    const h = element.offsetHeight
    const known = inside.get(element)
    if (known && known.block === block && known.w === w && known.h === h) return known
    const top = element.getBoundingClientRect().top
    const lines = blockLines(element, document.createRange()).map((line) => ({ top: (line.top - top) / scale, bottom: (line.bottom - top) / scale }))
    const fresh: Inside = { block, w, h, lines, letters: new Map() }
    inside.set(element, fresh)
    return fresh
  }
  /** The line of a block a height is on: the one that holds it, or the nearest. */
  const lineAt = (lines: readonly Span[], y: number): Span => lines.find((line) => y < line.bottom) ?? lines.at(-1)!

  /** The box of letters `from` to `to` of a paragraph, on its line, in CSS pixels from the paragraph's corner: a word cut over two lines, where it begins. */
  const letters = (one: Drawn, known: Inside, from: number, to: number, scale: number): { left: number; right: number; top: number; bottom: number } | undefined => {
    const { view } = one.editor
    const start = view.domAtPos(one.from + 1 + editorOffset(one.node, from), 1)
    const end = view.domAtPos(one.from + 1 + editorOffset(one.node, to), -1)
    const range = document.createRange()
    try {
      range.setStart(start.node, start.offset)
      range.setEnd(end.node, end.offset)
    } catch {
      return undefined
    }
    const box = one.element.getBoundingClientRect()
    const rect = [...range.getClientRects()].find((r) => r.width > 0) ?? range.getClientRects()[0]
    if (!rect) return undefined
    const line = lineAt(known.lines, ((rect.top + rect.bottom) / 2 - box.top) / scale)
    return { left: (rect.left - box.left) / scale, right: (rect.right - box.left) / scale, top: line.top, bottom: line.bottom }
  }

  /** A block's corner in its text box, in CSS pixels. */
  const cornerOf = (element: HTMLElement, box: { left: number; top: number; scale: number }): { left: number; top: number } => {
    const own = element.getBoundingClientRect()
    return { left: (own.left - box.left) / box.scale, top: (own.top - box.top) / box.scale }
  }
  const units = (px: number): number => Math.round(px * PX)

  const spanOf = (id: Id, element: HTMLElement, box: { left: number; top: number; scale: number }): BlockSpan => {
    const { lines } = insideOf(id, element, box.scale)
    const corner = cornerOf(element, box)
    return { id, top: units(corner.top + lines[0]!.top), bottom: units(corner.top + lines.at(-1)!.bottom) }
  }

  return {
    of: (id) => {
      const frame = frameOf(id)
      const box = frame && boxOf(frame.id)
      const element = frame && elementAt(frame, frame.kids.indexOf(id))
      if (!box || !element) return undefined
      const { top, bottom } = spanOf(id, element, box)
      return { left: 0, top, bottom }
    },
    at: (id, char) => {
      const block = doc.block.get(id)
      const one = drawn(id)
      const box = one && boxOf(one.frame.id)
      if (!one || !box || block?.type !== 'text') return undefined
      const known = insideOf(id, one.element, box.scale)
      if (!known.letters.has(char)) {
        const words = shownWords(block)
        const at = Math.min(char, words.length)
        // The letter itself, or past the last one, where the last one ends; in an empty paragraph, its line's beginning.
        const here = at < words.length ? letters(one, known, at, at + 1, box.scale) : words.length > 0 ? letters(one, known, words.length - 1, words.length, box.scale) : undefined
        known.letters.set(char, here ? { x: at < words.length ? here.left : here.right, top: here.top, bottom: here.bottom } : { x: 0, top: known.lines[0]!.top, bottom: known.lines[0]!.bottom })
      }
      const letter = known.letters.get(char)!
      const corner = cornerOf(one.element, box)
      return { x: units(corner.left + letter.x), top: units(corner.top + letter.top), bottom: units(corner.top + letter.bottom) }
    },
    words: (id) => {
      const block = doc.block.get(id)
      const one = drawn(id)
      const box = one && boxOf(one.frame.id)
      if (!one || !box || block?.type !== 'text') return []
      const known = insideOf(id, one.element, box.scale)
      known.words ??= wordsIn(shownWords(block)).flatMap(({ at, word }) => {
        const here = letters(one, known, at, at + word.length, box.scale)
        return here ? [{ char: at, ...here }] : []
      })
      const corner = cornerOf(one.element, box)
      return known.words.map((word) => ({ char: word.char, left: units(corner.left + word.left), right: units(corner.left + word.right), top: units(corner.top + word.top), bottom: units(corner.top + word.bottom) }))
    },
    band: (text, top, bottom) => {
      const box = boxOf(text.id)
      if (!box) return []
      // The first block whose foot lies below `top`, found by halving: a long text's thousands are not measured each.
      const footOf = (index: number): number => {
        const element = elementAt(text, index)
        return element ? ((element.getBoundingClientRect().bottom - box.top) / box.scale) * PX : -Infinity
      }
      let low = 0
      let high = text.kids.length
      while (low < high) {
        const middle = (low + high) >> 1
        if (footOf(middle) > top) high = middle
        else low = middle + 1
      }
      const out: BlockSpan[] = []
      for (let i = Math.max(0, low - 1); i < text.kids.length; i++) {
        const element = elementAt(text, i)
        if (!element) continue
        const span = spanOf(text.kids[i]!, element, box)
        if (span.top >= bottom && i >= low) break
        out.push(span)
      }
      return out
    },
    foot: (text) => {
      const box = boxOf(text.id)
      const last = text.kids.at(-1)
      const element = elementAt(text, text.kids.length - 1)
      return box && last !== undefined && element ? spanOf(last, element, box).bottom : text.h
    },
  }
}
