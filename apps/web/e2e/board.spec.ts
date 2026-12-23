// A board on the screen: made by its command, a flowchart drawn on it by board.draw, its steps and links drawn; the
// whole board in view, from the board's row and from the Zoom menu; a step chosen and moved, its middle on a dot of the
// paper and its links coming with it, placed freely with Alt held, sized from a corner and moved by the arrow keys,
// each undone, and let go with Escape; two chosen moved by a drag of one, and a click on one choosing it alone; a link
// and a step taken out, each undone, a step that led one way leaving the step before it joined to the step after it;
// zoom about the pointer with Ctrl and
// the wheel; the board moved with Space held and by the wheel; the view found again where it was left; and far out,
// words too small to read drawn as grey bars. Made with
// the mouse and the keys: steps drawn with the Step tool and their words typed in place, Tab, links drawn by a drag (to
// a step, and to the bare board, where a step of the shape it left is made), the chosen step's and link's buttons (the
// link's way, line and arrow), the points where links join and their switch, and text boxes typed, moved and sized.
// Made with the pen: its row in the board's row's place, a shape held still a step, a line from a step to another a
// link, writing on a step moving with it, each undone.
import { expect, test, type Locator, type Page } from './fixtures.js'
import { penRow, zoomShown } from './shell.js'

/** Lines typed into the terminal, which is then closed, so it covers nothing. */
async function terminal(page: Page, ...lines: string[]): Promise<void> {
  await page.keyboard.press('Control+Shift+P')
  const box = page.getByRole('textbox', { name: 'Terminal line' })
  const outputs = page.locator('.nw-terminal-out')
  for (const line of lines) {
    const before = await outputs.count()
    await box.fill(line)
    await box.press('Enter')
    await expect(outputs).toHaveCount(before + 1)
  }
  await box.press('Escape')
}

const CHART = ['board.draw', 'flowchart TD', '  A([Start]) --> B[Write the **draft**] --> C[Review] --> D{Passed?}', '  D -->|yes| E([Publish])', '  D -->|no| B', 'end'].join('\n')

/** A drag with the mouse, in small steps, as a hand makes it. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 8): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps })
  await page.mouse.up()
}

/** The middle of what a locator shows on the screen. */
async function middleOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** A step's middle, in millimetres on the board, from where it is drawn. */
const stepMiddle = (step: Locator): Promise<{ x: number; y: number }> =>
  step.evaluate((el) => {
    const style = (el as HTMLElement).style
    return { x: parseFloat(style.left) + parseFloat(style.width) / 2, y: parseFloat(style.top) + parseFloat(style.height) / 2 }
  })

/** On a dot of the paper: a whole number of 5 mm. */
const onDot = (mm: number): boolean => Math.abs(mm / 5 - Math.round(mm / 5)) < 1e-6

type At = { x: number; y: number }

/** Write with the pen through points on the screen, as a hand does: pressed at the first, let go at the last; held still first, when asked. */
async function penStroke(page: Page, points: readonly At[], hold?: () => Promise<void>): Promise<void> {
  await page.mouse.move(points[0]!.x, points[0]!.y)
  await page.mouse.down()
  for (const at of points.slice(1)) await page.mouse.move(at.x, at.y)
  if (hold) await hold()
  await page.mouse.up()
}

/** A line between two points, a point every 8 pixels. */
function lineOf(from: At, to: At): At[] {
  const n = Math.max(2, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8))
  return Array.from({ length: n + 1 }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }))
}

/** Round some corners and back to the first, as a shape is drawn. */
const roundOf = (corners: readonly At[]): At[] => corners.flatMap((at, i) => lineOf(at, corners[(i + 1) % corners.length]!).slice(i === 0 ? 0 : 1))

/** The board's ink, each block as the step it is written on, or null for the bare board. */
const inkOn = (page: Page): Promise<(string | null)[]> =>
  page.evaluate(() => window.__shellnote!.doc.block.list().flatMap((block) => (block.type === 'ink' ? [(block as { on?: string }).on ?? null] : [])))

/** Whether the pen's live layers, over the board, show anything. */
const liveInk = (page: Page): Promise<boolean> =>
  page.locator('canvas.nw-live-ink').evaluateAll((canvases) =>
    canvases.some((canvas) => {
      const c = canvas as HTMLCanvasElement
      const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return true
      return false
    }),
  )

test('a board shows its flowchart, its steps are chosen, moved and taken out, and it moves and zooms', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="How a post is published"')
  const board = page.locator('div.nw-board')
  await expect(board).toBeVisible()
  const row = page.getByRole('toolbar', { name: 'Board' })
  await expect(row).toBeVisible()

  // A flowchart drawn from its Mermaid: its steps, their words, its links and their words.
  await terminal(page, CHART)
  const steps = board.locator('.nw-step')
  await expect(steps).toHaveCount(5)
  await expect(board.locator('.nw-step', { hasText: 'Write the draft' }).locator('strong')).toHaveText('draft')
  await expect(board.locator('.nw-step[data-shape="diamond"]')).toHaveCount(1)
  await expect(board.locator('.nw-link')).toHaveCount(5)
  await expect(board.locator('.nw-link-words text')).toHaveText(['yes', 'no'])
  await expect(page.locator('.sh-status')).toContainText('5 steps')

  // The whole board in view.
  await row.getByRole('button', { name: 'The whole board' }).click()
  for (const step of await steps.all()) await expect(step.locator('path')).toBeInViewport()
  const whole = await zoomShown(page).textContent()

  // A step chosen and moved: its links come with it, its middle on a 5 mm dot; Undo puts it back.
  const review = board.locator('.nw-step', { hasText: 'Review' })
  const id = await review.getAttribute('data-id')
  const line = board.locator(`.nw-link[data-to="${id}"] .nw-link-line`)
  const left = (): Promise<string> => review.evaluate((el) => (el as HTMLElement).style.left)
  const was = { left: await left(), d: await line.getAttribute('d') }
  const shape = (await review.locator('path').boundingBox())!
  const from = { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x - 150, from.y + 10, { steps: 6 })
  await page.mouse.up()
  await expect.poll(left).not.toBe(was.left)
  expect(await line.getAttribute('d')).not.toBe(was.d)
  await expect(board.locator('.nw-chosen')).toHaveCount(1)
  const middle = await review.evaluate((el) => parseFloat((el as HTMLElement).style.left) + parseFloat((el as HTMLElement).style.width) / 2)
  expect(Math.abs(middle / 5 - Math.round(middle / 5))).toBeLessThan(1e-6)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(left).toBe(was.left)

  // With Alt held, it goes where it is let go, off the dots: dragged across to halfway between two; Undo puts it back.
  const placedFrom = await stepMiddle(review)
  const perMm = await board.evaluate((el) => (96 / 25.4) * parseFloat((el as HTMLElement).style.getPropertyValue('--nw-zoom')))
  const across = 27.5 - (((placedFrom.x % 5) + 5) % 5)
  const grip = await middleOf(review.locator('path'))
  await page.keyboard.down('Alt')
  await drag(page, grip, { x: grip.x + across * perMm, y: grip.y })
  await page.keyboard.up('Alt')
  await expect.poll(async () => Math.abs((await stepMiddle(review)).x - (placedFrom.x + across))).toBeLessThan(1)
  const placed = await stepMiddle(review)
  expect(Math.abs((((placed.x % 5) + 5) % 5) - 2.5)).toBeLessThan(1)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(left).toBe(was.left)

  // Sized from a corner: made larger, it keeps the size it is given, and Undo puts it back; dragged smaller than its
  // words, it keeps the room its words need.
  const sizeOf = (): Promise<number[]> => review.evaluate((el) => [parseFloat((el as HTMLElement).style.width), parseFloat((el as HTMLElement).style.height)])
  const fitted = await sizeOf()
  const corner = board.locator('.nw-board-corner[data-corner="se"]')
  const out = await middleOf(corner)
  await drag(page, out, { x: out.x + 60, y: out.y + 30 })
  await expect.poll(async () => (await sizeOf())[0]!).toBeGreaterThan(fitted[0]! + 10)
  expect((await sizeOf())[1]!).toBeGreaterThan(fitted[1]! + 5)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(sizeOf).toEqual(fitted)
  const inward = await middleOf(corner)
  await drag(page, inward, { x: inward.x - 200, y: inward.y - 100 })
  await page.evaluate(() => new Promise<number>((done) => requestAnimationFrame(done)))
  expect(await sizeOf()).toEqual(fitted)

  // The arrow keys move it 1 mm, with Shift 5 mm, each undone; Escape lets go of it.
  const top = (): Promise<number> => review.evaluate((el) => parseFloat((el as HTMLElement).style.top))
  const spot = { x: parseFloat(was.left), y: await top() }
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => parseFloat(await left())).toBeCloseTo(spot.x + 1, 5)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(left).toBe(was.left)
  await page.keyboard.press('Shift+ArrowDown')
  await expect.poll(top).toBeCloseTo(spot.y + 5, 5)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(top).toBeCloseTo(spot.y, 5)
  await expect(board.locator('.nw-chosen')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(board.locator('.nw-chosen')).toHaveCount(0)

  // Two steps chosen, the second with Shift: a drag of one moves both; then a click on one, let go without moving,
  // chooses it alone; Undo puts both back.
  const write = board.locator('.nw-step', { hasText: 'Write the draft' })
  const writeLeft = (): Promise<string> => write.evaluate((el) => (el as HTMLElement).style.left)
  const wasWrite = await writeLeft()
  await review.locator('path').click()
  await write.locator('path').click({ modifiers: ['Shift'] })
  await expect(board.locator('.nw-chosen')).toHaveCount(2)
  const both = await middleOf(review.locator('path'))
  await drag(page, both, { x: both.x - 150, y: both.y + 10 })
  await expect.poll(left).not.toBe(was.left)
  await expect.poll(writeLeft).not.toBe(wasWrite)
  await expect(board.locator('.nw-chosen')).toHaveCount(2)
  await review.locator('path').click()
  await expect(board.locator('.nw-chosen')).toHaveCount(1)
  expect(await page.evaluate(() => [...window.__shellnote!.store.selection.blocks])).toEqual([id])
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(left).toBe(was.left)
  await expect.poll(writeLeft).toBe(wasWrite)
  await page.keyboard.press('Escape')
  await expect(board.locator('.nw-chosen')).toHaveCount(0)

  // A link chosen by its words and taken out with Delete; a step taken out, its links with it; each undone.
  await board.locator('.nw-link-words', { hasText: 'no' }).locator('rect').click()
  await expect(board.locator('.nw-link[data-chosen]')).toHaveCount(1)
  await page.keyboard.press('Delete')
  await expect(board.locator('.nw-link')).toHaveCount(4)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect(board.locator('.nw-link')).toHaveCount(5)
  await board.locator('.nw-step', { hasText: 'Publish' }).locator('path').click()
  await page.keyboard.press('Delete')
  await expect(steps).toHaveCount(4)
  await expect(board.locator('.nw-link')).toHaveCount(4)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect(steps).toHaveCount(5)

  // A step that led one way taken out: the step before it leads on to where it led, in the same undo step.
  const joined = board.locator(`.nw-link[data-from="${await write.getAttribute('data-id')}"][data-to="${await board.locator('.nw-step[data-shape="diamond"]').getAttribute('data-id')}"]`)
  await expect(joined).toHaveCount(0)
  await review.locator('path').click()
  await page.keyboard.press('Delete')
  await expect(steps).toHaveCount(4)
  await expect(board.locator('.nw-link')).toHaveCount(4)
  await expect(joined).toHaveCount(1)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect(steps).toHaveCount(5)
  await expect(board.locator('.nw-link')).toHaveCount(5)
  await expect(joined).toHaveCount(0)

  // Ctrl and the wheel zoom about the pointer: the step under it stays under it, and grows.
  const start = board.locator('.nw-step', { hasText: 'Start' }).locator('path')
  const before = (await start.boundingBox())!
  const at = { x: before.x + before.width / 2, y: before.y + before.height / 2 }
  const shown = await zoomShown(page).textContent()
  await page.mouse.move(at.x, at.y)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -300)
  await page.keyboard.up('Control')
  await expect(zoomShown(page)).not.toHaveText(shown!)
  await expect.poll(async () => (await start.boundingBox())!.width).toBeGreaterThan(before.width * 1.2)
  const zoomed = (await start.boundingBox())!
  expect(Math.abs(zoomed.x + zoomed.width / 2 - at.x)).toBeLessThan(3)
  expect(Math.abs(zoomed.y + zoomed.height / 2 - at.y)).toBeLessThan(3)

  // Space held and a drag on the bare board moves it, choosing nothing.
  const area = (await board.boundingBox())!
  const bare = { x: area.x + 20, y: area.y + area.height - 20 }
  await page.mouse.click(bare.x, bare.y)
  await page.keyboard.down('Space')
  await page.mouse.move(bare.x, bare.y)
  await page.mouse.down()
  await page.mouse.move(bare.x + 80, bare.y - 40, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  await expect.poll(async () => Math.round((await start.boundingBox())!.x - zoomed.x)).toBe(80)
  await expect(board.locator('.nw-chosen')).toHaveCount(0)

  // The wheel alone moves the board up and down, and with Shift across.
  const rolled = (await start.boundingBox())!
  const moved = async (): Promise<{ x: number; y: number }> => {
    const now = (await start.boundingBox())!
    return { x: Math.round(now.x - rolled.x), y: Math.round(now.y - rolled.y) }
  }
  await page.mouse.move(bare.x + 40, bare.y - 40)
  await page.mouse.wheel(0, 100)
  await expect.poll(async () => (await moved()).y).toBeLessThan(-50)
  expect((await moved()).x).toBe(0)
  const down = (await moved()).y
  await page.keyboard.down('Shift')
  await page.mouse.wheel(0, 100)
  await page.keyboard.up('Shift')
  await expect.poll(async () => (await moved()).x).toBeLessThan(-50)
  expect((await moved()).y).toBe(down)

  // The Zoom menu's The whole board: all of it in view again, at the zoom it was shown at the first time.
  await zoomShown(page).click()
  await page.getByRole('menuitem', { name: 'The whole board' }).click()
  await expect(zoomShown(page)).toHaveText(whole!)
  for (const step of await steps.all()) await expect(step.locator('path')).toBeInViewport()

  // Opened again, the board shows as it was left.
  const left2 = await zoomShown(page).textContent()
  await page.waitForTimeout(500)
  await page.reload()
  await expect(board.locator('.nw-step')).toHaveCount(5)
  await expect(zoomShown(page)).toHaveText(left2!)
})

test('far out, the words of steps and links too small to read are thin grey bars, and closer in words again', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="Far out"', CHART)
  const board = page.locator('div.nw-board')
  await expect(board.locator('.nw-step')).toHaveCount(5)
  // At 30 % a step's letters would be under 5 pixels: each step's one line of words a bar, each link's words one too.
  await terminal(page, 'screen.zoom percent=30')
  await expect(board.locator('.nw-step-bar')).toHaveCount(5)
  await expect(board.locator('.nw-step-words span')).toHaveCount(0)
  await expect(board.locator('.nw-link-words .nw-link-bar')).toHaveCount(2)
  await expect(board.locator('.nw-link-words text')).toHaveCount(0)
  // At 50 %, words again.
  await terminal(page, 'screen.zoom percent=50')
  await expect(board.locator('.nw-step-bar')).toHaveCount(0)
  await expect(board.locator('.nw-step', { hasText: 'Write the draft' })).toHaveCount(1)
  await expect(board.locator('.nw-link-words text')).toHaveText(['yes', 'no'])
})

for (const [type, one, kind] of [
  ['board', '.nw-step', 'step'],
  ['canvas', '.nw-frame', 'card'],
] as const)
  test(`one thing taken out of a ${type} leaves every other as it was drawn, none made again`, async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.home')).toBeVisible()
    await terminal(page, `note.new type=${type} name="Kept"`, ...['First', 'Second', 'Third', 'Fourth'].map((words) => `board.add\n${words}\nend`))
    const drawn = page.locator(`div.nw-board ${one}`)
    await expect(drawn).toHaveCount(4)
    // A mark on each element itself, which one made again would not have.
    await drawn.evaluateAll((all) => all.forEach((element) => Object.assign(element, { marked: true })))
    const marked = () => drawn.evaluateAll((all) => all.map((element) => (element as unknown as { marked?: true }).marked === true))
    await terminal(page, `block.remove block="the ${kind} First"`)
    await expect(drawn).toHaveCount(3)
    expect(await marked()).toEqual([true, true, true])
    await page.keyboard.press('Control+z')
    await expect(drawn).toHaveCount(4)
    // The one that came back is new; the others are still the same.
    expect((await marked()).filter(Boolean)).toHaveLength(3)
  })

test('a board’s commands work from the terminal, and the note menu has no pages for a board', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="Plan"', 'board.add\nPlan the week\nend', 'board.add after="the step Plan" shape=decision\nDone?\nend')
  const board = page.locator('div.nw-board')
  await expect(board.locator('.nw-step')).toHaveCount(2)
  await expect(board.locator('.nw-step[data-shape="diamond"]')).toHaveText('Done?')
  await expect(board.locator('.nw-link')).toHaveCount(1)
  await terminal(page, 'board.link from="Done?" to="Plan the week" label=no', 'board.look block="the diamond" colour=red')
  await expect(board.locator('.nw-link')).toHaveCount(2)
  await expect(board.locator('.nw-step[data-shape="diamond"]')).toHaveAttribute('data-coloured', '')
  // A board stays a board: the menu offers no kind and no page size, and a kind is refused with what to do.
  await page.getByRole('button', { name: 'This note', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Kind' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Page' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Shift+P')
  const box = page.getByRole('textbox', { name: 'Terminal line' })
  await box.fill('note.kind type=sketch')
  await box.press('Enter')
  await expect(page.locator('.nw-terminal-out').last()).toContainText('a board stays a board')
})

test('the Step tool draws steps and links, their words typed where they are, and Tab adds the next', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="Made by hand"')
  const board = page.locator('div.nw-board')
  const row = page.getByRole('toolbar', { name: 'Board' })
  await expect(row).toBeVisible()
  const area = (await board.boundingBox())!
  const steps = board.locator('.nw-step')
  const links = board.locator('.nw-link')

  // A drag on the bare board draws a box over the box dragged, its middle on a dot; the caret goes into it.
  await row.getByRole('button', { name: 'Step', exact: true }).click()
  await expect(board).toHaveAttribute('data-tool', 'step')
  await drag(page, { x: area.x + 260, y: area.y + 90 }, { x: area.x + 420, y: area.y + 160 })
  await expect(steps).toHaveCount(1)
  await page.keyboard.type('Start')
  await page.keyboard.press('Enter')
  await expect(steps.first()).toHaveText('Start')
  const first = await stepMiddle(steps.first())
  expect(onDot(first.x) && onDot(first.y)).toBe(true)
  // With the Step tool in hand, every step shows its four points.
  await expect(board.locator('.nw-point[data-step]')).toHaveCount(4)

  // A drag from the step let go on the bare board: a step of the same shape there, joined, the caret in it.
  const start = steps.first().locator('path')
  const from = await middleOf(start)
  await drag(page, from, { x: from.x, y: from.y + 170 })
  await expect(steps).toHaveCount(2)
  await expect(links).toHaveCount(1)
  await page.keyboard.type('Write the draft')
  await page.keyboard.press('Enter')
  await expect(board.locator('.nw-step', { hasText: 'Write the draft' })).toHaveCount(1)

  // Tab, the new step chosen: the next step after it, chosen, the caret in its words.
  await page.keyboard.press('Tab')
  await expect(steps).toHaveCount(3)
  await page.keyboard.type('Passed?')
  await page.keyboard.press('Enter')
  await expect(links).toHaveCount(2)

  // The chosen step's buttons: its shape from a menu opened by a click, its colour.
  await row.getByRole('button', { name: 'Select', exact: true }).click()
  const passed = board.locator('.nw-step', { hasText: 'Passed?' })
  await passed.locator('path').click()
  await row.getByRole('button', { name: 'Shape', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Diamond: a decision' }).click()
  await expect(passed).toHaveAttribute('data-shape', 'diamond')
  await row.getByRole('button', { name: 'Colour', exact: true }).click()
  await page.getByRole('radiogroup', { name: "The step's colour" }).getByRole('radio', { name: 'Blue' }).click()
  await expect(passed).toHaveAttribute('data-coloured', '')

  // A link drawn from the chosen step's point back to the second step: while it is dragged only a straight line shows,
  // with the point it will join marked and no step to come; let go, code runs it.
  await expect(board.locator('.nw-point[data-step]')).toHaveCount(4)
  const draft = board.locator('.nw-step', { hasText: 'Write the draft' })
  const point = await middleOf(board.locator('.nw-point[data-point="left"]'))
  const target = await middleOf(draft.locator('path'))
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 10 })
  await expect(board.locator('.nw-drag-line')).toHaveCount(1)
  await expect(board.locator('.nw-point[data-marked]')).toHaveCount(1)
  await expect(steps).toHaveCount(3)
  await page.mouse.up()
  await expect(links).toHaveCount(3)
  await expect(board.locator('.nw-drag-line')).toHaveCount(0)
  const back = board.locator(`.nw-link[data-from="${await passed.getAttribute('data-id')}"][data-to="${await draft.getAttribute('data-id')}"]`)
  await expect(back).toHaveCount(1)
  // One undo step: the link goes, and comes back.
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect(links).toHaveCount(2)
  await row.getByRole('button', { name: 'Redo' }).click()
  await expect(links).toHaveCount(3)

  // A double-click types a step's words in place; Escape ends, the step still chosen; Undo takes the words back.
  await start.dblclick()
  await page.keyboard.press('End')
  await page.keyboard.type(' here')
  await page.keyboard.press('Escape')
  await expect(steps.first()).toHaveText('Start here')
  await expect(board.locator('.nw-chosen')).toHaveCount(1)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect(steps.first()).toHaveText('Start')
  // Enter types the chosen step's words too.
  await start.click()
  await page.keyboard.press('Enter')
  await page.keyboard.press('End')
  await page.keyboard.type(' now')
  await page.keyboard.press('Enter')
  await expect(steps.first()).toHaveText('Start now')

  // With the Step tool, a click on the bare board makes a step of the usual size there: a box 34 mm by 15 mm.
  await row.getByRole('button', { name: 'Step', exact: true }).click()
  await page.mouse.click(area.x + area.width - 200, area.y + area.height - 120)
  await expect(steps).toHaveCount(4)
  await page.keyboard.type('Alone')
  await page.keyboard.press('Enter')
  const alone = board.locator('.nw-step', { hasText: 'Alone' })
  await expect(alone).toHaveAttribute('data-shape', 'box')
  expect(await alone.evaluate((el) => [(el as HTMLElement).style.width, (el as HTMLElement).style.height])).toEqual(['34mm', '15mm'])
})

test("a chosen link's buttons, its end moved to another step, and the points where links join", async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="Links"', CHART)
  const board = page.locator('div.nw-board')
  const row = page.getByRole('toolbar', { name: 'Board' })
  await row.getByRole('button', { name: 'The whole board' }).click()
  const id = (words: string): Promise<string | null> => board.locator('.nw-step', { hasText: words }).getAttribute('data-id')
  const [start, draft, passed] = [await id('Start'), await id('Write the draft'), await id('Passed?')]

  // Pointing at a step shows its four points; a click chooses it, and they stay.
  const review = board.locator('.nw-step', { hasText: 'Review' }).locator('path')
  const near = await middleOf(review)
  await page.mouse.move(near.x, near.y)
  await expect(board.locator('.nw-point[data-step]')).toHaveCount(4)
  await review.click()
  await expect(board.locator('.nw-point[data-step]')).toHaveCount(4)

  // The link "no" chosen: its buttons in the row, a point at each end, none in its middle.
  await board.locator('.nw-link-words', { hasText: 'no' }).locator('rect').click()
  const no = board.locator(`.nw-link[data-from="${passed}"][data-to="${draft}"]`)
  await expect(no).toHaveAttribute('data-chosen', '')
  await expect(board.locator('.nw-point[data-end]')).toHaveCount(2)
  await expect(board.locator('.nw-point[data-step]')).toHaveCount(0)
  // Its way: straight, one line from step to step; curved; its line thick, then dotted; no arrow.
  const path = no.locator('.nw-link-line')
  await row.getByRole('radio', { name: 'Straight' }).click()
  await expect(path).toHaveAttribute('d', /^M[^LC]+L[^LC]+$/u)
  await row.getByRole('radio', { name: 'Curved' }).click()
  await expect(path).toHaveAttribute('d', /^M[^LC]+C[^LC]+$/u)
  await expect(row.getByRole('radio', { name: 'Curved' })).toHaveAttribute('aria-checked', 'true')
  await row.getByRole('radio', { name: 'Thick' }).click()
  await expect(no).toHaveAttribute('data-line', 'thick')
  await row.getByRole('radio', { name: 'Dotted' }).click()
  await expect(no).toHaveAttribute('data-line', 'dotted')
  await row.getByRole('button', { name: 'Arrow' }).click()
  await expect(no.locator('.nw-link-line')).not.toHaveAttribute('marker-end', /url/u)
  const words = row.getByRole('textbox', { name: 'Words' })
  await words.fill('try again')
  await words.press('Enter')
  await expect(no.locator('.nw-link-words text')).toHaveText('try again')

  // Its arrow end dragged onto Start: the link leads there, its words and look kept.
  await drag(page, await middleOf(board.locator('.nw-point[data-end="to"]')), await middleOf(board.locator('.nw-step', { hasText: 'Start' }).locator('path')))
  const moved = board.locator(`.nw-link[data-from="${passed}"][data-to="${start}"]`)
  await expect(moved).toHaveCount(1)
  await expect(no).toHaveCount(0)
  await expect(moved).toHaveAttribute('data-line', 'dotted')
  await expect(moved.locator('.nw-link-line')).toHaveAttribute('d', /^M[^LC]+C[^LC]+$/u)
  await expect(moved.locator('.nw-link-line')).not.toHaveAttribute('marker-end', /url/u)
  await expect(moved.locator('.nw-link-words text')).toHaveText('try again')
  // Removed by its button, and back with Undo.
  await row.getByRole('button', { name: 'Remove the link' }).click()
  await expect(moved).toHaveCount(0)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect(moved).toHaveCount(1)

  // The switch off: no points anywhere, and a link is still drawn with the Step tool from a step to a step.
  await terminal(page, 'settings.points on=false')
  await review.click()
  await expect(board.locator('.nw-chosen')).toHaveCount(1)
  await expect(board.locator('.nw-point')).toHaveCount(0)
  await row.getByRole('button', { name: 'Step', exact: true }).click()
  await expect(board.locator('.nw-point')).toHaveCount(0)
  await drag(page, await middleOf(board.locator('.nw-step', { hasText: 'Publish' }).locator('path')), await middleOf(board.locator('.nw-step', { hasText: 'Start' }).locator('path')))
  await expect(board.locator(`.nw-link[data-to="${start}"]`)).toHaveCount(2)
  await terminal(page, 'settings.points on=true')
  await expect(board.locator('.nw-point[data-step]').first()).toBeVisible()

  // With the Step tool, a link drawn from the diamond and let go on the bare board: a diamond there, joined from it, the
  // caret in its words.
  const diamond = await middleOf(board.locator(`.nw-step[data-id="${passed}"]`).locator('path'))
  await drag(page, diamond, { x: diamond.x - 220, y: diamond.y })
  const made = board.locator(`.nw-step[data-shape="diamond"]:not([data-id="${passed}"])`)
  await expect(made).toHaveCount(1)
  await page.keyboard.type('Ask again')
  await page.keyboard.press('Enter')
  await expect(made).toHaveText('Ask again')
  await expect(board.locator(`.nw-link[data-from="${passed}"][data-to="${await made.getAttribute('data-id')}"]`)).toHaveCount(1)
})

test('the arrow does what is under it: a step pointed at shows its points, a chosen step takes typing, a double-click on the bare board makes a step, and the pointer says what a press will do', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="Pointed at"', CHART)
  const board = page.locator('div.nw-board')
  const row = page.getByRole('toolbar', { name: 'Board' })
  await row.getByRole('button', { name: 'The whole board' }).click()
  await expect(board).toHaveAttribute('data-tool', 'select')
  const id = (words: string): Promise<string | null> => board.locator('.nw-step', { hasText: words }).getAttribute('data-id')
  const [start, review] = [await id('Start'), await id('Review')]
  const reviewStep = board.locator(`.nw-step[data-id="${review}"]`)
  const area = (await board.boundingBox())!
  // Bare board: the foot of the view at its left, away from the chart laid out down the middle.
  const bare = { x: area.x + 60, y: area.y + area.height - 60 }
  const steps = await board.locator('.nw-step').count()
  const links = await board.locator('.nw-link').count()

  // Pointed at, a step shows its four points, and nothing ahead of a drag: no line, no step or link to come.
  await page.mouse.move(bare.x, bare.y)
  await expect(board.locator('.nw-point')).toHaveCount(0)
  const reviewAt = await middleOf(reviewStep.locator('path'))
  await page.mouse.move(reviewAt.x, reviewAt.y)
  await expect(board.locator(`.nw-point[data-step="${review}"]`)).toHaveCount(4)
  await expect(board.locator('.nw-drag-line, .nw-marquee, .nw-point[data-marked]')).toHaveCount(0)
  await expect(board.locator('.nw-step')).toHaveCount(steps)
  // Pointed away, they go.
  await page.mouse.move(bare.x, bare.y)
  await expect(board.locator('.nw-point')).toHaveCount(0)

  // The pointer says what a press does: a step moves, its words too; a point draws a link; a link is chosen; the bare
  // board is the arrow.
  await page.mouse.move(reviewAt.x, reviewAt.y)
  const cursor = (locator: Locator): Promise<string> => locator.evaluate((el) => getComputedStyle(el).cursor)
  expect(await cursor(reviewStep.locator('path'))).toBe('move')
  expect(await cursor(reviewStep.locator('.nw-step-words'))).toBe('move')
  expect(await cursor(board.locator(`.nw-point[data-step="${review}"]`).first())).toBe('crosshair')
  expect(await cursor(board.locator('.nw-link-hit').first())).toBe('pointer')
  expect(await cursor(board)).toBe('default')

  // From the right point of the step pointed at to another step: the two joined, one undo step.
  const right = board.locator(`.nw-point[data-step="${review}"][data-point="right"]`)
  await drag(page, await middleOf(right), await middleOf(board.locator(`.nw-step[data-id="${start}"]`).locator('path')))
  await expect(board.locator(`.nw-link[data-from="${review}"][data-to="${start}"]`)).toHaveCount(1)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect(board.locator('.nw-link')).toHaveCount(links)

  // Chosen with a click, a step takes what is typed, at the end of its words; Enter ends it; one undo takes it back.
  await reviewStep.locator('path').click()
  await page.keyboard.type('ed twice')
  await page.keyboard.press('Enter')
  await expect(reviewStep).toHaveText('Reviewed twice')
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect(reviewStep).toHaveText('Review')

  // A double-click on the bare board: a step of the shape last used, about the spot, the caret in its words.
  await page.mouse.dblclick(bare.x, bare.y)
  await expect(board.locator('.nw-step')).toHaveCount(steps + 1)
  await page.keyboard.type('Made here')
  await page.keyboard.press('Enter')
  const made = board.locator('.nw-step', { hasText: 'Made here' })
  await expect(made).toHaveAttribute('data-shape', 'box')
  const box = (await made.locator('path').boundingBox())!
  expect(bare.x > box.x && bare.x < box.x + box.width && bare.y > box.y && bare.y < box.y + box.height).toBe(true)
})

test('the Text tool puts a text box on the board, and the box is typed in, moved and sized', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="Words on a board"')
  const board = page.locator('div.nw-board')
  const row = page.getByRole('toolbar', { name: 'Board' })
  const area = (await board.boundingBox())!

  // A click with the Text tool: a text box there, the caret in it; while it is typed in, the row for words.
  await row.getByRole('button', { name: 'Text', exact: true }).click()
  await page.mouse.click(area.x + 300, area.y + 150)
  await page.keyboard.type('Remember the deadline')
  const box = board.locator('.nw-frame', { hasText: 'Remember the deadline' })
  await expect(box).toHaveCount(1)
  await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible()
  await expect(row).toHaveCount(0)
  // Escape: typing stops, the box is chosen, the board's row is back.
  await page.keyboard.press('Escape')
  await expect(row).toBeVisible()
  await expect(board.locator('.nw-chosen')).toHaveCount(1)

  // With Select, the box is moved by a drag.
  await row.getByRole('button', { name: 'Select', exact: true }).click()
  const left = (): Promise<number> => box.evaluate((el) => parseFloat((el as HTMLElement).style.left))
  const was = await left()
  const at = await middleOf(box)
  await drag(page, at, { x: at.x + 80, y: at.y + 40 })
  await expect.poll(left).toBeGreaterThan(was + 10)
  // Sized across by a corner: narrower, its words wrap onto two lines and it grows taller.
  const width = (): Promise<number> => box.evaluate((el) => parseFloat((el as HTMLElement).style.width))
  const tall = (await box.boundingBox())!.height
  const wide = await width()
  const corner = await middleOf(board.locator('.nw-board-corner[data-corner="se"]'))
  await drag(page, corner, { x: corner.x - 110, y: corner.y })
  await expect.poll(width).toBeLessThan(wide - 20)
  await expect.poll(async () => (await box.boundingBox())!.height).toBeGreaterThan(tall * 1.5)
  // A double-click types in it again.
  await box.dblclick()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' on Friday')
  await expect(box).toContainText('Remember the deadline on Friday')
})

test('an area that prints as a page: drawn round a chart and named, its steps reached as before, moved by its name alone, sized, taken away, each undone', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="Weeks"', CHART)
  const board = page.locator('div.nw-board')
  const row = page.getByRole('toolbar', { name: 'Board' })
  const steps = board.locator('.nw-step')
  await expect(steps).toHaveCount(5)
  const stepsAt = (): Promise<string[]> => steps.evaluateAll((all) => all.map((el) => `${(el as HTMLElement).style.left},${(el as HTMLElement).style.top}`))
  const placed = await stepsAt()

  // The Area tool: a drag over most of the view draws an area, chosen, its name ready to type. Its corners stay clear of
  // the board's own buttons at the view's foot.
  const view = (await board.boundingBox())!
  await row.getByRole('button', { name: 'Area', exact: true }).click()
  await drag(page, { x: view.x + 60, y: view.y + 60 }, { x: view.x + view.width * 0.7, y: view.y + view.height * 0.75 })
  const name = page.getByRole('textbox', { name: "The area's name" })
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('Area 1')
  await name.fill('Week 1')
  await name.press('Enter')
  const area = board.locator('.nw-area')
  await expect(area).toHaveCount(1)
  await expect(area.locator('.nw-area-name')).toHaveText('Week 1')
  // Nothing under it moved, and the status line counts no words of it.
  expect(await stepsAt()).toEqual(placed)
  await expect(page.locator('.sh-status')).toContainText('5 steps')

  // With Select, a step inside it is chosen by a click, as on the bare board.
  await row.getByRole('button', { name: 'Select', exact: true }).click()
  const review = steps.filter({ hasText: 'Review' })
  await review.click()
  await expect(board.locator('.nw-chosen')).toHaveCount(1)
  const leftOf = (el: Element): string => (el as HTMLElement).style.left
  expect(await board.locator('.nw-chosen').evaluate(leftOf)).toBe(await review.evaluate(leftOf))

  // Dragged by its name, the area moves and nothing inside it does; undone, it is back.
  const left = (): Promise<number> => area.evaluate((el) => parseFloat((el as HTMLElement).style.left))
  const was = await left()
  const label = await middleOf(area.locator('.nw-area-name'))
  await drag(page, label, { x: label.x - 120, y: label.y })
  await expect.poll(left).toBeLessThan(was - 10)
  expect(await stepsAt()).toEqual(placed)
  await page.keyboard.press('Control+z')
  await expect.poll(left).toBe(was)

  // Chosen by its name, sized by a corner; a double-click on its name types it again.
  await area.locator('.nw-area-name').click()
  const width = (): Promise<number> => area.evaluate((el) => parseFloat((el as HTMLElement).style.width))
  const wide = await width()
  const corner = await middleOf(board.locator('.nw-board-corner[data-corner="se"]'))
  await drag(page, corner, { x: corner.x - 80, y: corner.y })
  await expect.poll(width).toBeLessThan(wide - 10)
  await area.locator('.nw-area-name').dblclick()
  await expect(name).toBeFocused()
  await name.fill('Week one')
  await name.press('Enter')
  await expect(area.locator('.nw-area-name')).toHaveText('Week one')

  // Taken away with Delete, what was in it stays; undone, the area is back.
  await area.locator('.nw-area-name').click()
  await page.keyboard.press('Delete')
  await expect(area).toHaveCount(0)
  await expect(steps).toHaveCount(5)
  await page.keyboard.press('Control+z')
  await expect(area).toHaveCount(1)

  // board: area draws one round the steps chosen, named by its words.
  await steps.filter({ hasText: 'Publish' }).click()
  await terminal(page, 'board.area\nWeek 2\nend')
  await expect(board.locator('.nw-area-name', { hasText: 'Week 2' })).toHaveCount(1)
})

test('a board prints whole on one page, then by its areas, each on a page of its own in reading order, and only the one chosen', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  // The print window is the browser's: here its pages are only drawn.
  await page.evaluate(() => {
    window.print = () => undefined
  })
  await terminal(page, 'note.new type=board name="Printed"', CHART, 'screen.zoom step=fit')
  const board = page.locator('div.nw-board')
  const steps = board.locator('.nw-step')
  await expect(steps).toHaveCount(5)
  const sheets = page.locator('.nw-print .nw-print-page')
  const closePrint = async (): Promise<void> => {
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    await expect(page.locator('.nw-print')).toHaveCount(0)
  }

  // No area: the whole board on one page, every step on it, no area's outline.
  await terminal(page, 'note.print')
  await expect(sheets).toHaveCount(1)
  await expect(sheets.locator('.nw-step')).toHaveCount(5)
  await expect(sheets.locator('.nw-area')).toHaveCount(0)
  await closePrint()

  // Two areas, drawn bottom one first: each prints on a page of its own, top to bottom, what lies in it on it.
  await steps.filter({ hasText: 'Publish' }).click()
  await terminal(page, 'board.area\nThe end\nend')
  await steps.filter({ hasText: 'Start' }).click()
  await steps.filter({ hasText: 'Write the' }).click({ modifiers: ['Shift'] })
  await terminal(page, 'board.area\nThe start\nend')
  await page.keyboard.press('Escape')
  await terminal(page, 'note.print')
  await expect(sheets).toHaveCount(2)
  await expect(sheets.nth(0).locator('.nw-step', { hasText: 'Start' })).toHaveCount(1)
  await expect(sheets.nth(0).locator('.nw-step', { hasText: 'Publish' })).toHaveCount(0)
  await expect(sheets.nth(1).locator('.nw-step', { hasText: 'Publish' })).toHaveCount(1)
  // Each names its sheet for the printer: A4, upright or turned.
  expect(await page.locator('.nw-print style').textContent()).toMatch(/size: (210mm 297mm|297mm 210mm); margin: 0;/u)
  await closePrint()

  // One area chosen, by its name: only it prints.
  await board.locator('.nw-area-name', { hasText: 'The end' }).click()
  await terminal(page, 'note.print')
  await expect(sheets).toHaveCount(1)
  await expect(sheets.locator('.nw-step', { hasText: 'Publish' })).toHaveCount(1)
  await closePrint()
})

test("a board's row is set in Customise, and the board's part goes back as it started", async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'bar.button tools=board button=hand on=false', 'bar.button tools=board button=tidy on=true position=2', 'note.new type=board name="My row"')
  const row = page.getByRole('toolbar', { name: 'Board' })
  await expect(row.getByRole('button', { name: 'Move the board' })).toHaveCount(0)
  await expect(row.getByRole('button').nth(1)).toHaveAccessibleName('Tidy the flowchart')
  // Taken out, the Hand waits under the row's More.
  await row.getByRole('button', { name: 'More', exact: true }).click()
  await expect(page.getByRole('menuitemradio', { name: 'Move the board' })).toBeVisible()
  await page.keyboard.press('Escape')
  // Select always stays.
  await page.keyboard.press('Control+Shift+P')
  const line = page.getByRole('textbox', { name: 'Terminal line' })
  await line.fill('bar.button tools=board button=select on=false')
  await line.press('Enter')
  await expect(page.locator('.nw-terminal-out').last()).toContainText('Select always stays')
  await line.press('Escape')
  await terminal(page, 'layout.reset part=board')
  await expect(row.getByRole('button', { name: 'Move the board' })).toBeVisible()
  await expect(row.getByRole('button').nth(1)).toHaveAccessibleName('Move the board')
})

test('writing on a board with a rest at its end stays as written: a line or a curve held still is no step, and is not straightened; a small o neither, a big ring a step', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="Written on"')
  const board = page.locator('div.nw-board')
  await page.getByRole('toolbar', { name: 'Board' }).getByRole('button', { name: 'Pen', exact: true }).click()
  await expect(board).toHaveAttribute('data-tool', 'pen')
  const area = (await board.boundingBox())!
  const hold = (): Promise<void> => page.clock.runFor(700)
  // A ring round x, y, so many millimetres across on the screen, closing on itself.
  const ring = (x: number, y: number, mm: number): { x: number; y: number }[] => {
    const r = (mm * 96) / 25.4 / 2
    return Array.from({ length: 37 }, (_, i) => ({ x: x + r * Math.cos((i / 36) * 2 * Math.PI), y: y + r * Math.sin((i / 36) * 2 * Math.PI) }))
  }
  // The l, the c and the o of a word, each with the pen resting before it lifts: the o 5 mm across.
  await penStroke(page, lineOf({ x: area.x + 200, y: area.y + 100 }, { x: area.x + 204, y: area.y + 190 }), hold)
  await penStroke(page, Array.from({ length: 33 }, (_, i) => ({ x: area.x + 300 - 30 * Math.sin((i / 32) * Math.PI), y: area.y + 100 + (90 * i) / 32 })), hold)
  await penStroke(page, ring(area.x + 360, area.y + 160, 5), hold)
  const strokes = (): Promise<{ shape: string | null; straight: boolean; points: number }[]> =>
    page.evaluate(() =>
      window.__shellnote!.doc.block
        .list()
        .filter((block) => block.type === 'ink')
        .flatMap((block) => (block as unknown as { strokes: { pts: number[]; shape?: { kind: string }; straight?: true }[] }).strokes.map((stroke) => ({ shape: stroke.shape?.kind ?? null, straight: stroke.straight === true, points: stroke.pts.length / 3 }))),
    )
  await expect.poll(async () => (await strokes()).length).toBe(3)
  for (const stroke of await strokes()) {
    expect(stroke).toMatchObject({ shape: null, straight: false })
    // As it was drawn, not two ends of a line.
    expect(stroke.points).toBeGreaterThan(2)
  }
  await expect(board.locator('.nw-step')).toHaveCount(0)
  // A ring drawn 15 mm across with a rest at its end is a step, as it always was.
  await penStroke(page, ring(area.x + 500, area.y + 160, 15), hold)
  await expect(board.locator('.nw-step')).toHaveCount(1)
  expect(await strokes()).toHaveLength(3)
})

test('the pen on a board: a shape held still becomes a step, a line from a step to another a link, writing on a step moves with it, each undone', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=board name="Drawn with the pen"')
  const board = page.locator('div.nw-board')
  const row = page.getByRole('toolbar', { name: 'Board' })
  const steps = board.locator('.nw-step')
  const links = board.locator('.nw-link')
  const area = (await board.boundingBox())!
  const hold = (): Promise<void> => page.clock.runFor(700)

  // The pen from the board's row: the pen's row in its place, with the board's Select and Hand, no Type, and Picture,
  // as in the board's row.
  await row.getByRole('button', { name: 'Pen', exact: true }).click()
  const pens = penRow(page)
  await expect(pens).toHaveAccessibleName('Pen')
  await expect(row).toHaveCount(0)
  await expect(board).toHaveAttribute('data-tool', 'pen')
  await expect(pens.getByRole('button', { name: 'Move the board', exact: true })).toBeVisible()
  await expect(pens.getByRole('button', { name: 'Type', exact: true })).toHaveCount(0)
  await expect(pens.getByRole('button', { name: 'Picture', exact: true })).toBeEnabled()

  // A rectangle held still: a box over it, and no ink; one undo gives back the stroke as drawn, redo the box.
  const left = area.x + 220
  await penStroke(page, roundOf([{ x: left, y: area.y + 80 }, { x: left + 200, y: area.y + 80 }, { x: left + 200, y: area.y + 160 }, { x: left, y: area.y + 160 }]), hold)
  await expect(steps).toHaveCount(1)
  await expect(steps.first()).toHaveAttribute('data-shape', 'box')
  expect(await inkOn(page)).toEqual([])
  // The shape the pen held is gone from its live layer at once: never shown with the step it became.
  expect(await liveInk(page)).toBe(false)
  const first = await steps.first().getAttribute('data-id')
  await pens.getByRole('button', { name: 'Undo' }).click()
  await expect(steps).toHaveCount(0)
  await expect.poll(() => inkOn(page)).toEqual([null])
  await pens.getByRole('button', { name: 'Redo' }).click()
  await expect(steps).toHaveCount(1)
  // A second below it.
  await penStroke(page, roundOf([{ x: left, y: area.y + 300 }, { x: left + 200, y: area.y + 300 }, { x: left + 200, y: area.y + 380 }, { x: left, y: area.y + 380 }]), hold)
  await expect(steps).toHaveCount(2)
  const second = await steps.nth(1).getAttribute('data-id')

  // A line from the first to the second: a link from the first, the line gone; one undo gives the line back as ink.
  const [a, b] = [(await steps.nth(0).locator('path').boundingBox())!, (await steps.nth(1).locator('path').boundingBox())!]
  await penStroke(page, lineOf({ x: a.x + a.width / 2, y: a.y + a.height - 8 }, { x: b.x + b.width / 2 + 6, y: b.y + 8 }))
  await expect(board.locator(`.nw-link[data-from="${first}"][data-to="${second}"]`)).toHaveCount(1)
  expect(await inkOn(page)).toEqual([])
  expect(await liveInk(page)).toBe(false)
  await pens.getByRole('button', { name: 'Undo' }).click()
  await expect(links).toHaveCount(0)
  await expect.poll(() => inkOn(page)).toEqual([null])
  await pens.getByRole('button', { name: 'Redo' }).click()
  await expect(links).toHaveCount(1)

  // Words written on the first step: its ink.
  const word = Array.from({ length: 16 }, (_, i) => ({ x: a.x + 70 + i * 4, y: a.y + a.height / 2 + (i % 2 === 0 ? -8 : 8) }))
  await penStroke(page, word)
  await expect.poll(() => inkOn(page)).toEqual([first])

  // With Select, the first step dragged right: its writing comes with it and its link follows; one undo puts all back.
  await pens.getByRole('button', { name: 'Select', exact: true }).click()
  await expect(row).toBeVisible()
  const writing = board.locator('.nw-board-ink')
  const line = board.locator('.nw-link .nw-link-line')
  const was = { x: (await writing.boundingBox())!.x, d: await line.getAttribute('d') }
  await drag(page, { x: a.x + 12, y: a.y + 12 }, { x: a.x + 172, y: a.y + 12 })
  await expect.poll(async () => (await writing.boundingBox())!.x).toBeGreaterThan(was.x + 100)
  expect(await line.getAttribute('d')).not.toBe(was.d)
  await row.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => Math.round((await writing.boundingBox())!.x - was.x)).toBe(0)
  await expect(line).toHaveAttribute('d', was.d!)
  // The step taken out with Delete: its writing and its link go with it.
  await steps.first().locator('path').click({ position: { x: 10, y: 10 } })
  await page.keyboard.press('Delete')
  await expect(steps).toHaveCount(1)
  await expect(links).toHaveCount(0)
  expect(await inkOn(page)).toEqual([])
})
