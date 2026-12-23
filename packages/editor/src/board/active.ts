// The board on the screen, for what acts on its view from outside it: a command showing the whole board, a step added
// in the middle of the view, the row of tools showing what a chosen link can do. One board is drawn at a time.
import type { Id } from '@shellnote/core'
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

/** The link chosen on the board, by the step it leaves and the step it leads to; none while no link is. */
export const chosenLink = new Shared<{ from: Id; to: Id } | undefined>(undefined)

/** The step whose words are being typed in place (StepWords.tsx); none while none is. */
export const typingStep = new Shared<Id | undefined>(undefined)

/** Asked to type the chosen link's words (Enter, a double-click): the row's Words field takes the caret. */
export const linkWordsAsked = new Shared(0)
