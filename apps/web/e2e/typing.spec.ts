// Typing in a frame: every change reaches core's document as operations, and
// changes from outside reach the screen without moving the caret.
import { expect, test, type Page } from './fixtures.js'

type Block = { id: string; type: string; role?: string; indent?: number; md?: string; done?: true }

/** The first frame's blocks, as core holds them. */
function blocks(page: Page): Promise<Block[]> {
  return page.evaluate(() => {
    const doc = window.__shellnote!.doc
    const frame = doc.block.get(doc.page[doc.pages[0]!]!.free[0]!) as unknown as { kids: string[] }
    return frame.kids.map((id) => doc.block.get(id) as unknown as Block)
  })
}

/**
 * Wait until the editor has caught up with a caret move. The browser tells the
 * editor about one a moment after the key; a person is never fast enough to
 * notice, but a test can press the next key first.
 */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const dom = getSelection()
    const element = document.activeElement?.closest('.ProseMirror') as (Element & { editor?: { view: { posAtDOM(n: Node, o: number): number }; state: { selection: { from: number } } } }) | null
    if (!dom?.anchorNode || !element?.editor) return false
    return element.editor.view.posAtDOM(dom.anchorNode, dom.anchorOffset) === element.editor.state.selection.from
  })
}

async function startTyping(page: Page): Promise<void> {
  await page.goto('/#/new')
  // Editable once it has checked that no other tab edits it.
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await page.locator('.nw-frame .ProseMirror').first().click()
}

test('on a page held up for a moment, a key acts where the click or the key before it put the caret', async ({ page }) => {
  await startTyping(page)
  await page.keyboard.type('One line')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Another')
  const line = (await page.locator('.nw-frame .ProseMirror > *').first().boundingBox())!
  const hold = async (): Promise<void> => {
    await page.waitForTimeout(100)
    await page.evaluate(() => void setTimeout(() => { for (const till = performance.now() + 400; performance.now() < till; ); }))
    await page.waitForTimeout(20)
  }
  // All of it comes while the page is busy.
  await hold()
  await Promise.all([page.mouse.click(line.x + 2, line.y + line.height / 2), page.waitForTimeout(60).then(() => page.keyboard.press('Enter'))])
  await expect.poll(async () => (await blocks(page)).map((block) => block.md)).toEqual(['', 'One line', 'Another'])
  await page.keyboard.press('End')
  await hold()
  await Promise.all([page.keyboard.press('Home'), page.waitForTimeout(60).then(() => page.keyboard.press('Enter'))])
  await expect.poll(async () => (await blocks(page)).map((block) => block.md)).toEqual(['', '', 'One line', 'Another'])
})

test('on a page held up as a line is clicked into, the key pressed next moves the caret for good', async ({ page }) => {
  await startTyping(page)
  await page.keyboard.type('One line of words')
  const line = (await page.locator('.nw-frame .ProseMirror > *').first().boundingBox())!
  for (const said of ['1', '21', '321']) {
    await page.evaluate(() => {
      ;(document.activeElement as HTMLElement).blur()
      // Busy from just after the click until after the key.
      document.addEventListener('selectionchange', () => setTimeout(() => { for (const till = performance.now() + 400; performance.now() < till; ); }), { once: true })
    })
    await page.waitForTimeout(100)
    await page.mouse.click(line.x + 60, line.y + line.height / 2)
    await page.keyboard.press('Home')
    await page.waitForTimeout(100)
    await page.keyboard.type(said[0]!)
    await expect.poll(async () => (await blocks(page)).map((block) => block.md)).toEqual([`${said}One line of words`])
  }
})

test('a key pressed as a text takes the focus, or a press at its start, puts the caret there for good', async ({ page }) => {
  await startTyping(page)
  await page.keyboard.type('One line of words')
  const words = page.locator('.nw-frame .ProseMirror')
  const line = (await words.locator('> *').first().boundingBox())!
  const middle = line.y + line.height / 2
  const text = async (): Promise<string> => (await blocks(page)).map((block) => block.md).join('|')
  // How the focus comes back, on a page held up just then for so long; every way leads to the start of the line.
  const ways: [string, number, () => Promise<void>][] = [
    ['by itself, then Home', 0, () => words.evaluate((el: HTMLElement) => el.focus()).then(() => page.keyboard.press('Home'))],
    ['by itself, then Ctrl+Home', 0, () => words.evaluate((el: HTMLElement) => el.focus()).then(() => page.keyboard.press('Control+Home'))],
    ['by a press in the line, then Home', 400, () => page.mouse.click(line.x + 60, middle).then(() => page.keyboard.press('Home'))],
    ['by a press at the start', 400, () => page.mouse.click(line.x + 1, middle)],
    ['by a press in the line, then Home between two waits', 0, async () => {
      // On a busy page the key can come between any two things that wait a moment after the focus. So all but the first
      // wait here for the key, and come right after it, before the browser says where the caret went.
      await page.evaluate(() => {
        const wait = window.setTimeout
        let waits = 0
        window.setTimeout = ((act: () => void, long?: number, ...more: unknown[]) => {
          if (long !== 20 || waits++ === 0) return wait(act, long, ...more)
          const turn = new MessageChannel()
          turn.port1.onmessage = act
          window.addEventListener('keydown', () => turn.port2.postMessage(''), { once: true, capture: true })
          return 0
        }) as typeof setTimeout
        wait(() => (window.setTimeout = wait), 60)
      })
      await page.mouse.click(line.x + 60, middle)
      await page.waitForTimeout(150)
      await page.keyboard.press('Home')
    }],
  ]
  for (const [way, held, back] of ways) {
    // The caret in the middle of the line, where the text last knows it; and long enough ago to be no part of what follows.
    await page.mouse.click(line.x + 60, middle)
    await settled(page)
    await page.waitForTimeout(350)
    await words.evaluate((el: HTMLElement, held) => {
      el.blur()
      if (held) window.addEventListener('focus', () => { for (const till = performance.now() + held; performance.now() < till; ); }, { once: true, capture: true })
    }, held)
    await page.waitForTimeout(350)
    await back()
    await page.waitForTimeout(100)
    await page.keyboard.type('!')
    await expect.poll(text, way).toBe('!One line of words')
    await page.keyboard.press('Backspace')
    await expect.poll(text).toBe('One line of words')
  }
})

test('typing goes back with one Undo; after a press elsewhere, however soon, what is typed is a step of its own', async ({ page }) => {
  await startTyping(page)
  // No time passes, as for the fastest of hands.
  await page.evaluate(() => {
    const now = Date.now()
    Date.now = () => now
  })
  const text = async (): Promise<string> => (await blocks(page)).map((block) => block.md).join('|')
  await page.keyboard.type('Words of')
  await page.keyboard.type(' a line')
  const line = (await page.locator('.nw-frame .ProseMirror > *').first().boundingBox())!
  await page.mouse.click(line.x + 2, line.y + line.height / 2)
  await page.keyboard.press('Home')
  await page.keyboard.type('The ')
  await expect.poll(text).toBe('The Words of a line')
  await page.keyboard.press('Control+z')
  await expect.poll(text).toBe('Words of a line')
  // Gone to the find bar and back, with no press.
  await page.keyboard.press('End')
  await page.keyboard.type(' here')
  await page.keyboard.press('Control+f')
  const find = page.getByRole('search').getByRole('textbox').first()
  await expect(find).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(find).toHaveCount(0)
  await page.keyboard.type(' again')
  await expect.poll(text).toBe('Words of a line here again')
  await page.keyboard.press('Control+z')
  await expect.poll(text).toBe('Words of a line here')
  await page.keyboard.press('Control+z')
  await expect.poll(text).toBe('Words of a line')
  await page.keyboard.press('Control+z')
  await expect.poll(text).toBe('')
})

test('Markdown-style shortcuts make headings, lists, to-dos and quotes', async ({ page }) => {
  await startTyping(page)
  const keys = page.keyboard
  await keys.type('# Forces')
  await keys.press('Enter')
  await keys.type('A push or a pull.')
  await keys.press('Enter')
  await keys.type('- gravity')
  await keys.press('Enter')
  await keys.type('friction')
  await keys.press('Enter')
  // Enter on an empty item steps out of the list.
  await keys.press('Enter')
  await keys.type('1. measure')
  await keys.press('Enter')
  await keys.type('divide')
  await keys.press('Enter')
  await keys.press('Enter')
  await keys.type('[ ] revise')
  await keys.press('Enter')
  await keys.press('Enter')
  await keys.type('> Quote me.')
  expect((await blocks(page)).map((b) => [b.role, b.md])).toEqual([
    ['h1', 'Forces'],
    ['p', 'A push or a pull.'],
    ['li', 'gravity'],
    ['li', 'friction'],
    ['oli', 'measure'],
    ['oli', 'divide'],
    ['todo', 'revise'],
    ['quote', 'Quote me.'],
  ])
  // The screen numbers the steps, as the exports would.
  await expect(page.locator('.nw-frame .nw-text[data-role="oli"]').nth(1)).toHaveAttribute('data-number', '2')
})

test('Enter splits a block and Backspace joins it back; the first part keeps its id', async ({ page }) => {
  await startTyping(page)
  await page.keyboard.type('SecondLine')
  const [before] = await blocks(page)
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft')
  await settled(page)
  await page.keyboard.press('Enter')
  const split = await blocks(page)
  expect(split.map((b) => b.md)).toEqual(['Second', 'Line'])
  expect(split[0]!.id).toBe(before!.id)
  expect(split[1]!.id).toMatch(/^[A-Za-z0-9]{8}$/)
  await page.keyboard.press('Backspace')
  expect((await blocks(page)).map((b) => [b.id, b.md])).toEqual([[before!.id, 'SecondLine']])
})

test('formats words with the usual shortcuts', async ({ page }) => {
  await startTyping(page)
  const keys = page.keyboard
  await keys.type('a ')
  await keys.press('Control+b')
  await keys.type('bold')
  await keys.press('Control+b')
  await keys.type(' and ')
  await keys.press('Control+i')
  await keys.type('italic')
  await keys.press('Control+i')
  await keys.type(' and `code` too')
  expect((await blocks(page))[0]!.md).toBe('a **bold** and *italic* and `code` too')
})

test('Ctrl+Shift+X strikes words through, and Ctrl+Shift+S saves to a new file instead of striking them', async ({ page }) => {
  // Count the file dialogs asked for, as Chrome's picker would open them; each one is closed at once.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    w.savePicks = 0
    w.showSaveFilePicker = async () => {
      w.savePicks = (w.savePicks as number) + 1
      throw new DOMException('Closed', 'AbortError')
    }
  })
  await startTyping(page)
  const keys = page.keyboard
  await keys.type('a ')
  await keys.press('Control+Shift+x')
  await keys.type('gone')
  await keys.press('Control+Shift+x')
  await keys.type(' b')
  expect((await blocks(page))[0]!.md).toBe('a ~~gone~~ b')
  await keys.press('Control+Shift+s')
  await expect.poll(() => page.evaluate(() => (window as unknown as { savePicks: number }).savePicks)).toBe(1)
  expect((await blocks(page))[0]!.md).toBe('a ~~gone~~ b')
})

test('Tab and Shift+Tab indent and outdent', async ({ page }) => {
  await startTyping(page)
  await page.keyboard.type('- one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('two')
  await page.keyboard.press('Tab')
  expect((await blocks(page)).map((b) => b.indent)).toEqual([0, 1])
  await page.keyboard.press('Shift+Tab')
  expect((await blocks(page)).map((b) => b.indent)).toEqual([0, 0])
})

test('a change from outside keeps the caret where it was', async ({ page }) => {
  await page.goto('/?sample=physics')
  await page.locator('.nw-frame [data-id="t2"]').click()
  await page.keyboard.press('End')
  await settled(page)
  // As undo or an AI edit would: change the heading, and insert a block above the paragraph being typed in.
  await page.evaluate(() =>
    window.__shellnote!.store.apply([
      { op: 'splice', id: 't1', field: 'md', at: 0, del: 0, ins: 'Laws: ' },
      { op: 'add', block: { id: 'nb000001', r: 0, type: 'text', parent: 'f1', role: 'p', indent: 0, md: 'Inserted from outside.' }, at: 1 },
    ]),
  )
  await expect(page.locator('.nw-frame [data-id="t1"]')).toHaveText("Laws: Newton's laws")
  await page.keyboard.type(' (first law)')
  const doc = await page.evaluate(() => JSON.parse(JSON.stringify(window.__shellnote!.doc)) as { block: Record<string, unknown> })
  expect((doc.block.t2 as Block).md).toBe('An object at rest stays at rest unless a **force** acts on it. (first law)')
  expect((doc.block.f1 as { kids: string[] }).kids).toEqual(['t1', 'nb000001', 't2', 'm1'])
})

test('a numbered list counts on at any indent, and a sub-list shows letters', async ({ page }) => {
  await startTyping(page)
  const keys = page.keyboard
  // Tab first, then a numbered list: both items at the same indent.
  await keys.press('Tab')
  await keys.type('1. first')
  await keys.press('Enter')
  await keys.type('second')
  await keys.press('Enter')
  await keys.press('Tab')
  await keys.type('inner')
  const markers = page.locator('.nw-frame .nw-text[data-role="oli"]')
  await expect(markers).toHaveCount(3)
  expect(await markers.evaluateAll((els) => els.map((el) => getComputedStyle(el, '::before').content))).toEqual(['"1."', '"2."', '"a."'])
})

test('Markdown typed inside a line becomes its look; Backspace at once, or Undo, gives back what was typed', async ({ page }) => {
  await startTyping(page)
  const keys = page.keyboard
  await keys.type('It is **done** now, (*really*) with ~~no~~ ==some== `x * y * z` and snake_case_names')
  expect((await blocks(page))[0]!.md).toBe('It is **done** now, (*really*) with ~~no~~ ==some== `x * y * z` and snake_case_names')
  await keys.press('Enter')
  await keys.type('so **bold**')
  await expect(page.locator('.nw-frame .nw-text').nth(1).locator('strong')).toHaveText('bold')
  await keys.press('Backspace')
  await expect(page.locator('.nw-frame .nw-text').nth(1)).toHaveText('so **bold**')
  await expect(page.locator('.nw-frame .nw-text').nth(1).locator('strong')).toHaveCount(0)
  await keys.type(' so _thin_')
  await expect(page.locator('.nw-frame .nw-text').nth(1).locator('em')).toHaveText('thin')
  await keys.press('Control+z')
  await expect(page.locator('.nw-frame .nw-text').nth(1)).toHaveText('so **bold** so _thin_')
})

test('quotes, dashes and dots typed plain become the printed ones, never in code; Backspace gives them back', async ({ page }) => {
  await startTyping(page)
  const keys = page.keyboard
  await keys.type(`"Yes," he said--don't wait... run \`echo "hi" --all\``)
  const text = page.locator('.nw-frame .nw-text')
  await expect(text.first()).toHaveText('“Yes,” he said—don’t wait… run echo "hi" --all')
  await keys.press('Enter')
  await keys.type('5" by 6"')
  await expect(text.nth(1)).toHaveText('5" by 6"')
  await keys.press('Enter')
  await keys.type("it'")
  await expect(text.nth(2)).toHaveText('it’')
  await keys.press('Backspace')
  await expect(text.nth(2)).toHaveText("it'")
  await keys.type('s')
  await expect(text.nth(2)).toHaveText("it's")
})

test('dictated words with a line break in them go on to a line of their own, the caret after them', async ({ page }) => {
  await startTyping(page)
  await page.keyboard.type('- milk, ')
  await page.keyboard.insertText('eggs\nbread')
  await page.keyboard.type(' too')
  expect((await blocks(page)).map((b) => [b.role, b.md])).toEqual([
    ['li', 'milk, eggs'],
    ['li', 'bread too'],
  ])
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  expect((await blocks(page)).map((b) => b.md)).toEqual(['milk, '])
})

test('Alt+Shift with the up and down arrows moves the paragraph, or all those selected, past the next', async ({ page }) => {
  await startTyping(page)
  const keys = page.keyboard
  for (const word of ['one', 'two', 'three', 'four']) {
    await keys.type(word)
    if (word !== 'four') await keys.press('Enter')
  }
  const words = async (): Promise<string> => (await blocks(page)).map((b) => b.md).join(' ')
  const ids = (await blocks(page)).map((b) => b.id)
  await keys.press('Alt+Shift+ArrowUp')
  expect(await words()).toBe('one two four three')
  // The paragraphs are the ones they were, and the caret is still in the one moved.
  expect((await blocks(page)).map((b) => b.id)).toEqual([ids[0], ids[1], ids[3], ids[2]])
  await keys.type('!')
  expect(await words()).toBe('one two four! three')
  await keys.press('Shift+ArrowUp')
  // The editor hears of the selection a moment after the browser makes it.
  await page.waitForFunction(() => {
    const element = document.activeElement?.closest('.ProseMirror') as (Element & { editor?: { state: { selection: { empty: boolean } } } }) | null
    return element?.editor?.state.selection.empty === false
  })
  await keys.press('Alt+Shift+ArrowUp')
  expect(await words()).toBe('two four! one three')
  await keys.press('Alt+Shift+ArrowUp')
  expect(await words()).toBe('two four! one three')
  await keys.press('Alt+Shift+ArrowDown')
  await keys.press('Alt+Shift+ArrowDown')
  expect(await words()).toBe('one three two four!')
  await keys.press('Control+z')
  expect(await words()).toBe('one two four! three')
})

test('Ctrl+Shift+V pastes the words alone, with the look of those around them', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await startTyping(page)
  const copy = (html: string, text: string): Promise<void> =>
    page.evaluate(([html, text]) => navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html!], { type: 'text/html' }), 'text/plain': new Blob([text!], { type: 'text/plain' }) })]), [html, text])
  await copy('<h1>Big</h1><p><b>bold</b> **stars**</p>', 'Big\n\nbold **stars**')
  await page.keyboard.type('**in bold** ')
  await page.keyboard.press('Control+v')
  expect((await blocks(page)).some((b) => b.role === 'h1' || b.md?.includes('**bold**'))).toBe(true)
  await page.keyboard.press('Control+z')
  expect((await blocks(page)).map((b) => b.md)).toEqual(['**in bold** '])
  await page.keyboard.press('Control+Shift+v')
  expect((await blocks(page)).map((b) => [b.role, b.md])).toEqual([
    ['p', '**in bold** Big'],
    ['p', 'bold \\*\\*stars\\*\\*'],
  ])
  // A table is its words.
  await copy('<table><tr><td>a</td><td>b</td></tr></table>', '| a | b |\n|---|---|\n| 1 | 2 |')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+Shift+v')
  expect((await blocks(page)).map((b) => b.type)).toEqual(['text', 'text', 'text', 'text', 'text'])
})

test('smart punctuation is switched off in Settings, and stays off', async ({ page }) => {
  await page.goto('/#/settings/general')
  await page.getByRole('radiogroup', { name: 'Smart punctuation' }).getByRole('radio', { name: 'Off' }).click()
  await page.reload()
  await expect(page.getByRole('radiogroup', { name: 'Smart punctuation' }).getByRole('radio', { name: 'Off' })).toBeChecked()
  await startTyping(page)
  await page.keyboard.type(`"don't" **wait**...`)
  await expect(page.locator('.nw-frame .nw-text').first()).toHaveText(`"don't" wait...`)
})
