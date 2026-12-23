// The desktop app's quiet word that a newer version is out, in the window's corner over any screen: what is new in it,
// Update now, and Later. It takes no focus and covers no dialog. Update now is the person's own click alone: no command
// of the app reaches it, so neither the command line nor an agent installs anything. The portable copy, which nothing
// installed, only says that there is one, with the page it is on.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { newVersion, putOff, releasePage, RUNNING, updateFound, updateHost } from '../update.js'

type Step = { at: 'told' } | { at: 'fetching'; percent: number } | { at: 'failed'; why: string }

export function UpdateNotice() {
  const host = useSyncExternalStore(updateHost.subscribe, updateHost.snapshot)
  const found = useSyncExternalStore(updateFound.subscribe, updateFound.snapshot)
  const [step, setStep] = useState<Step>({ at: 'told' })

  useEffect(() => {
    if (!host) return
    let live = true
    newVersion(host, RUNNING, localStorage, Date.now()).then(
      (version) => {
        // One found by hand meanwhile (Settings, About) stands.
        if (live && version) updateFound.set(version)
      },
      // No connection, or no answer: nothing to tell, and the next start looks again.
      (error: unknown) => console.warn('shellnote: a new version could not be looked for', error),
    )
    return () => {
      live = false
    }
  }, [host])

  // Another one found is told from the start; one on its way goes on.
  useEffect(() => setStep((now) => (now.at === 'failed' ? { at: 'told' } : now)), [found])

  if (!host || !found) return null

  const later = (): void => {
    putOff(localStorage)
    updateFound.set(undefined)
  }
  const install = (): void => {
    setStep({ at: 'fetching', percent: 0 })
    host.install((percent) => setStep((now) => (now.at === 'fetching' ? { at: 'fetching', percent } : now))).catch((error: unknown) => setStep({ at: 'failed', why: String(error) }))
  }

  return (
    <aside className="sh-update" aria-label="A new version">
      <p role="status">
        {step.at === 'failed' ? step.why : step.at === 'fetching' ? `Getting ShellNote ${found.version}…` : `ShellNote ${found.version} is ${found.installs ? 'ready' : 'out'}.`}
        {step.at === 'fetching' ? null : (
          <>
            {' '}
            <a href={releasePage(found.version)} target="_blank" rel="noreferrer">
              {found.installs ? 'What’s new' : 'What’s new, and the download'}
            </a>
          </>
        )}
      </p>
      {step.at === 'fetching' ? (
        <progress max={100} value={step.percent} aria-label={`Getting ShellNote ${found.version}`} />
      ) : (
        <div className="sh-update-do">
          <button type="button" className="button" onClick={later}>
            Later
          </button>
          {found.installs ? (
            <button type="button" className="button primary" onClick={install}>
              {step.at === 'failed' ? 'Try again' : 'Update now'}
            </button>
          ) : null}
        </div>
      )}
    </aside>
  )
}
