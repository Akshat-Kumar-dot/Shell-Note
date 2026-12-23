// The view, the panels and choosing blocks, as commands (app control, step
// 3a): each does what its button did, and the buttons now call them.
import { blockDetail, blockOf, blocksList, findIn, type BoardButton, type Box, type Doc, type PenButton, type TypingButton, sized, sizedPage } from '@shellnote/core'
import { boardScreen } from '../board/active.js'
import { clampBoardZoom, stepBoardZoom } from '../board/camera.js'
import { chartView, codeLanguage, setChartView, setCodeLanguage, type ChartView } from '../board/code/view.js'
import { deskOf } from '../desks.js'
import { setSmartPunctuation } from '../frame/punctuation.js'
import { openFind } from '../find/finding.js'
import { clampZoom, oneSheet, shownSize, stepZoom } from '../geometry.js'
import { boardPoints, placesReset, putButton, resetCustom, setAppLook, setBoardPoints, setCanvasDots, type AppLook } from '../layout/custom.js'
import { dockPanel, workspace as layout, resetWorkspace, setBar, setSideOpen, type BarId } from '../layout/state.js'
import { sheetAt } from '../running.js'
import { BOARD_LOOK, PEN_LOOK, TYPING_LOOK } from '../typingButtons.js'
import { showSideTab, sideTab, type SideTab } from '../layout/sideTab.js'
import type { Commands } from './run.js'

const pct = (zoom: number): string => `${Math.round(zoom * 100)} %`

export function defineView(commands: Commands): void {
  commands.define('screen.zoom', ['workspace'], ({ percent, step }, { workspace, note }) => {
    const now = workspace.zoom()
    // A board zooms further out than a page, and to the whole board; one sheet, to the window's width.
    const board = boardScreen()
    if (step === 'fit') {
      if (board) return `zoom ${pct(board.fit())}, the whole board in view`
      if (!note || !oneSheet(note.store.doc)) throw new Error('Fit width is for one sheet (the endless view, or no page breaks), and the whole board for a board: this note shows its pages (zoom step=in, out or actual).')
      workspace.fit()
      return `zoom ${pct(workspace.zoom())}, fit width: the sheet as wide as the window, as the window changes`
    }
    const [clamp, steps] = board ? [clampBoardZoom, stepBoardZoom] : [clampZoom, stepZoom]
    const next = typeof percent === 'number' ? clamp(percent / 100) : step === 'in' ? steps(now, 1) : step === 'out' ? steps(now, -1) : step === 'actual' ? 1 : undefined
    if (next === undefined) throw new Error('Give a percent (zoom to 150) or a step: in, out or actual.')
    workspace.setZoom(next)
    return `zoom ${pct(next)}`
  })
  commands.define('screen.page', ['note'], ({ page }, { note }) => {
    const pages = note.store.doc.pages
    const id = pages[(page as number) - 1]
    if (id === undefined) throw new Error(`The note has ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}.`)
    // Only pages near the screen are drawn, but every page has its slot: scrolled to it, the page is drawn there. (The
    // page itself was looked for, so a page far from the screen was never reached, and still said so.)
    const slot = deskOf(note.store)?.querySelector(`.nw-page-slot[data-index="${(page as number) - 1}"]`)
    if (!slot) throw new Error('The pages are not on the screen now: open the note first (note.open).')
    slot.scrollIntoView({ block: 'start' })
    return `page ${String(page)} of ${pages.length}`
  })
  // How flowcharts are looked at is the person's, kept on this device: every board's from then on.
  commands.define('screen.chart', ['note'], ({ chart, language }, { note }) => {
    if (note.store.doc.kind !== 'board') throw new Error('The open note is not a board: only a flowchart has code to show.')
    if (note.store.doc.canvas) throw new Error('A canvas has no code: only a flowchart (note.new type=board) is shown as Mermaid or ShellNote code.')
    if (chart === undefined && language === undefined) throw new Error('Say how to show the flowchart: chart=chart, both or code, or language=mermaid or shellnote.')
    if (language !== undefined) setCodeLanguage(language === 'shellnote' ? 'own' : 'mermaid')
    if (chart !== undefined) setChartView(chart as ChartView)
    const code = codeLanguage.value === 'own' ? "ShellNote's own code" : 'Mermaid'
    return chartView.value === 'chart' ? `the chart alone${chart === undefined ? `; its code, when shown, in ${code}` : ''}` : chartView.value === 'both' ? `the chart with its code beside it, in ${code}` : `the chart's code alone, in ${code}`
  })
  commands.define('screen.fullscreen', [], async ({ on }) => {
    if (on === false) {
      if (document.fullscreenElement) await document.exitFullscreen()
      return 'full screen off'
    }
    try {
      await document.documentElement.requestFullscreen()
    } catch {
      // The browser lets a page fill the screen only straight after a person's click or key.
      throw new Error('Full screen needs a click or a key from the person: the full screen button, or F11.')
    }
    return 'full screen on'
  })
  commands.define('panel.show', ['workspace'], ({ panel }) => {
    // A program's part is the person's own: the panel opened by a command never shows it.
    if (panel === 'side' && sideTab.value !== 'program') setSideOpen(true)
    else showSideTab(panel === 'side' ? 'description' : (panel as SideTab))
    return `side panel open on ${sideTab.value}`
  })
  commands.define('panel.hide', ['workspace'], () => {
    setSideOpen(false)
    return 'side panel closed'
  })
  // The bars' places are the person's, kept for every note: Customise in Settings sets them with no note open.
  commands.define('bar.place', [], ({ bar, place, edge }) => {
    const at = place as 'top' | 'bottom' | 'left' | 'right'
    const past = edge === 'outer' && (at === 'left' || at === 'right')
    setBar(bar as BarId, past ? { at, edge: true } : { at })
    return `${String(bar)} bar at the ${at}${past ? ", at the window's edge" : ''}`
  })
  commands.define('bar.float', [], ({ bar }) => {
    const id = bar as BarId
    const now = layout.value.bars[id]
    // Floating already, it stays where it is; else near the workspace's top left, as its menu puts it.
    if (now.at !== 'float') setBar(id, { at: 'float', x: 80, y: 80, dir: 'row' })
    return `${id} bar floating over the note`
  })
  commands.define('bar.turn', [], ({ bar }) => {
    const id = bar as BarId
    const now = layout.value.bars[id]
    if (now.at !== 'float') throw new Error(`The ${id} bar is along a side, where it lies as the side does: bar.float first.`)
    setBar(id, { ...now, dir: now.dir === 'row' ? 'column' : 'row' })
    return `${id} bar turned ${now.dir === 'row' ? 'down' : 'across'}`
  })
  commands.define('layout.reset', [], ({ part }) => {
    const all = part === 'all'
    if (all || part === undefined || part === 'places') {
      resetWorkspace()
      for (const more of placesReset) more()
    }
    if (all || part === 'look') resetCustom('look')
    if (all || part === 'tools') resetCustom('tools')
    if (all || part === 'pen') resetCustom('pen')
    if (all || part === 'board') resetCustom('board')
    if (all) return "everything as it starts: the look, the bar for typing, the pen's row, a board's row and its points, the panels, the bars and the library's column"
    if (part === 'look') return 'the look as it starts: flat'
    if (part === 'tools') return 'the bar for typing as it starts'
    if (part === 'pen') return "the pen's row as it starts"
    if (part === 'board') return "a board's row as it starts, the points where links join shown, a canvas's cards on its dots"
    return 'panels and bars where they start'
  })
  commands.define('bar.button', [], ({ button, on, position, tools }) => {
    const row = tools === 'pen' ? 'pen' : tools === 'board' ? 'board' : 'typing'
    const which = String(button)
    // A button the row has not is refused there, with the row's own buttons named.
    const now = putButton(which as TypingButton | PenButton | BoardButton, on !== false, position as number | undefined, row)
    const label = row === 'pen' ? PEN_LOOK[which as PenButton].label : row === 'board' ? BOARD_LOOK[which as BoardButton].label : TYPING_LOOK[which as TypingButton].label
    const name = row === 'pen' ? "the pen's row" : row === 'board' ? "a board's row" : 'the bar for typing'
    if (on === false) return `${label} is under ${row === 'pen' ? "the pen's row's" : row === 'board' ? "a board's row's" : "the bar's"} More, one click away`
    return `${label} is in ${name}, ${now.indexOf(which) + 1} of ${now.length}`
  })
  // Kept on this device, as the rest of Customise: no note need be open.
  commands.define('note.find', ['note', 'workspace'], ({ text }, { note }) => {
    const words = text as string | undefined
    openFind(note.store, words === undefined ? {} : { words })
    if (words === undefined) return 'the find bar is open: type what to find in the note'
    const places = findIn(note.store.doc, words).length
    return places === 0 ? `the find bar is open: nothing in this note reads "${words}"` : `the find bar is open: ${places === 1 ? 'one place reads' : `${places} places read`} "${words}", the first in sight; Enter goes to the next`
  })
  commands.define('settings.punctuation', [], ({ on }) => {
    setSmartPunctuation(on !== false)
    return on !== false ? 'quotes, dashes and dots typed plain become the printed ones' : 'quotes, dashes and dots stay as they are typed'
  })
  commands.define('settings.points', [], ({ on }) => {
    setBoardPoints(on !== false)
    return boardPoints.value ? 'the points where links join show on a board' : 'no points show on a board: a link is still drawn with the Step tool, from a step to a step'
  })
  commands.define('settings.dots', [], ({ on }) => {
    setCanvasDots(on !== false)
    return on !== false ? "a canvas's cards go to the nearest dot as they are made, moved and sized" : "a canvas's cards stay where they are let go"
  })
  commands.define('layout.look', [], ({ shell }) => {
    const look = shell as AppLook
    setAppLook(look)
    // Each look has its own place for the bar for typing: under the tabs, or at the bottom in the dock.
    setBar('tools', { at: look === 'dock' ? 'bottom' : 'top' })
    return look === 'flat' ? 'the flat look: one row of tools under the tabs' : look === 'islands' ? 'the islands look: rounded panels, the tools floating over the note' : 'the dock look: no rail, the tools at the bottom'
  })
  commands.define('panel.dock', [], ({ side }) => {
    if (side !== 'left' && side !== 'right') throw new Error('AI and Beside sit on the left or the right of the note: panel.hide puts the panel away.')
    dockPanel(side)
    return `AI and Beside on the ${side} of the note`
  })
  commands.define('note.blocks', ['note'], ({ page }, { note }) => blocksList(note.store.doc, page as number | undefined, drawnBoxes(note.store.doc)))
  commands.define('note.block', ['note'], ({ block }, { note }) => blockDetail(note.store.doc, String(block), drawnBoxes(note.store.doc)))
  commands.define('select.area', ['note'], async ({ page, x, y, w, h }, { note }) => {
    const doc = note.store.doc
    const pageId = doc.pages[(page as number) - 1]
    if (pageId === undefined) throw new Error(`The note has ${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'}: no page ${String(page)}.`)
    // The page as drawn: a long page as far as it reaches now.
    const size = shownSize(doc, sized(doc.page[pageId]!))
    const units = (mm: unknown): number => Math.round((mm as number) * 100)
    const left = Math.min(size.w - 1, units(x))
    const top = Math.min(size.h - 1, units(y))
    const here = { page: pageId, x: left, y: top, w: Math.max(1, Math.min(size.w - left, units(w))), h: Math.max(1, Math.min(size.h - top, units(h))) }
    const sheet = typeof document === 'undefined' ? null : document.querySelector(`.nw-page[data-page="${CSS.escape(pageId)}"]`)
    if (!sheet) throw new Error(`Page ${String(page)} is not drawn now: screen.page page=${String(page)} first.`)
    // The box on the screen, as a Select box dragged over that place would be; then the Select box's own choice.
    const drawn = sheet.getBoundingClientRect()
    const across = drawn.width / size.w
    const down = drawn.height / size.h
    const rect = { left: drawn.left + here.x * across, top: drawn.top + here.y * down, right: drawn.left + (here.x + here.w) * across, bottom: drawn.top + (here.y + here.h) * down }
    const { regionChoice } = await import('../region.js')
    const choice = regionChoice(doc, pageId, sheet, rect, here)
    note.store.select(choice, 'objects')
    const words = [...new Set((choice.words ?? []).map((piece) => piece.block))]
    const held = [choice.blocks.length > 0 ? `the blocks ${choice.blocks.join(', ')}` : '', words.length > 0 ? `words of ${words.join(', ')}` : ''].filter(Boolean).join(' and ')
    return `area chosen on page ${String(page)}, at ${here.x / 100}, ${here.y / 100} mm, ${here.w / 100} × ${here.h / 100} mm: it holds ${held || 'nothing yet, so what is put there goes into it'}`
  })
  commands.define('select.blocks', ['note'], ({ blocks }, { note }) => {
    // Each by its id, or by its words, never a guess.
    const ids = [...new Set((blocks as string[]).map((written) => blockOf(note.store.doc, written)))]
    note.store.select({ blocks: ids }, 'objects')
    return `chosen: ${ids.join(', ')}`
  })
  commands.define('select.none', ['note'], (_, { note }) => {
    note.store.select({ blocks: [] }, 'objects')
    return 'nothing chosen'
  })
}

/**
 * Each drawn block's box on its page, in the note's units, measured where the pages are drawn now: a block inside a
 * frame has no place of its own in the data. Pages not drawn, and blocks with no size, are left out.
 */
export function drawnBoxes(doc: Doc): Map<string, Box & { page: string }> {
  const boxes = new Map<string, Box & { page: string }>()
  if (typeof document === 'undefined') return boxes
  for (const pageId of doc.pages) {
    const sheet = document.querySelector<HTMLElement>(`.nw-page[data-page="${CSS.escape(pageId)}"]`)
    const page = sizedPage(doc.page[pageId])
    if (!sheet || !page) continue
    const drawn = sheet.getBoundingClientRect()
    if (drawn.width === 0) continue
    const per = shownSize(doc, page).w / drawn.width
    for (const element of sheet.querySelectorAll<HTMLElement>('[data-id]')) {
      const id = element.dataset.id
      if (id === undefined || boxes.has(id) || doc.block.get(id) === undefined) continue
      // A block of a text that runs on through pages is on the page its first line is drawn on, as far as it reaches there.
      const runs = element.closest('.nw-frame[data-run]') !== null
      const box = runs ? [...element.getClientRects()].find((rect) => rect.height > 0) : element.getBoundingClientRect()
      if (!box || (box.width === 0 && box.height === 0)) continue
      const on = runs ? sheetAt(element, box.top + 1) : sheet
      if (!on?.dataset.page) continue
      const paper = on.getBoundingClientRect()
      boxes.set(id, { x: Math.round((box.left - paper.left) * per), y: Math.round((box.top - paper.top) * per), w: Math.round(box.width * per), h: Math.round(box.height * per), page: on.dataset.page })
    }
  }
  return boxes
}

/** The view's line of the app-state map. */
export function viewLine(zoom: number | undefined, fitting = false): string | undefined {
  if (zoom === undefined) return undefined
  const saved = layout.value
  const bars = Object.entries(saved.bars).map(([bar, place]) => `${bar} ${place.at}${'edge' in place ? ' past the panel' : ''}`).join(', ')
  return `zoom ${pct(zoom)}${fitting ? ', fit width' : ''} · side panel ${saved.side ? `open on ${sideTab.value === 'program' ? 'a program' : sideTab.value}` : 'closed'} · video ${saved.beside.video ? 'inside the Beside panel' : 'in its own panel'} · bars ${bars} · full view ${saved.layout.full ?? 'off'} · full screen ${typeof document !== 'undefined' && document.fullscreenElement ? 'on' : 'off'}`
}
