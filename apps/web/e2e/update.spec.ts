// The quiet word that a newer version of the desktop app is out. The app itself looks, fetches and checks the signature
// (`pnpm desktop:update` checks that, on the app as built); here its part is a stand-in, so the page's own part is
// checked in Edge: what the notice says and offers, and that nothing is installed but by a click on Update now.
import { expect, test, type Page } from './fixtures.js'

declare global {
  interface Window {
    __updateAsked?: number
    __updateTell?: (percent: number) => void
    __updateFail?: (why: string) => void
  }
}

/** A note open, with a newer version there for this copy. */
async function withNewVersion(page: Page, installs: boolean): Promise<void> {
  await page.goto('/?sample=mixed')
  await expect(page.locator('.nw-desk[data-tool]')).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
  await page.evaluate((can) => {
    window.__updateAsked = 0
    window.__shellnote!.updateHost.set({
      check: () => Promise.resolve({ version: '99.0.0', installs: can }),
      install: (told) => {
        window.__updateAsked! += 1
        window.__updateTell = told
        return new Promise((_, fail) => (window.__updateFail = fail))
      },
    })
  }, installs)
  await expect(notice(page)).toBeVisible()
}

const notice = (page: Page) => page.getByRole('complementary', { name: 'A new version' })

test('a newer version is told, and installed only when asked', async ({ page }) => {
  await withNewVersion(page, true)
  await expect(notice(page)).toContainText('ShellNote 99.0.0 is ready.')
  await expect(notice(page).getByRole('link', { name: 'What’s new' })).toHaveAttribute('href', 'https://github.com/Akshat-Kumar-dot/Shell-Note/releases/tag/v99.0.0')
  // It takes nothing from the note: no focus, and the note's status line stays in reach.
  expect(await notice(page).evaluate((element) => element.contains(document.activeElement))).toBe(false)
  const [told, status] = await Promise.all([notice(page).boundingBox(), page.locator('.file-status').boundingBox()])
  expect(told!.y + told!.height).toBeLessThanOrEqual(status!.y)
  expect(await page.evaluate(() => window.__updateAsked)).toBe(0)

  await notice(page).getByRole('button', { name: 'Update now' }).click()
  await expect(notice(page)).toContainText('Getting ShellNote 99.0.0…')
  await page.evaluate(() => window.__updateTell!(42))
  await expect(notice(page).getByRole('progressbar')).toHaveAttribute('value', '42')
  await expect(notice(page).getByRole('button')).toHaveCount(0)

  // What stopped it is said, and it can be tried again.
  await page.evaluate(() => window.__updateFail!('A note could not be kept, so nothing was installed.'))
  await expect(notice(page)).toContainText('A note could not be kept, so nothing was installed.')
  await notice(page).getByRole('button', { name: 'Try again' }).click()
  expect(await page.evaluate(() => window.__updateAsked)).toBe(2)
})

test('Later puts it away, for this start and the next ones that day', async ({ page }) => {
  await withNewVersion(page, true)
  await notice(page).getByRole('button', { name: 'Later' }).click()
  await expect(notice(page)).toHaveCount(0)
  // Kept: when it was looked for and by which version, with nothing left to tell.
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('shellnote:update')!) as object))).toEqual(['at', 'by'])
  expect(await page.evaluate(() => window.__updateAsked)).toBe(0)
})

test('the portable copy only says that there is one', async ({ page }) => {
  await withNewVersion(page, false)
  await expect(notice(page)).toContainText('ShellNote 99.0.0 is out.')
  await expect(notice(page).getByRole('link', { name: 'What’s new, and the download' })).toBeVisible()
  await expect(notice(page).getByRole('button')).toHaveText(['Later'])
})
