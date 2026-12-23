// How the person looks at flowcharts, on this device only: the chart alone, its code beside it, or the code alone; in
// Mermaid or ShellNote's own; and how much of the width the code takes.
import type { CodeLanguage } from '@shellnote/core'
import { Shared } from '../../video/state.js'

export type ChartView = 'chart' | 'both' | 'code'
const VIEWS: readonly ChartView[] = ['chart', 'both', 'code']

const VIEW_KEY = 'shellnote:chart-view'
const LANGUAGE_KEY = 'shellnote:chart-code'
const SHARE_KEY = 'shellnote:chart-code-share'

function saved(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function save(key: string, value: string | undefined): void {
  try {
    if (value === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Storage is off: it lasts until the page closes.
  }
}

const viewAtStart = saved(VIEW_KEY) as ChartView
export const chartView = new Shared<ChartView>(VIEWS.includes(viewAtStart) ? viewAtStart : 'chart')
export function setChartView(view: ChartView): void {
  save(VIEW_KEY, view === 'chart' ? undefined : view)
  chartView.set(view)
}

export const codeLanguage = new Shared<CodeLanguage>(saved(LANGUAGE_KEY) === 'own' ? 'own' : 'mermaid')
export function setCodeLanguage(language: CodeLanguage): void {
  save(LANGUAGE_KEY, language === 'mermaid' ? undefined : language)
  codeLanguage.set(language)
}

/** The code's share of the width beside the chart: from a fifth to four fifths. */
export const SHARES = { least: 0.2, start: 0.4, most: 0.8 } as const
const clampShare = (share: number): number => Math.min(SHARES.most, Math.max(SHARES.least, share))
const shareAtStart = Number(saved(SHARE_KEY))
export const codeShare = new Shared<number>(shareAtStart > 0 ? clampShare(shareAtStart) : SHARES.start)
export function setCodeShare(share: number, keep = true): void {
  const next = clampShare(share)
  if (keep) save(SHARE_KEY, Math.abs(next - SHARES.start) < 0.005 ? undefined : next.toFixed(3))
  codeShare.set(next)
}
