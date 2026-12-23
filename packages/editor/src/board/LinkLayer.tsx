// A board's links, under its steps: each one's line as core runs it (route.ts), an arrow at its end unless it has none,
// dotted or thick when it says so, and its words on a patch of paper where core placed them (labels.ts); far out, where
// the words would be too small to read, a thin grey bar as long as them (`far`). Only the links near the view are drawn.
// Each takes a press along a band wider than its line, so a thin line is easy to choose. A link whose end is being
// moved is drawn faint until it is let go. A canvas's arrow may have its head at both ends, and a colour of its own.
import { LABEL_SIZE, overlaps, routeBox, type AnyColor, type Box, type DrawnLink, type Route } from '@shellnote/core'
import { memo, type CSSProperties } from 'react'
import { inkColour } from '../colours.js'
import { mm } from '../geometry.js'

/** A link's path as SVG path data. */
export function pathData(route: Pick<Route, 'kind' | 'points'>): string {
  const [first, ...rest] = route.points
  if (!first) return ''
  if (route.kind === 'curved') {
    const [c1, c2, end] = rest as [Route['points'][number], Route['points'][number], Route['points'][number]]
    return `M${first.x} ${first.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${end.x} ${end.y}`
  }
  return `M${first.x} ${first.y}${rest.map((point) => `L${point.x} ${point.y}`).join('')}`
}

/** The room either side of a link's words on their patch (labels.ts), and a bar's height, far out: 1.2 mm and 1.8 mm. */
const WORDS_PAD = 120
const BAR = 180

export const LinkLayer = memo(function LinkLayer({ links, view, chosen, moving, arrow, far = false }: { links: readonly DrawnLink[]; view: Box; chosen: string | undefined; moving?: string | undefined; arrow: string; far?: boolean }) {
  const near = links.filter((link) => overlaps(routeBox(link.route), view) || (link.label !== undefined && overlaps(link.label, view)))
  // A head takes its arrow's colour, or the chosen one's: one mark for each colour drawn.
  const colours = [...new Set(near.flatMap((link) => (link.link.color === undefined ? [] : [link.link.color])))]
  const mark = (colour: AnyColor | undefined): string => (colour === undefined ? arrow : `${arrow}-${colour.replace('#', '')}`)
  return (
    <svg className="nw-links" viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} style={{ left: mm(view.x), top: mm(view.y), width: mm(view.w), height: mm(view.h) }}>
      <defs>
        <marker id={arrow} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" className="nw-link-head" />
        </marker>
        <marker id={`${arrow}-chosen`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" className="nw-link-head" data-chosen="" />
        </marker>
        {colours.map((colour) => (
          <marker key={colour} id={mark(colour)} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" className="nw-link-head" style={{ fill: inkColour(colour) }} />
          </marker>
        ))}
      </defs>
      {near.map((link) => {
        const d = pathData(link.route)
        const key = `${link.from}>${link.to}`
        const { color, head, both } = link.link
        const end = `url(#${chosen === key ? `${arrow}-chosen` : mark(color)})`
        return (
          <g key={key} className="nw-link" data-from={link.from} data-to={link.to} data-line={link.link.line} data-chosen={chosen === key ? '' : undefined} data-moving={moving === key ? '' : undefined} data-coloured={color === undefined ? undefined : ''} style={color === undefined ? undefined : ({ '--nw-link-colour': inkColour(color) } as CSSProperties)}>
            <path className="nw-link-hit" d={d} />
            <path className="nw-link-line" d={d} markerStart={both ? end : undefined} markerEnd={head === 'none' ? undefined : end} />
            {link.label ? (
              <g className="nw-link-words">
                <rect x={link.label.x} y={link.label.y} width={link.label.w} height={link.label.h} rx={120} />
                {far ? (
                  <rect className="nw-link-bar" x={link.label.x + WORDS_PAD} y={link.label.y + (link.label.h - BAR) / 2} width={Math.max(0, link.label.w - 2 * WORDS_PAD)} height={BAR} rx={BAR / 2} />
                ) : (
                  <text x={link.label.x + link.label.w / 2} y={link.label.y + link.label.h / 2} fontSize={LABEL_SIZE}>
                    {link.link.label}
                  </text>
                )}
              </g>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
})
