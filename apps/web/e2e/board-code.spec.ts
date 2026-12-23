// A flowchart with its code beside it: typed, the chart is drawn; drawn on, the code says so. A mistake is shown where
// it is and leaves the chart alone; undo gives back what was typed; Mermaid and ShellNote's own code; the view and the
// line between the two kept; and only flowcharts have code.
import { expect, test, type Locator, type Page } from './fixtures.js'

test.use({ viewport: { width: 1280, height: 860 } })

const pane = (page: Page): Locator => page.getByRole('region', { name: "The flowchart's code" })
const code = (page: Page): Locator => pane(page).getByRole('textbox')
const show = (page: Page, as: 'Code' | 'Code and chart' | 'Chart'): Promise<void> => page.getByRole('radiogroup', { name: 'Show the flowchart as' }).getByRole('radio', { name: as, exact: true }).click()
const step = (page: Page, words: string): Locator => page.locator('.nw-step', { hasText: words })
const steps = (page: Page): Locator => page.locator('.nw-step')

/** Where a step lies on the board, in its own millimetres. */
const placeOf = (one: Locator): Promise<{ left: string; top: string }> => one.evaluate(({ style: { left, top } }: HTMLElement) => ({ left, top }))

/** A new board with its code beside it. */
async function board(page: Page, text?: string): Promise<void> {
  await page.goto('/')
  await page.getByRole('group', { name: 'Start a note' }).getByRole('button', { name: /^Board/u }).click()
  await page.getByRole('dialog', { name: 'A new board' }).getByRole('button', { name: /^Flowchart/u }).click()
  await expect(page.locator('div.nw-board')).toBeVisible()
  await show(page, 'Code and chart')
  await expect(code(page)).toHaveValue('flowchart TD')
  if (text !== undefined) await code(page).fill(text)
}

const CHART = 'flowchart TD\n    A[Hard edge] -->|Link text| B(Round edge)\n    B --> C{Decision}\n    C -->|One| D[Result one]\n    C -->|Two| E[Result two]'

test('typing the code draws the chart, a mistake leaves it as it was, and undo gives back what was typed', async ({ page }) => {
  await board(page)
  await code(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('A[Hard edge] --> B(Round edge)')
  await expect(steps(page)).toHaveCount(2)
  // The new line begins under the words of the one before it.
  await page.keyboard.press('Enter')
  await page.keyboard.type('B --> C{Decision}')
  await expect(code(page)).toHaveValue('flowchart TD\n  A[Hard edge] --> B(Round edge)\n  B --> C{Decision}')
  await expect(steps(page)).toHaveCount(3)
  await expect(pane(page).getByRole('status')).toHaveText('3 steps, 2 links')

  await page.keyboard.press('Backspace')
  await expect(pane(page).getByRole('status')).toHaveText('Line 3: C{… is not closed with }')
  await expect(pane(page).locator('.nw-code-numbers [data-wrong]')).toHaveText('3')
  await expect(steps(page)).toHaveCount(3)
  await expect(code(page)).toHaveAttribute('aria-invalid', 'true')
  // The message goes to its place in the code.
  await page.keyboard.press('Control+Home')
  await pane(page).getByRole('status').getByRole('button').click()
  await expect(code(page)).toBeFocused()
  expect(await code(page).evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('C{Decision')

  await page.keyboard.press('Control+z')
  await expect(code(page)).toHaveValue('flowchart TD\n  A[Hard edge] --> B(Round edge)\n  B --> C{Decision}')
  await expect(pane(page).getByRole('status')).toHaveText('3 steps, 2 links')
  await page.keyboard.press('Control+z')
  await expect(steps(page)).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(steps(page)).toHaveCount(0)
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+Shift+z')
  await expect(steps(page)).toHaveCount(3)
  await expect(code(page)).toHaveValue('flowchart TD\n  A[Hard edge] --> B(Round edge)\n  B --> C{Decision}')
})

test('a change on the chart is written into the code, and a step moved by hand stays where it was put', async ({ page }) => {
  await board(page, CHART.replace('    B -->', '    %% the question\n    B -->'))
  await expect(steps(page)).toHaveCount(5)
  await expect(pane(page).getByRole('status')).toContainText('comments')
  // Moved by hand: Mermaid has no places, so the code stays as it is.
  const moved = step(page, 'Result two')
  const was = (await moved.boundingBox())!
  await page.mouse.move(was.x + 24, was.y + 14)
  await page.mouse.down()
  await page.mouse.move(was.x + 24 + 70, was.y + 44, { steps: 8 })
  await page.mouse.up()
  const put = (await moved.boundingBox())!
  expect(put.x).toBeGreaterThan(was.x + 40)
  await expect(code(page)).toHaveValue(CHART.replace('    B -->', '    %% the question\n    B -->'))
  const place = await placeOf(moved)
  // Its words typed on the chart.
  await step(page, 'Hard edge').locator('path').first().dblclick()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Begin')
  await page.keyboard.press('Escape')
  await expect(code(page)).toHaveValue(CHART.replace('    B -->', '    %% the question\n    B -->').replace('Hard edge', 'Begin'))
  // More typed: the step moved by hand is where it was put.
  await code(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('D --> F([Done])')
  await expect(steps(page)).toHaveCount(6)
  expect(await placeOf(moved)).toEqual(place)
  // A step taken out on the chart goes from the code, with its links.
  await step(page, 'Done').locator('path').first().click()
  await page.keyboard.press('Delete')
  await expect(steps(page)).toHaveCount(5)
  await expect(code(page)).not.toHaveValue(/Done/u)
  // A link drawn from a step to the bare board makes a step there, written with the words typed in it.
  const from = (await moved.boundingBox())!
  await page.mouse.move(from.x + 24, from.y + 14)
  await page.mouse.move(from.x + from.width / 2, from.y + from.height, { steps: 4 })
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height + 90, { steps: 8 })
  await page.mouse.up()
  await page.keyboard.type('Drawn')
  await page.keyboard.press('Escape')
  await expect(steps(page)).toHaveCount(6)
  await expect(code(page)).toHaveValue(/\n {4}E --> \w+\[Drawn\]$/u)
})

test("ShellNote's own code says places, sizes and colours, and changes them", async ({ page }) => {
  await board(page, 'flowchart LR\n  A[One] --> B[Two]')
  await expect(steps(page)).toHaveCount(2)
  await pane(page).getByRole('radio', { name: 'ShellNote' }).click()
  await expect(code(page)).toHaveValue(/^flowchart right\nstep A "One" box at -?\d+,-?\d+ size \d+x\d+\nstep B "Two" box at -?\d+,-?\d+ size \d+x\d+\nlink A -> B$/u)
  const before = await step(page, 'Two').evaluate((el) => el.style.left)
  const text = await code(page).inputValue()
  await code(page).fill(text.replace(/(step B "Two" box) at (-?\d+),(-?\d+)( size \d+x\d+)/u, (_, a, x, y, size) => `${a} at ${Number(x) + 30},${y}${size} color blue`).replace('link A -> B', 'link A -> B "then" curved'))
  await expect(step(page, 'Two')).toHaveAttribute('data-coloured', '')
  expect(parseFloat(await step(page, 'Two').evaluate((el) => el.style.left)) - parseFloat(before)).toBeCloseTo(30, 1)
  await expect(page.locator('.nw-link-words', { hasText: 'then' })).toBeVisible()
  // Mermaid again: what it can say.
  await pane(page).getByRole('radio', { name: 'Mermaid' }).click()
  await expect(code(page)).toHaveValue('flowchart LR\n  A[One] -->|then| B[Two]')
  await expect(code(page)).toHaveAccessibleName('Mermaid code')
})

test('the view, the language and the line between them last, and a narrow window puts the code above the chart', async ({ page }) => {
  await board(page, CHART)
  await expect(steps(page)).toHaveCount(5)
  const line = page.getByRole('separator', { name: 'Between the code and the chart' })
  const width = async (): Promise<number> => (await pane(page).boundingBox())!.width
  const start = await width()
  const at = (await line.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + 300)
  await page.mouse.down()
  await page.mouse.move(at.x + 150, at.y + 300, { steps: 5 })
  await page.mouse.up()
  expect(await width()).toBeGreaterThan(start + 120)
  await pane(page).getByRole('radio', { name: 'ShellNote' }).click()
  await page.waitForTimeout(500)
  await page.reload()
  await expect(steps(page)).toHaveCount(5)
  expect(await width()).toBeGreaterThan(start + 120)
  await expect(code(page)).toHaveValue(/^flowchart down/u)
  await line.dblclick()
  expect(Math.abs((await width()) - start)).toBeLessThan(3)
  await line.press('ArrowRight')
  expect(await width()).toBeGreaterThan(start + 15)

  await show(page, 'Code')
  await expect(page.locator('div.nw-board')).toHaveCount(0)
  await show(page, 'Chart')
  await expect(pane(page)).toHaveCount(0)
  await expect(steps(page)).toHaveCount(5)

  await show(page, 'Code and chart')
  await page.setViewportSize({ width: 640, height: 860 })
  const top = (await pane(page).boundingBox())!
  const below = (await page.locator('div.nw-board').boundingBox())!
  expect(below.y).toBeGreaterThanOrEqual(top.y + top.height - 1)
  expect(top.width).toBeGreaterThan(500)
})

test('a long code scrolls with its colours and its numbers, only the lines in view drawn, each under its letters', async ({ page }) => {
  const many = ['flowchart TD', ...Array.from({ length: 600 }, (_, i) => `  s${i}["Step number ${i}, with words enough to run past the edge of the pane it is written in"] --> s${i + 1}`)].join('\n')
  await board(page, many)
  await expect(pane(page).getByRole('status')).toHaveText('601 steps, 600 links')
  await code(page).click()
  await page.keyboard.press('Control+End')
  const last = pane(page).locator('.nw-code-line').last()
  await expect(last).toContainText('s600')
  expect(await pane(page).locator('.nw-code-line').count()).toBeLessThan(120)
  await expect(pane(page).locator('.nw-code-numbers [data-caret]')).toHaveText('601')
  // The drawn letters lie where the typed ones are: the last line's end is where the caret is, to a pixel or so.
  const apart = await code(page).evaluate((el: HTMLTextAreaElement) => {
    const lines = [...el.closest('.nw-code-text')!.querySelectorAll<HTMLElement>('.nw-code-line')]
    const drawn = lines.at(-1)!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    const line = parseFloat(getComputedStyle(el).lineHeight)
    return { down: drawn.top - (box.top + 600 * line - el.scrollTop), across: drawn.left - (box.left - el.scrollLeft), wide: el.scrollWidth - Math.max(...lines.map((each) => each.scrollWidth)) }
  })
  expect(Math.abs(apart.down)).toBeLessThan(1)
  expect(Math.abs(apart.across)).toBeLessThan(1)
})

test('Tab moves the chosen lines, and Escape, then Tab, leaves the code', async ({ page }) => {
  await board(page, 'flowchart TD\nA --> B\nB --> C')
  await code(page).click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Tab')
  await expect(code(page)).toHaveValue('  flowchart TD\n  A --> B\n  B --> C')
  await page.keyboard.press('Shift+Tab')
  await expect(code(page)).toHaveValue('flowchart TD\nA --> B\nB --> C')
  await page.keyboard.press('Escape')
  await expect(pane(page)).toBeFocused()
  await expect(steps(page)).toHaveCount(3)
})

test('the box of commands and the terminal show the code; a note of pages has none', async ({ page }) => {
  await board(page, 'flowchart TD\n  A --> B')
  await expect(steps(page)).toHaveCount(2)
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox', { name: 'Open a note, or run a command' }).fill('the chart alone')
  await page.keyboard.press('Enter')
  await expect(pane(page)).toHaveCount(0)
  await page.keyboard.press('Control+Shift+P')
  const line = page.getByRole('textbox', { name: 'Terminal line' })
  await line.fill('screen.chart chart=both language=shellnote')
  await line.press('Enter')
  await expect(page.locator('.nw-terminal-out').last()).toContainText("the chart with its code beside it, in ShellNote's own code")
  await line.press('Escape')
  await expect(code(page)).toHaveValue(/^flowchart down/u)
  await page.goto('/#/new')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Show the flowchart as' })).toHaveCount(0)
})
