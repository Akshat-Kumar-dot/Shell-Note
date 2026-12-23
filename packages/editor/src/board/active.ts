// The board on the screen, for what acts on its view from outside it: a command showing the whole board, a step added
// in the middle of the view, the row of tools showing what a chosen link can do. One board is drawn at a time.
import { holdsInk, type Doc, type FreeBlock, type Id, type Selection } from '@shellnote/core'
import type { EditorStore } from '../store.js'
import { Shared } from '../video/state.js'

export interface BoardScreen {
  /** Show the whole board; the zoom it is shown at. */
  fit(): number
  /** The board point in the middle of the view. */
  middle(): { x: number; y: number }
  /** What the view shows, on the board: an area drawn with nothing chosen goes round it. */
  view(): { x: number; y: number; w: number; h: number } | undefined
  /** Bring a block of the board to the middle of the view, at the zoom it is; `read`, near enough for its words to be drawn. */
  show(id: Id, read?: boolean): void
  /** Whether everything on the board is in view. */
  whole(): boolean
  /** The whole board shown, zoomed out as far as that takes, when something on it now lies out of view. */
  keepWhole(): void
}

let shown: BoardScreen | undefined

/** The board drawn now; none while no board is on the screen. */
export const boardScreen = (): BoardScreen | undefined => shown

/** The board view says it is on the screen, or gone (undefined). */
export function onScreen(screen: BoardScreen | undefined): void {
  shown = screen
}

/** How often the view of the board has moved or zoomed: for what stands over it and is placed by the screen (ai/AiLayer.tsx). */
export const boardMoves = new Shared(0)

/** The link chosen on the board, by the step it leaves and the step it leads to; none while no link is. */
export const chosenLink = new Shared<{ from: Id; to: Id } | undefined>(undefined)

/** The step whose words are being typed in place (StepWords.tsx); none while none is. */
export const typingStep = new Shared<Id | undefined>(undefined)

/** Asked to type the chosen link's words (Enter, a double-click): the row's Words field takes the caret. */
export const linkWordsAsked = new Shared(0)

/** The block placed on the board that holds a chosen one: a text box for its paragraphs, else itself. */
export function ownerOf(doc: Doc, id: Id): FreeBlock | undefined {
  const block = doc.block.get(id)
  if (!block) return undefined
  if ('parent' in block) {
    const frame = doc.block.get(block.parent)
    return frame && 'page' in frame ? frame : undefined
  }
  return 'page' in block ? block : undefined
}

/**
 * What is chosen, as the AI and an answer take it. A press on a card chooses its paragraphs, as on any text box; on a
 * canvas that stands for the card itself, with its colour and its arrows, unless words in it are chosen.
 */
export function chosenWhole(store: EditorStore): Selection {
  const { doc, selection } = store
  if (!doc.canvas || store.selectionKind !== 'objects' || selection.range || selection.words) return selection
  return { ...selection, blocks: [...new Set(selection.blocks.map((id) => ownerOf(doc, id)?.id ?? id))] }
}

/** The one card chosen on a canvas, whole or by its paragraphs: none when several are, or a group, or nothing. */
export function chosenCard(store: EditorStore): Id | undefined {
  if (!store.doc.canvas || store.selectionKind !== 'objects') return undefined
  const cards = new Set(store.selection.blocks.map((id) => ownerOf(store.doc, id)?.id))
  const [id] = cards
  return cards.size === 1 && id !== undefined && holdsInk(store.doc.block.get(id), true) ? id : undefined
}
