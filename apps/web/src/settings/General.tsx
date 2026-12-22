// General: smart punctuation, and the keys, everywhere in ShellNote, from the app's one list of them (the editor's keys.ts), which the
// buttons' hints read too.
import { commands, KEYS, smartPunctuation } from '@shellnote/editor'
import { useSyncExternalStore } from 'react'
import { SettingsPage, SettingsPart } from './Page.js'

/** Keys to press, as "Ctrl+Shift+P" writes them: a cap for each key, and "or" between two ways. */
function Keys({ keys }: { keys: string }) {
  return (
    <>
      {keys.split(' or ').map((way, i) => (
        <span key={way} className="set-way">
          {i > 0 ? <span className="set-or">or</span> : null}
          {way.split('+').map((key, j) => (
            <kbd key={`${key}-${j}`}>{key}</kbd>
          ))}
        </span>
      ))}
    </>
  )
}

export function General() {
  const smart = useSyncExternalStore(smartPunctuation.subscribe, smartPunctuation.snapshot)
  return (
    <SettingsPage title="General" lead="On a Mac, ⌘ stands for Ctrl.">
      <SettingsPart title="Smart punctuation">
        <div className="segmented" role="radiogroup" aria-label="Smart punctuation">
          {(
            [
              [true, 'On'],
              [false, 'Off'],
            ] as const
          ).map(([on, name]) => (
            <button key={name} type="button" role="radio" aria-checked={smart === on} data-command="settings.punctuation" onClick={() => commands.tap('settings.punctuation', { on })}>
              {name}
            </button>
          ))}
        </div>
        <p className="settings-hint">"Quotes" become “quotes”, -- a dash and ... an ellipsis as you type. Backspace gives them back.</p>
      </SettingsPart>
      {KEYS.map((group) => (
        <SettingsPart key={group.name} title={group.name}>
          <dl className="set-keys">
            {group.keys.map((line) => (
              <div key={`${line.keys} ${line.does}`}>
                <dt>
                  <Keys keys={line.keys} />
                </dt>
                <dd>{line.does}</dd>
              </div>
            ))}
          </dl>
        </SettingsPart>
      ))}
    </SettingsPage>
  )
}
