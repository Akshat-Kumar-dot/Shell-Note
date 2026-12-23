// About: which ShellNote this is, whether a newer one is out (the desktop app; a browser always has the newest), its
// licence, its source code, and the other projects it is built with.
import { inDesktopApp } from '@shellnote/editor'
import { useState, useSyncExternalStore } from 'react'
import { lookedAt, lookNow, looksDaily, RUNNING, setLooksDaily, updateFound, updateHost, type UpdateHost } from '../update.js'
import { SettingsPage, SettingsPart } from './Page.js'

const SOURCE = 'https://github.com/Akshat-Kumar-dot/Shell-Note'

/** When a look was, as "today, 09:12" or "22 Dec, 09:12". */
function when(at: number): string {
  const [then, now] = [new Date(at), new Date()]
  const time = then.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return then.toDateString() === now.toDateString() ? `today, ${time}` : `${then.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`
}

type Look = { at: 'rest' } | { at: 'looking' } | { at: 'none' } | { at: 'found'; version: string } | { at: 'failed'; why: string }

/**
 * A newer version looked for now, and whether the app looks by itself each day. What is found is told in the window's
 * corner, where alone it is installed (shell/UpdateNotice.tsx). Both are the person's: no command reaches them, so
 * nothing but a person turns off the look that brings the mended versions.
 */
function NewVersions({ host }: { host: UpdateHost }) {
  const [look, setLook] = useState<Look>({ at: 'rest' })
  const [daily, setDaily] = useState(() => looksDaily(localStorage))
  const last = lookedAt(localStorage)

  const now = (): void => {
    setLook({ at: 'looking' })
    lookNow(host, RUNNING, localStorage, Date.now()).then(
      (found) => {
        updateFound.set(found)
        setLook(found ? { at: 'found', version: found.version } : { at: 'none' })
      },
      (error: unknown) => setLook({ at: 'failed', why: error instanceof Error ? error.message : String(error) }),
    )
  }
  const turn = (on: boolean): void => {
    try {
      setLooksDaily(localStorage, on)
    } catch {
      // Not kept: the switch stays as it was.
    }
    setDaily(looksDaily(localStorage))
  }

  return (
    <SettingsPart title="New versions">
      <div className="set-check">
        <button type="button" className="button" disabled={look.at === 'looking'} onClick={now}>
          Check now
        </button>
        <p role="status">
          {look.at === 'looking'
            ? 'Looking…'
            : look.at === 'none'
              ? 'This is the newest version.'
              : look.at === 'found'
                ? `ShellNote ${look.version} is out: see the corner of the window.`
                : look.at === 'failed'
                  ? look.why
                  : last === undefined
                    ? 'Not looked for yet.'
                    : `Last looked ${when(last)}.`}
        </p>
      </div>
      <h3 className="set-check-daily">Look once a day</h3>
      <div className="segmented" role="radiogroup" aria-label="Look once a day">
        {(
          [
            [true, 'On'],
            [false, 'Off'],
          ] as const
        ).map(([on, name]) => (
          <button key={name} type="button" role="radio" aria-checked={daily === on} onClick={() => turn(on)}>
            {name}
          </button>
        ))}
      </div>
      <p className="settings-hint">
        {daily
          ? 'As it starts, ShellNote asks GitHub whether there is a newer version. Nothing about you or your notes is sent.'
          : 'ShellNote looks only when you press Check now. Newer versions can mend security faults, so look now and then.'}
      </p>
    </SettingsPart>
  )
}

export function About() {
  const host = useSyncExternalStore(updateHost.subscribe, updateHost.snapshot)
  return (
    <SettingsPage title="About">
      <SettingsPart title="This ShellNote">
        <dl className="set-facts">
          <div>
            <dt>Version</dt>
            <dd>{RUNNING || 'Not known'}</dd>
          </div>
          <div>
            <dt>Running</dt>
            <dd>{inDesktopApp() ? 'The desktop app' : 'In the browser'}</dd>
          </div>
          <div>
            <dt>Licence</dt>
            <dd>Apache License 2.0</dd>
          </div>
        </dl>
      </SettingsPart>
      {host ? <NewVersions host={host} /> : null}
      <SettingsPart title="More">
        <ul className="set-links">
          <li>
            <a href={SOURCE} target="_blank" rel="noreferrer">
              The source code, on GitHub
            </a>
          </li>
          <li>
            <a href={`${import.meta.env.BASE_URL}licences/third-party.txt`} target="_blank" rel="noreferrer">
              The other projects ShellNote is built with, and their licences
            </a>
          </li>
          <li>
            <a href={`${import.meta.env.BASE_URL}licences/fonts.txt`} target="_blank" rel="noreferrer">
              The fonts, and their licences
            </a>
          </li>
        </ul>
      </SettingsPart>
    </SettingsPage>
  )
}
