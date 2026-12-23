// The app's keys, in one list: Settings shows it (General), and the buttons' hints read their keys from it. A key
// that changes here changes in both. On a Mac, ⌘ stands for Ctrl.
import type { WordMarks } from './format.js'

/** The keys of the word marks, as the bar's buttons and the editor's marks have them. */
export const MARK_KEY: Readonly<Record<keyof WordMarks, string>> = {
  bold: 'Ctrl+B',
  italic: 'Ctrl+I',
  underline: 'Ctrl+U',
  strike: 'Ctrl+Shift+X',
  highlight: 'Ctrl+Shift+H',
  code: 'Ctrl+E',
  sub: 'Ctrl+=',
  sup: 'Ctrl+Shift+=',
}

export const UNDO_KEY = 'Ctrl+Z'
export const REDO_KEY = 'Ctrl+Y'

export interface KeyLine {
  readonly keys: string
  readonly does: string
  /** The command the keys run, when they run one: the command box shows the keys beside it. */
  readonly command?: string
}
export interface KeyGroup {
  readonly name: string
  readonly keys: readonly KeyLine[]
}

const MARK_WORDS: [keyof WordMarks, string][] = [
  ['bold', 'Bold'],
  ['italic', 'Italic'],
  ['underline', 'Underline'],
  ['strike', 'Strikethrough'],
  ['highlight', 'Highlight'],
  ['code', 'Code'],
  ['sub', 'Subscript'],
  ['sup', 'Superscript'],
]

export const KEYS: readonly KeyGroup[] = [
  {
    name: 'Anywhere',
    keys: [
      { keys: 'Ctrl+P', does: 'Open a note, or run a command: the command box' },
      { keys: 'Ctrl+Shift+F', does: 'Search in every note', command: 'library.findWords' },
      { keys: 'Ctrl+O', does: 'Open a file into the library', command: 'file.open' },
      { keys: 'Ctrl+Shift+P', does: 'The terminal: type a command, or ask the model' },
    ],
  },
  {
    name: 'In a note',
    keys: [
      { keys: UNDO_KEY, does: 'Undo', command: 'edit.undo' },
      { keys: `${REDO_KEY} or Ctrl+Shift+Z`, does: 'Redo', command: 'edit.redo' },
      { keys: 'Ctrl+S', does: 'Save the note to its file', command: 'file.save' },
      { keys: 'Ctrl+Shift+S', does: 'Save the note to a new file', command: 'file.saveAs' },
      { keys: 'Ctrl+F', does: 'Find in the note', command: 'note.find' },
      { keys: 'Ctrl+H', does: 'Find and replace in the note' },
      { keys: 'Ctrl+K', does: 'The AI box, on what is chosen', command: 'ai.open' },
      { keys: 'Ctrl+Shift+Space', does: 'Show or hide the video' },
      { keys: 'Ctrl+mouse wheel', does: 'Zoom in or out' },
      { keys: 'Delete', does: 'Remove what a Select box has chosen' },
      { keys: 'Escape', does: 'Let go of a Select box, or put a menu away' },
    ],
  },
  {
    name: 'Words',
    keys: [
      ...MARK_WORDS.map(([mark, does]) => ({ keys: MARK_KEY[mark], does })),
      { keys: '/ on an empty line', does: 'A heading, a list, a table, a picture, a formula or a diagram' },
      { keys: 'Tab', does: 'Indent more' },
      { keys: 'Shift+Tab', does: 'Indent less' },
      { keys: 'Alt+Shift+↑ or Alt+Shift+↓', does: 'Move the paragraph up or down' },
      { keys: 'Ctrl+Shift+V', does: 'Paste the words alone, without their look' },
    ],
  },
  {
    name: 'On a board',
    keys: [
      { keys: 'Space and a drag', does: 'Move the board, with any tool' },
      { keys: 'Tab', does: 'Add a step, or on a canvas a card, after the chosen one, and type its words', command: 'board.add' },
      { keys: 'Enter', does: "Type the words of the chosen step, card or arrow, or a group's name; open a chosen note or file" },
      { keys: 'Enter or Escape', does: "Stop typing a step's words" },
      { keys: 'Escape', does: 'Let go of what is chosen' },
      { keys: 'Delete', does: 'Remove what is chosen: a step or a card with its arrows' },
      { keys: 'Arrow keys', does: 'Move what is chosen 1 mm; with Shift, 5 mm' },
      { keys: 'Alt and a drag', does: 'Place a step or a card freely, off the dots' },
    ],
  },
  {
    name: 'The terminal',
    keys: [
      { keys: 'Enter', does: 'Run the line' },
      { keys: 'Ctrl+Enter', does: 'Ask the model' },
      { keys: 'Escape', does: 'Close the terminal' },
    ],
  },
]
