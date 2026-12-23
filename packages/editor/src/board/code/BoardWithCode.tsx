// A flowchart on the screen: the chart (BoardView), its code, or both side by side, the line between them dragged to
// where the person likes it. Three buttons at the top right say which, always at the same place.
import { Code, Columns2, Eye, type LucideIcon } from 'lucide-react'
import { useRef, useSyncExternalStore, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { keepFocus } from '../../BarMenu.js'
import { commands } from '../../commands/index.js'
import { BoardView, type BoardViewProps } from '../BoardView.js'
import { CodePane } from './CodePane.js'
import { chartView, codeShare, setCodeShare, SHARES, type ChartView } from './view.js'

const SHOWN: readonly (readonly [ChartView, string, string, LucideIcon])[] = [
  ['code', 'Code', 'The code alone', Code],
  ['both', 'Code and chart', 'The code and the chart, side by side', Columns2],
  ['chart', 'Chart', 'The chart alone', Eye],
]

export function BoardWithCode(props: BoardViewProps) {
  const { store } = props
  const view = useSyncExternalStore(chartView.subscribe, chartView.snapshot)
  const share = useSyncExternalStore(codeShare.subscribe, codeShare.snapshot)
  const whole = useRef<HTMLDivElement>(null)

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const { left, top, width, height } = whole.current!.getBoundingClientRect()
    // Narrow, the two lie one over the other (shell.css).
    const across = getComputedStyle(whole.current!).flexDirection !== 'column'
    setCodeShare(across ? (event.clientX - left) / width : (event.clientY - top) / height, false)
  }
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const by = { ArrowLeft: -0.02, ArrowUp: -0.02, ArrowRight: 0.02, ArrowDown: 0.02 }[event.key]
    if (by === undefined) return
    event.preventDefault()
    setCodeShare(codeShare.value + by)
  }

  // A canvas is no chart: it has no code.
  if (!store || props.doc.canvas) return <BoardView {...props} />
  return (
    <div ref={whole} className="nw-chart" data-view={view} style={{ '--code-share': `${share * 100}%` } as CSSProperties}>
      {view === 'chart' ? null : <CodePane store={store} />}
      {view === 'both' ? (
        <div
          className="nw-chart-split"
          role="separator"
          aria-label="Between the code and the chart"
          aria-orientation="vertical"
          aria-valuenow={Math.round(share * 100)}
          aria-valuemin={SHARES.least * 100}
          aria-valuemax={SHARES.most * 100}
          tabIndex={0}
          title="Drag to share the width; a double-click, as it was"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onLostPointerCapture={() => setCodeShare(codeShare.value)}
          onDoubleClick={() => setCodeShare(SHARES.start)}
          onKeyDown={onKeyDown}
        />
      ) : null}
      {view === 'code' ? null : <BoardView {...props} />}
      <div className="nw-chart-views" role="radiogroup" aria-label="Show the flowchart as">
        {SHOWN.map(([value, label, title, Icon]) => (
          <button key={value} type="button" role="radio" className="sh-b" aria-checked={view === value} aria-label={label} title={title} data-command="screen.chart" onMouseDown={keepFocus} onClick={() => commands.press('screen.chart', { chart: value })}>
            <Icon size={16} aria-hidden />
          </button>
        ))}
      </div>
    </div>
  )
}
