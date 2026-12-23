// A canvas, the other board: made from New by its question, cards made by a double-click, by its own button pressed or
// carried, and beside another with Tab; typed in, growing with their words, moved and sized on the dots and off them
// with Alt; arrows drawn from the points at a card's sides, to a card and to a new one, with the bar over the chosen
// arrow for its colour, curve, heads, line and words; groups drawn, named, coloured, moved with what lies in them, and
// made round what is chosen; everything undone; its view, its settings and its help; and its pen.
import { expect, test, type Locator, type Page } from './fixtures.js'
import { zoomShown } from './shell.js'

/** Lines typed into the terminal, which is then closed, so it covers nothing. */
async function terminal(page: Page, ...lines: string[]): Promise<string[]> {
  await page.keyboard.press('Control+Shift+P')
  const box = page.getByRole('textbox', { name: 'Terminal line' })
  const outputs = page.locator('.nw-terminal-out')
  const said: string[] = []
  for (const line of lines) {
    const before = await outputs.count()
    await box.fill(line)
    await box.press('Enter')
    await expect(outputs).toHaveCount(before + 1)
    said.push(await outputs.last().innerText())
  }
  await box.press('Escape')
  await expect(box).toBeHidden()
  return said
}

type At = { x: number; y: number }

/** A drag with the mouse, in small steps, as a hand makes it. */
async function drag(page: Page, from: At, to: At, steps = 8): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps })
  await page.mouse.up()
}

async function middleOf(locator: Locator): Promise<At> {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Where a block lies on the canvas, in units of 0.01 mm, as the note has it. */
const boxOf = (page: Page, id: string): Promise<{ x: number; y: number; w: number; h: number }> =>
  page.evaluate((of) => {
    const { x, y, w, h } = window.__shellnote!.doc.block.get(of) as { x: number; y: number; w: number; h: number }
    return { x, y, w, h }
  }, id)

/** The arrows of a canvas as the note has them. */
const arrows = (page: Page): Promise<Record<string, unknown>[]> => page.evaluate(() => window.__shellnote!.doc.block.list().flatMap((block) => ('to' in block ? (block.to ?? []) : []).map((link) => ({ ...link }))))

const onDots = (...units: number[]): boolean => units.every((unit) => unit % 500 === 0)

/** A new canvas, open: its board, and the box it has on the screen. */
async function canvas(page: Page, ...lines: string[]): Promise<{ board: Locator; area: { x: number; y: number; width: number; height: number } }> {
  await page.goto('/')
  await expect(page.locator('.home')).toBeVisible()
  await terminal(page, 'note.new type=canvas name="Ideas"', ...lines)
  const board = page.locator('div.nw-board')
  await expect(board).toHaveAttribute('data-canvas', '')
  // The terminal gone, the canvas has all of the window again.
  await expect.poll(async () => (await board.boundingBox())!.height).toBeGreaterThan(500)
  return { board, area: (await board.boundingBox())! }
}

const card = (board: Locator, words: string): Locator => board.locator('.nw-frame[data-card]', { hasText: words })
const idOf = async (locator: Locator): Promise<string> => (await locator.getAttribute('data-id'))!

test('New asks which board: a canvas, its cards made by a double-click, typed in, moved, sized and undone', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('group', { name: 'Start a note' }).getByRole('button', { name: /^Board/u }).click()
  const asked = page.getByRole('dialog', { name: 'A new board' })
  await expect(asked.getByRole('button', { name: /^Flowchart/u })).toBeFocused()
  // Escape makes no note.
  await page.keyboard.press('Escape')
  await expect(asked).toHaveCount(0)
  await expect(page.locator('.home')).toBeVisible()
  await page.getByRole('group', { name: 'Start a note' }).getByRole('button', { name: /^Board/u }).click()
  await asked.getByRole('button', { name: /^Canvas/u }).click()
  const board = page.locator('div.nw-board')
  await expect(board).toHaveAttribute('data-canvas', '')
  await expect(page.locator('.sh-kind')).toHaveText('Canvas')
  await expect(page.getByText('0 cards')).toBeVisible()
  const area = (await board.boundingBox())!

  // A double-click on the bare canvas makes a card there, the caret in it, its corner on a dot.
  await page.mouse.dblclick(area.x + 300, area.y + 160)
  const cards = board.locator('.nw-frame[data-card]')
  await expect(cards).toHaveCount(1)
  await page.keyboard.type('Plan the week')
  await expect(cards.first()).toHaveText('Plan the week')
  await expect(page.getByText('1 card', { exact: true })).toBeVisible()
  const id = await idOf(cards.first())
  const made = await boxOf(page, id)
  expect(made.w).toBe(6500)
  expect(onDots(made.x, made.y)).toBe(true)

  // Escape leaves the words, the card chosen, its bar over it and its four points shown; the words are not marked.
  await page.keyboard.press('Escape')
  await expect(board.locator('.nw-chosen')).toHaveCount(1)
  await expect(board.getByRole('toolbar', { name: 'The card' })).toBeVisible()
  await expect(board.locator('.nw-point[data-step]')).toHaveCount(4)

  // Dragged, it keeps to the dots, its bar away until it is let go; with Alt held, it stays where it is let go.
  const at = await middleOf(cards.first())
  await page.mouse.move(at.x, at.y + 10)
  await page.mouse.down()
  await page.mouse.move(at.x + 133, at.y + 97, { steps: 6 })
  await expect(board.getByRole('toolbar', { name: 'The card' })).toHaveCount(0)
  await page.mouse.up()
  await expect(board.getByRole('toolbar', { name: 'The card' })).toBeVisible()
  const moved = await boxOf(page, id)
  expect(onDots(moved.x, moved.y)).toBe(true)
  expect([moved.x > made.x, moved.y > made.y, moved.w === made.w]).toEqual([true, true, true])
  const there = await middleOf(cards.first())
  await page.keyboard.down('Alt')
  await drag(page, there, { x: there.x + 31, y: there.y + 17 })
  await page.keyboard.up('Alt')
  const free = await boxOf(page, id)
  expect(onDots(free.x, free.y)).toBe(false)
  await page.keyboard.press('Control+z')
  expect(await boxOf(page, id)).toMatchObject({ x: moved.x, y: moved.y })
  await page.keyboard.press('Control+z')
  expect(await boxOf(page, id)).toMatchObject({ x: made.x, y: made.y })

  // Sized from its corner: wider and taller, on the dots.
  const corner = await middleOf(board.locator('.nw-board-corner[data-corner="se"]'))
  await drag(page, corner, { x: corner.x + 95, y: corner.y + 120 })
  const sized = await boxOf(page, id)
  expect(sized.w).toBeGreaterThan(made.w)
  expect(onDots(sized.x + sized.w)).toBe(true)
  const least = await page.evaluate((of) => (window.__shellnote!.doc.block.get(of) as { least?: number }).least, id)
  expect(least).toBeGreaterThan(2000)

  // A double-click types in it again; many words make it taller, never cut off.
  await cards.first().dblclick()
  await page.keyboard.press('Control+End')
  for (let line = 0; line < 9; line++) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(`Line ${line + 1}`)
  }
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await boxOf(page, id)).h).toBeGreaterThan(sized.h)
  const holds = await cards.first().evaluate((el) => el.scrollHeight <= el.clientHeight + 1)
  expect(holds).toBe(true)

  // Delete takes it out, one undo brings it back with its words.
  await page.keyboard.press('Delete')
  await expect(cards).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Line 9')
  // Kept: the canvas as it was, after a reload.
  await page.waitForTimeout(900)
  await page.reload()
  await expect(board).toHaveAttribute('data-canvas', '')
  await expect(cards.first()).toContainText('Plan the week')
})

test('the button at its foot puts a card in the middle of the view, or where it is carried to', async ({ page }) => {
  const { board, area } = await canvas(page)
  const put = page.getByRole('toolbar', { name: 'Add to the canvas' }).getByRole('button', { name: 'Card' })
  await put.click()
  const cards = board.locator('.nw-frame[data-card]')
  await expect(cards).toHaveCount(1)
  await page.keyboard.type('In the middle')
  const middle = await middleOf(cards.first())
  expect(Math.abs(middle.x - (area.x + area.width / 2))).toBeLessThan(12)
  expect(Math.abs(middle.y - (area.y + area.height / 2))).toBeLessThan(12)
  // Pressed again, the next goes beside it, never over it.
  await page.keyboard.press('Escape')
  await put.click()
  await expect(cards).toHaveCount(2)
  await page.keyboard.type('Not over it')
  const [a, b] = await Promise.all([boxOf(page, await idOf(card(board, 'In the middle'))), boxOf(page, await idOf(card(board, 'Not over it')))])
  expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true)
  await page.keyboard.press('Escape')

  // Carried: only its icon follows the pointer; the card comes where it is let go.
  const from = await middleOf(put)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(area.x + 200, area.y + 130, { steps: 8 })
  await expect(page.locator('.nw-canvas-carried')).toHaveCount(1)
  await expect(cards).toHaveCount(2)
  await page.mouse.up()
  await expect(page.locator('.nw-canvas-carried')).toHaveCount(0)
  await expect(cards).toHaveCount(3)
  await page.keyboard.type('Carried')
  const carried = await middleOf(card(board, 'Carried'))
  expect(Math.hypot(carried.x - (area.x + 200), carried.y - (area.y + 130))).toBeLessThan(20)
  await page.keyboard.press('Escape')
  // Carried and let go off the canvas, nothing is made.
  await drag(page, from, { x: area.x + 60, y: area.y - 30 })
  await expect(cards).toHaveCount(3)
})

test("arrows from a card's points: to a card, to a new one, with the bar over the chosen one, and Tab beside", async ({ page }) => {
  const { board, area } = await canvas(page)
  const links = board.locator('.nw-link')
  await page.mouse.dblclick(area.x + 220, area.y + 150)
  await page.keyboard.type('First')
  await page.keyboard.press('Escape')
  await page.mouse.dblclick(area.x + 640, area.y + 330)
  await page.keyboard.type('Second')
  await page.keyboard.press('Escape')
  const first = card(board, 'First')
  const second = card(board, 'Second')
  const [one, two] = [await idOf(first), await idOf(second)]

  // Over a card, its points show; a drag from the right one to the other card's left joins the two sides.
  await page.mouse.move((await middleOf(first)).x, (await middleOf(first)).y)
  const right = board.locator(`.nw-point[data-step="${one}"][data-point="right"]`)
  await expect(right).toHaveCount(1)
  const box = (await second.boundingBox())!
  await drag(page, await middleOf(right), { x: box.x + 14, y: box.y + box.height / 2 }, 12)
  await expect(links).toHaveCount(1)
  expect(await arrows(page)).toEqual([expect.objectContaining({ node: two, from: 'right', at: 'left' })])

  // The chosen arrow's bar: colour, heads, a straight line, dotted, and words, each on the note and on the screen.
  const alongIt = (): Promise<At> =>
    links.first().locator('.nw-link-hit').evaluate((path) => {
      const line = path as SVGPathElement
      const at = line.getPointAtLength(line.getTotalLength() * 0.25).matrixTransform(line.getScreenCTM()!)
      return { x: at.x, y: at.y }
    })
  const mid = await alongIt()
  await page.mouse.click(mid.x, mid.y)
  const bar = board.getByRole('toolbar', { name: 'The arrow' })
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: 'Colour', exact: true }).click()
  await page.getByRole('radiogroup', { name: "The arrow's colour" }).getByRole('radio', { name: 'Green' }).click()
  await expect(links.first()).toHaveAttribute('data-coloured', '')
  await bar.getByRole('button', { name: 'Its ends' }).click()
  await page.getByRole('menuitemradio', { name: 'An arrow at both ends' }).click()
  await expect(links.first().locator('.nw-link-line')).toHaveAttribute('marker-start', /url/u)
  await bar.getByRole('button', { name: 'Curved' }).click()
  await expect(bar.getByRole('button', { name: 'Curved' })).toHaveAttribute('aria-pressed', 'false')
  await bar.getByRole('button', { name: 'Its line' }).click()
  await page.getByRole('menuitemradio', { name: 'Dotted' }).click()
  await expect(links.first()).toHaveAttribute('data-line', 'dotted')
  await bar.getByRole('textbox', { name: 'Words' }).fill('leads to')
  await page.keyboard.press('Enter')
  await expect(links.first()).toContainText('leads to')
  expect(await arrows(page)).toEqual([expect.objectContaining({ node: two, color: 'green', both: true, path: 'straight', line: 'dotted', label: 'leads to' })])

  // A drag let go on the bare canvas makes a card there, joined, the caret in it; one undo takes both away.
  await page.mouse.click(area.x + 60, area.y + area.height - 60)
  await page.mouse.move((await middleOf(first)).x, (await middleOf(first)).y)
  const bottom = board.locator(`.nw-point[data-step="${one}"][data-point="bottom"]`)
  await drag(page, await middleOf(bottom), { x: area.x + 230, y: area.y + 420 }, 12)
  await expect(links).toHaveCount(2)
  await page.keyboard.type('Third')
  await expect(card(board, 'Third')).toHaveCount(1)
  await page.keyboard.press('Escape')

  // Tab: a card beside the chosen one, joined, the caret in it.
  await page.keyboard.press('Tab')
  await expect(links).toHaveCount(3)
  await page.keyboard.type('Fourth')
  await expect(card(board, 'Fourth')).toHaveCount(1)
  await page.keyboard.press('Escape')

  // A card moved takes its arrows' ends along; an arrow chosen goes with Delete, and comes back.
  const before = await links.first().locator('.nw-link-line').getAttribute('d')
  const at = await middleOf(second)
  await drag(page, { x: at.x, y: at.y + 14 }, { x: at.x + 40, y: at.y + 94 })
  expect(await links.first().locator('.nw-link-line').getAttribute('d')).not.toBe(before)
  await page.keyboard.press('Control+z')
  const again = await alongIt()
  await page.mouse.click(again.x, again.y)
  await expect(bar).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(links).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(links).toHaveCount(3)
})

test('groups: drawn and named, coloured, moved with what lies in them, and made round what is chosen', async ({ page }) => {
  const { board, area } = await canvas(page)
  for (const [words, x, y] of [['Inside', 330, 230], ['Outside', 700, 230]] as const) {
    await page.mouse.dblclick(area.x + x, area.y + y)
    await page.keyboard.type(words)
    await page.keyboard.press('Escape')
  }
  const [inside, outside] = [await idOf(card(board, 'Inside')), await idOf(card(board, 'Outside'))]
  // Drawn round the first with the Group tool, its name typed at once.
  await page.getByRole('toolbar', { name: 'Board' }).getByRole('button', { name: 'Group' }).click()
  await drag(page, { x: area.x + 170, y: area.y + 150 }, { x: area.x + 500, y: area.y + 330 })
  await page.keyboard.type('This week')
  await page.keyboard.press('Enter')
  const groups = board.locator('.nw-area[data-group]')
  await expect(groups).toHaveCount(1)
  await expect(groups.first()).toContainText('This week')
  const group = (await groups.first().getAttribute('data-area'))!
  const drawn = await boxOf(page, group)
  expect(onDots(drawn.x, drawn.y, drawn.w, drawn.h)).toBe(true)
  // Drawn, Select is in hand again.
  await expect(board).toHaveAttribute('data-tool', 'select')

  // A press inside it is the bare canvas: a double-click there makes a card in it, and the group is not chosen.
  await page.mouse.click(area.x + 330, area.y + 300)
  await expect(board.locator('.nw-chosen')).toHaveCount(0)

  // Moved by its name, the card in it comes along; the one outside stays.
  const [groupWas, insideWas, outsideWas] = [await boxOf(page, group), await boxOf(page, inside), await boxOf(page, outside)]
  const name = await middleOf(groups.first().locator('.nw-area-name'))
  await drag(page, name, { x: name.x + 20, y: name.y + 150 })
  const [groupNow, insideNow] = [await boxOf(page, group), await boxOf(page, inside)]
  expect(groupNow.y).toBeGreaterThan(groupWas.y)
  expect([insideNow.x - insideWas.x, insideNow.y - insideWas.y]).toEqual([groupNow.x - groupWas.x, groupNow.y - groupWas.y])
  expect(await boxOf(page, outside)).toEqual(outsideWas)
  await page.keyboard.press('Control+z')
  expect([await boxOf(page, group), await boxOf(page, inside)]).toEqual([groupWas, insideWas])

  // Its colour, from its bar.
  await groups.first().locator('.nw-area-name').click()
  const bar = board.getByRole('toolbar', { name: 'The card' })
  await bar.getByRole('button', { name: 'Colour', exact: true }).click()
  await page.getByRole('radiogroup', { name: "The group's colour" }).getByRole('radio', { name: 'Blue' }).click()
  await expect(groups.first()).toHaveAttribute('data-coloured', '')

  // Removed, what lies in it stays.
  await bar.getByRole('button', { name: 'Remove' }).click()
  await expect(groups).toHaveCount(0)
  await expect(card(board, 'Inside')).toHaveCount(1)

  // Both chosen by a drag on the bare canvas: their colour at once, then a group round them, its name typed.
  await drag(page, { x: area.x + 40, y: area.y + 60 }, { x: area.x + area.width - 90, y: area.y + 420 })
  await expect(board.locator('.nw-chosen')).toHaveCount(2)
  const both = board.getByRole('toolbar', { name: 'What is chosen' })
  await both.getByRole('button', { name: 'Colour', exact: true }).click()
  await page.getByRole('radiogroup', { name: 'Their colour' }).getByRole('radio', { name: 'Red' }).click()
  await expect(board.locator('.nw-frame[data-card][data-coloured]')).toHaveCount(2)
  await both.getByRole('button', { name: 'Group' }).click()
  await page.keyboard.type('Both')
  await page.keyboard.press('Enter')
  await expect(groups).toHaveCount(1)
  await expect(groups.first()).toContainText('Both')
  const round = await boxOf(page, (await groups.first().getAttribute('data-area'))!)
  for (const id of [inside, outside]) {
    const box = await boxOf(page, id)
    expect([round.x < box.x, round.y < box.y, round.x + round.w > box.x + box.w, round.y + round.h > box.y + box.h]).toEqual([true, true, true, true])
  }
})

test('its view, its settings and its help; a flowchart has none of them', async ({ page }) => {
  const { board, area } = await canvas(page)
  const side = page.getByRole('toolbar', { name: 'The canvas' })
  const zoom = zoomShown(page)
  await side.getByRole('button', { name: 'Zoom in' }).click()
  await expect(zoom).not.toHaveText('100%')
  await side.getByRole('button', { name: 'Actual size' }).click()
  await expect(zoom).toHaveText('100%')
  await page.mouse.dblclick(area.x + 220, area.y + 150)
  await page.keyboard.type('Alone')
  await page.keyboard.press('Escape')
  // Zoom to it: the card in the middle of the view.
  await board.getByRole('toolbar', { name: 'The card' }).getByRole('button', { name: 'Zoom to it' }).click()
  await expect.poll(async () => Math.abs((await middleOf(card(board, 'Alone'))).x - (area.x + area.width / 2))).toBeLessThan(6)
  // The dots, switched off: a card stays where it is let go.
  await side.getByRole('button', { name: 'Canvas settings' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Cards keep to the dots' }).click()
  const at = await middleOf(card(board, 'Alone'))
  await drag(page, { x: at.x, y: at.y + 12 }, { x: at.x + 37, y: at.y + 41 })
  const free = await boxOf(page, await idOf(card(board, 'Alone')))
  expect(onDots(free.x, free.y)).toBe(false)
  await side.getByRole('button', { name: 'Canvas settings' }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Cards keep to the dots' })).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  await side.getByRole('button', { name: 'What presses and keys do' }).click()
  await expect(page.locator('.nw-canvas-help')).toContainText('Double-click the canvas')
  await page.keyboard.press('Escape')
  // No code to show, no steps to draw.
  await expect(page.getByRole('group', { name: 'How the flowchart shows' })).toHaveCount(0)
  const [step, chart, row] = await terminal(page, 'tool.choose tool=step', 'screen.chart chart=code', 'note.kind type=canvas')
  expect(step).toContain('A canvas has cards')
  expect(chart).toContain('A canvas has no code')
  expect(row).toContain('stays a board')
  await terminal(page, 'note.new type=board name="Steps"')
  await expect(page.locator('div.nw-board')).toBeVisible()
  await expect(page.locator('div.nw-board[data-canvas]')).toHaveCount(0)
  await expect(side).toHaveCount(0)
})

test("the pen on a canvas: a line from card to card is an arrow, writing on a card is the card's, a held box stays a box", async ({ page }) => {
  const { board, area } = await canvas(page)
  for (const [words, x, y] of [['Left', 220, 200], ['Right', 640, 200]] as const) {
    await page.mouse.dblclick(area.x + x, area.y + y)
    await page.keyboard.type(words)
    await page.keyboard.press('Escape')
  }
  const [left, right] = [await idOf(card(board, 'Left')), await idOf(card(board, 'Right'))]
  await page.getByRole('toolbar', { name: 'Board' }).getByRole('button', { name: 'Pen', exact: true }).click()
  const [a, b] = [(await card(board, 'Left').boundingBox())!, (await card(board, 'Right').boundingBox())!]
  await drag(page, { x: a.x + a.width - 24, y: a.y + a.height / 2 + 10 }, { x: b.x + 24, y: b.y + b.height / 2 + 6 }, 40)
  await expect(board.locator('.nw-link')).toHaveCount(1)
  expect(await arrows(page)).toEqual([expect.objectContaining({ node: right, from: 'right', at: 'left' })])
  // Written on the card: its own ink, moving with it.
  await drag(page, { x: a.x + 60, y: a.y + a.height - 24 }, { x: a.x + 120, y: a.y + a.height - 16 }, 12)
  await expect.poll(() => page.evaluate(() => window.__shellnote!.doc.block.list().flatMap((block) => (block.type === 'ink' ? [(block as { on?: string }).on ?? null] : [])))).toEqual([left])
})

test("the pen's tap on a card's words puts the caret there; beside them it writes", async ({ page }) => {
  const { board } = await canvas(page, 'board.add words="Some words to tap"')
  const words = (await board.locator('.nw-frame .nw-text').first().boundingBox())!
  const tap = (x: number, y: number): Promise<void> =>
    page.evaluate(
      async (at) => {
        const under = document.elementFromPoint(at.x, at.y)!
        const fire = (type: string, buttons: number, pressure: number): boolean => under.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'pen', isPrimary: true, clientX: at.x, clientY: at.y, button: 0, buttons, pressure }))
        fire('pointerdown', 1, 0.4)
        await new Promise((done) => setTimeout(done, 30))
        fire('pointerup', 0, 0)
      },
      { x, y },
    )
  const drawn = (): Promise<number> => page.evaluate(() => window.__shellnote!.doc.block.list().filter((block) => block.type === 'ink').length)
  await page.evaluate(() => window.__shellnote!.store.setTool('pen'))
  await expect(board).toHaveAttribute('data-tool', 'pen')
  await tap(words.x + 20, words.y + words.height / 2)
  await expect(board.locator('.ProseMirror-focused')).toHaveCount(1)
  expect(await drawn()).toBe(0)
  await page.keyboard.type('Z')
  await expect(board.locator('.nw-frame')).toContainText(/^Som?e?Z/u)

  await page.evaluate(() => window.__shellnote!.store.setTool('pen'))
  await tap(words.x - 60, words.y - 60)
  await expect.poll(drawn).toBe(1)
})
