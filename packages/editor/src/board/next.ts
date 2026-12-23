// A step added after the chosen one, by Tab or the row's Add a step after: core's stepOps puts it (between the step
// and its next, the rest moving along; after a decision, one more branch), through the board's own command, so a key, a
// button and the terminal do the same. The new step is chosen, the caret in its words. On a canvas, a card beside the
// chosen one, joined to it.
import type { Id } from '@shellnote/core'
import { commands } from '../commands/index.js'
import { focusAt, frameEditors } from '../frame/active.js'
import type { EditorStore } from '../store.js'
import { typingStep } from './active.js'

/** Add a step after the one step chosen; its id, or undefined when none was added (the reason told the person). */
export async function addStepAfter(store: EditorStore): Promise<Id | undefined> {
  const before = store.doc
  // The blocks the command brings, from what each of its changes says it changed, rather than every id of a big board
  // listed before and after.
  const came = new Set<Id>()
  const stop = store.subscribe((change) => {
    for (const id of change.changed) if (!before.block.has(id)) came.add(id)
  })
  try {
    // board.add with no place named goes after the one step chosen (commands/content.ts).
    await commands.do('board.add', {})
  } catch (error) {
    window.alert(error instanceof Error ? error.message.replace(/^shellnote: /u, '') : String(error))
    return undefined
  } finally {
    stop()
  }
  const now = store.doc
  const what = now.canvas ? 'frame' : 'node'
  const steps = [...came].filter((id) => now.block.get(id)?.type === what)
  // One step came, as board.add makes one: that one. Should more come, the first in the note's order, as it was found before.
  const made = steps.length <= 1 ? steps[0] : now.block.ids().find((id) => !before.block.has(id) && now.block.get(id)?.type === what)
  if (made === undefined) return undefined
  if (now.canvas) {
    // The card may be drawn already, or be drawn next: its editor takes the caret either way.
    const editor = frameEditors.get(made)
    if (editor) focusAt(editor)
    else store.focusRequest = { frame: made }
    return made
  }
  store.select({ blocks: [made] }, 'objects')
  typingStep.set(made)
  return made
}
