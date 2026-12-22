// Whether quotes, dashes and dots typed plain are made into the printed signs: on, unless switched off in Settings. Kept
// on the device, as the app's look is.
import { Shared } from '../video/state.js'

const KEY = 'shellnote:punctuation'

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'plain'
  } catch {
    return true
  }
}

export const smartPunctuation = new Shared<boolean>(read())

export function setSmartPunctuation(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'smart' : 'plain')
  } catch {
    // Storage is off: it lasts until the page closes.
  }
  smartPunctuation.set(on)
}
