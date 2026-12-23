// The colour of a step, a card, a group or an arrow, on a menu under a button that shows the one it has: the note's
// eight, the first of them none of its own.
import type { AnyColor, Color } from '@shellnote/core'
import { ChevronDown } from 'lucide-react'
import type { CSSProperties } from 'react'
import { BarMenu, keepFocus } from '../BarMenu.js'
import { inkColour } from '../colours.js'

const ARROW = 14

const COLOURS: readonly (readonly [Color, string])[] = [
  ['ink', 'Automatic'],
  ['gray', 'Grey'],
  ['red', 'Red'],
  ['orange', 'Orange'],
  ['yellow', 'Yellow'],
  ['green', 'Green'],
  ['blue', 'Blue'],
  ['purple', 'Purple'],
]

export interface ColourMenuProps {
  /** What the menu says it colours: "The step's colour". */
  title: string
  /** The colour it has; undefined for none, null when several have not one between them. */
  colour: AnyColor | undefined | null
  command: string
  onChoose: (colour: Color) => void
}

export function ColourMenu({ title, colour, command, onChoose }: ColourMenuProps) {
  const now = colour === null ? undefined : (colour ?? 'ink')
  return (
    <BarMenu
      label="Colour"
      title={title}
      button={
        <>
          <span className="nw-colour-dot" style={{ '--swatch': now === undefined || now === 'ink' ? 'var(--nw-ink)' : inkColour(now) } as CSSProperties} aria-hidden />
          <ChevronDown size={ARROW} aria-hidden />
        </>
      }
    >
      {(close) => (
        <div className="sh-swatches" role="radiogroup" aria-label={title}>
          {COLOURS.map(([name, label]) => (
            <button
              key={name}
              type="button"
              role="radio"
              className="sh-swatch"
              aria-label={label}
              title={label}
              aria-checked={now === name}
              style={{ '--swatch': name === 'ink' ? 'var(--sh-text)' : `var(--nw-${name})` } as CSSProperties}
              data-command={command}
              onMouseDown={keepFocus}
              onClick={() => {
                onChoose(name)
                close()
              }}
            />
          ))}
        </div>
      )}
    </BarMenu>
  )
}
