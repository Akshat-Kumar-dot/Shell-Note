// The endless sheet's switch, while the sheet is built: `?endless` in the address turns it on in this browser, and
// `?endless=off` turns it off again; nobody else sees anything. While it is on, a new text note starts as one endless
// sheet and a new sketch as one endless across too (core's startAs); a mixed note still starts as pages, and a board
// as a board. It is read once, as the app starts, then taken out of the address, where it would make every move to
// another place load the app again.

const KEY = 'shellnote:endless'

/** Whether new notes start as one endless sheet in this browser. */
export function endlessOn(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}

/** Turn the switch as the address asks, if it asks, and take the asking out of the address. */
export function readEndlessSwitch(): void {
  const asked = new URLSearchParams(location.search)
  const value = asked.get('endless')
  if (value === null) return
  try {
    if (value === 'off') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, 'on')
  } catch {
    // Storage switched off: the switch stays as it was.
  }
  asked.delete('endless')
  const rest = asked.toString()
  history.replaceState(history.state, '', `${location.pathname}${rest === '' ? '' : `?${rest}`}${location.hash}`)
}
