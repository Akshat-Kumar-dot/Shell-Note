// How fast a big board is, in Edge: a board of many steps opened from a file, then the board moved by the wheel and
// zoomed (at 100 % and far out at 10 %), a step dragged and let go, words typed in a step, a step taken away and one
// added after another (Delete, Tab), and undo: the main thread's time for each, from the browser's own counters, and
// after each change the time the app spends in the next 1.5 s keeping the note in the library. Each run has a browser
// profile of its own, so the library in your own browser is never touched.
//
//   pnpm perf:board [--url http://localhost:5190] [--steps 50000] [--per 10] [--runs 1] [--canvas]
//
// With --canvas, the same on a canvas: `--steps` cards of words, each `--per` of them joined by arrows in a group.
//
// Start the app first: `pnpm app` (as people get it) or `pnpm dev`. The board is made here, in charts of `--per`
// steps in a grid, every fifth a decision whose "no" leads two steps back, and opened as a .shellnote file.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { Blocks, cardSize, createDoc, nodeSize, pack, type Block, type Doc, type Link } from '@shellnote/core'
import { chromium, type Page } from '@playwright/test'

const { values: args } = parseArgs({ options: { url: { type: 'string', default: 'http://localhost:5190' }, steps: { type: 'string', default: '50000' }, per: { type: 'string', default: '10' }, runs: { type: 'string', default: '1' }, canvas: { type: 'boolean', default: false } } })
const [STEPS, PER, RUNS] = [Number(args.steps), Number(args.per), Number(args.runs)]
const BASE = args.url!.replace(/\/+$/u, '')

/** A board of `steps` steps in charts of `per`, each chart a column running down. */
function bigBoard(steps: number, per: number): Doc {
  const doc = createDoc({ board: true, title: `A board of ${steps} steps` })
  const page = doc.pages[0]!
  const charts = Math.ceil(steps / per)
  const across = Math.ceil(Math.sqrt(charts))
  const block: Record<string, Block> = {}
  const free: string[] = []
  for (let n = 0; n < steps; n++) {
    const [chart, i] = [Math.floor(n / per), n % per]
    const decision = i % 5 === 4
    const [shape, md] = decision ? (['diamond', `Passed ${n}?`] as const) : (['box', `Step ${n}`] as const)
    const size = nodeSize(shape, md)
    const to: Link[] = []
    if (i + 1 < per && n + 1 < steps) to.push(decision ? { node: `n${n + 1}`, label: 'yes' } : { node: `n${n + 1}` })
    if (decision && i >= 2) to.push({ node: `n${n - 2}`, label: 'no' })
    const id = `n${n}`
    block[id] = { id, r: 1, type: 'node', page, x: (chart % across) * 9000 + Math.round((5000 - size.w) / 2), y: Math.floor(chart / across) * (per * 3600 + 6000) + i * 3600, w: size.w, h: size.h, shape, md, ...(to.length > 0 ? { to } : {}) } as Block
    free.push(id)
  }
  return { ...doc, rev: 1, page: { [page]: { ...doc.page[page]!, free } }, block: Blocks.of(block) }
}

/** A canvas of `cards` cards of words, in groups of `per`, each joined to the next. */
function bigCanvas(cards: number, per: number): Doc {
  const doc = createDoc({ canvas: true, title: `A canvas of ${cards} cards` })
  const page = doc.pages[0]!
  const groups = Math.ceil(cards / per)
  const across = Math.ceil(Math.sqrt(groups))
  const block: Record<string, Block> = {}
  const free: string[] = []
  for (let g = 0; g < groups; g++) {
    block[`g${g}`] = { id: `g${g}`, r: 1, type: 'area', page, x: (g % across) * 9000, y: Math.floor(g / across) * (per * 4500 + 3000), w: 7500, h: per * 4500 + 500, name: `Group ${g}` }
    free.push(`g${g}`)
  }
  for (let n = 0; n < cards; n++) {
    const [g, i] = [Math.floor(n / per), n % per]
    const kids = [
      { id: `h${n}`, r: 1, type: 'text', parent: `f${n}`, role: 'h3', indent: 0, md: `Card ${n}` },
      { id: `p${n}`, r: 1, type: 'text', parent: `f${n}`, role: 'p', indent: 0, md: 'A line of **words** on it, long enough to run on to a second line of the card.' },
      { id: `t${n}`, r: 1, type: 'text', parent: `f${n}`, role: 'todo', indent: 0, md: 'One thing to do', ...(n % 2 === 0 ? { done: true } : {}) },
    ] as Block[]
    for (const kid of kids) block[kid.id] = kid
    const id = `f${n}`
    const size = cardSize(kids as Parameters<typeof cardSize>[0])
    block[id] = { id, r: 1, type: 'frame', page, x: (g % across) * 9000 + 500, y: Math.floor(g / across) * (per * 4500 + 3000) + 500 + i * 4500, w: size.w, h: size.h, kids: kids.map((kid) => kid.id), ...(i + 1 < per && n + 1 < cards ? { to: [{ node: `f${n + 1}`, ...(i === 0 ? { label: 'then' } : {}) }] } : {}) } as Block
    free.push(id)
  }
  return { ...doc, rev: 1, page: { [page]: { ...doc.page[page]!, free } }, block: Blocks.of(block) }
}

const folder = mkdtempSync(join(tmpdir(), 'shellnote-perf-'))
const file = join(folder, 'big.shellnote')
writeFileSync(file, pack(args.canvas ? bigCanvas(STEPS, PER) : bigBoard(STEPS, PER)))
// What a flowchart calls a step is a card on a canvas: where each is drawn, and where its words are typed.
const [ONE, SHAPE, TYPING] = args.canvas ? ['card', '.nw-frame', '.nw-frame .ProseMirror-focused'] : ['step', '.nw-step path', '.nw-step-words[data-typing]']
const DRAWN = args.canvas ? '.nw-frame' : '.nw-step'

const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  for (let run = 0; run < RUNS; run++) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    // The page's own file dialog stands aside, so the file is given through the browser's.
    await context.addInitScript(() => void Reflect.deleteProperty(window, 'showOpenFilePicker'))
    const page: Page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Performance.enable')
    const busyNow = async (): Promise<number> => ((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration')?.value ?? 0) * 1000
    const frame = (): Promise<unknown> => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const busy = async (what: string, count: number, act: (i: number) => Promise<void>): Promise<void> => {
      const each: number[] = []
      for (let i = 0; i < count; i++) {
        const before = await busyNow()
        await act(i)
        await frame()
        each.push((await busyNow()) - before)
      }
      console.log(`${what}: ${(each.reduce((a, b) => a + b, 0) / count).toFixed(1)} ms each (longest ${Math.max(...each).toFixed(1)} ms, ${count} times)`)
    }
    /** The main thread's time in the 1.5 s after a change: the library keeps the note 0.4 s after the last one. */
    const keeping = async (): Promise<void> => {
      const before = await busyNow()
      await page.waitForTimeout(1500)
      console.log(`  then the note kept: ${((await busyNow()) - before).toFixed(1)} ms in the 1.5 s after`)
    }

    await page.goto(`${BASE}/`)
    await page.locator('.home').waitFor()
    const t = Date.now()
    const chooser = page.waitForEvent('filechooser')
    await page.keyboard.press('Control+o')
    await (await chooser).setFiles(file)
    await page.locator(`div.nw-board ${DRAWN}`).first().waitFor({ timeout: 300_000 })
    await frame()
    const drawn = async (): Promise<string> => `${await page.locator(DRAWN).count()} ${ONE}s and ${await page.locator('.nw-link').count()} links drawn`
    const zoomShown = (): Promise<string | null> => page.locator('.sh-status').getByRole('button', { name: 'Zoom', exact: true }).textContent()
    console.log(`${STEPS} ${ONE}s opened from a file and drawn, the whole board in view: ${Date.now() - t} ms (at ${await zoomShown()}, ${await drawn()})`)

    /** A line run in the terminal, which is then closed. */
    const terminal = async (line: string): Promise<void> => {
      await page.keyboard.press('Control+Shift+P')
      const box = page.getByRole('textbox', { name: 'Terminal line' })
      const outputs = page.locator('.nw-terminal-out')
      const before = await outputs.count()
      await box.fill(line)
      await box.press('Enter')
      await outputs.nth(before).waitFor()
      await box.press('Escape')
    }
    /** The middle of the step drawn nearest the middle of the view. */
    const stepNearMiddle = async (): Promise<{ x: number; y: number }> => {
      const area = (await page.locator('div.nw-board').boundingBox())!
      const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 }
      return page.evaluate(([at, shape]) => {
        let best = at
        let far = Infinity
        for (const path of document.querySelectorAll(`div.nw-board ${shape}`)) {
          const r = path.getBoundingClientRect()
          const c = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
          const d = Math.hypot(c.x - at.x, c.y - at.y)
          if (d < far) [best, far] = [c, d]
        }
        return best
      }, [middle, SHAPE!] as const)
    }
    const area = (await page.locator('div.nw-board').boundingBox())!
    await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
    await busy('the wheel, the whole board in view', 10, (i) => page.mouse.wheel(0, i % 2 === 0 ? 40 : -40))

    await terminal('screen.zoom percent=100')
    await frame()
    console.log(`at 100 %: ${await drawn()}`)
    await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
    await busy('the wheel, at 100 %', 20, (i) => page.mouse.wheel(0, i % 2 === 0 ? 40 : -40))
    await busy('Ctrl and the wheel, about 100 %', 20, async (i) => {
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, i % 2 === 0 ? -60 : 60)
      await page.keyboard.up('Control')
    })
    const from = await stepNearMiddle()
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await busy(`a ${ONE} dragged, each move`, 10, (i) => page.mouse.move(from.x + 8 * (i + 1), from.y + 3 * (i + 1)))
    await busy(`the ${ONE} let go`, 1, () => page.mouse.up())
    await keeping()
    const words = await stepNearMiddle()
    await page.mouse.dblclick(words.x, words.y)
    await page.locator(`div.nw-board ${TYPING}`).waitFor({ state: 'attached' })
    await busy(`a letter typed in a ${ONE}`, 10, () => page.keyboard.type('x'))
    await keeping()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    // A step taken away first, so that a board as full as a note may be still takes one added.
    const gone = await stepNearMiddle()
    await page.mouse.click(gone.x, gone.y)
    await busy(`a ${ONE} taken away (Delete)`, 1, () => page.keyboard.press('Delete'))
    await keeping()
    const after = await stepNearMiddle()
    await page.mouse.click(after.x, after.y)
    await busy(`a ${ONE} added after the chosen one (Tab)`, 1, () => page.keyboard.press('Tab'))
    await page.keyboard.press('Escape')
    await keeping()
    await busy('undo (Ctrl+Z)', 1, () => page.keyboard.press('Control+z'))
    await keeping()
    await context.close()
  }
} finally {
  await browser.close()
  rmSync(folder, { recursive: true, force: true })
}
