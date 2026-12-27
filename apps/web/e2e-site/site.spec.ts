// The website as built: the main page at the site's address and the app at /app/. The app was once at the address
// itself, so its old links must open the same note, folder or sample where the app is now.
import { expect, test as base, type Page } from '@playwright/test'

/** Every test also watches what the page asks for: nothing may be refused by its policy, fail, or come from another site. */
const test = base.extend<{ strange: string[] }>({
  strange: [
    async ({ page, baseURL }, use) => {
      const strange: string[] = []
      page.on('pageerror', (error) => strange.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error') strange.push(message.text())
      })
      page.on('request', (request) => {
        if (/^https?:/u.test(request.url()) && !request.url().startsWith(baseURL!)) strange.push(`asked another site: ${request.url()}`)
      })
      await use(strange)
      expect(strange).toEqual([])
    },
    { auto: true },
  ],
})

/** A note written in the app, as a person writes one. Gives its address in the app (#/note/...). */
async function write(page: Page, words: string): Promise<string> {
  await page.goto('/app/#/new')
  await page.waitForURL(/\/app\/#\/note\//u)
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.type(words)
  await expect(page.locator('.nw-frame .ProseMirror').first()).toContainText(words)
  const note = new URL(page.url()).hash
  // The library shows it once it is kept.
  await page.goto('/app/#/')
  await expect(page.locator('.home .card').first()).toBeVisible()
  return note
}

test.describe('the main page', () => {
  test('is what the address shows, and its buttons open the app and download the installer', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('in the sand')
    await expect(page.locator('.first .go .get')).toHaveAttribute('href', /\/releases\/latest\/download\/ShellNote-Setup\.exe$/u)
    await page.getByRole('link', { name: 'Open in your browser' }).click()
    await expect(page).toHaveURL(/\/app\/$/u)
    await expect(page.locator('.home')).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1 })).toContainText('in the sand')
  })

  test('says "Open your notes" to someone who has written here before', async ({ page }) => {
    await page.goto('/')
    const open = page.locator('.first .go .open')
    await expect(open).toHaveText(/^\s*Open in your browser/u, { useInnerText: true })
    await write(page, 'Pack the tent')
    await page.goto('/')
    await expect(open).toHaveText(/^\s*Open your notes/u, { useInnerText: true })
  })

  test('has every feature in its own words, and a window for each', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.said h3')).toHaveText(['Draw it.', 'Circle it.', 'Fix it.', 'Chart it.', 'Spread it out.', 'Rewind it.', 'Work it out.', 'Keep it.'])
    for (const title of await page.locator('.said h3').allTextContents()) await expect(page.locator(`.win[aria-label="${title}"]`)).toHaveCount(1)
  })

  test('every film and its picture are there, by day and by night', async ({ page, request }) => {
    const films = ['pendulum', 'when', 'invitation', 'rain', 'friday', 'beach', 'costs', 'home']
    await page.goto('/')
    const used = await page.locator('.win video').evaluateAll((all) => (all as HTMLVideoElement[]).map((video) => new URL(video.src).pathname))
    expect(used.toSorted()).toEqual(films.flatMap((name) => [`/films/${name}-light-s.webm`, `/films/${name}-light.webm`]).toSorted())
    for (const name of films)
      for (const sky of ['light', 'dark'])
        for (const file of [`${name}-${sky}.webm`, `${name}-${sky}-s.webm`, `${name}-${sky}-s.webp`]) expect((await request.head(`/films/${file}`)).status(), file).toBe(200)
  })

  test('the switch changes day and night, and the choice stays', async ({ page }) => {
    await page.goto('/')
    const night = page.getByRole('switch', { name: 'Night' })
    await expect(night).toHaveAttribute('aria-checked', 'false')
    await night.click()
    await expect(page.locator('html')).toHaveClass(/night/u)
    await page.goto('/terms.html')
    await expect(page.locator('html')).toHaveClass(/night/u)
  })

  test('fits a phone, where the app comes before the download', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const place = async (name: string): Promise<number> => (await page.locator(`.first .go .${name}`).boundingBox())!.y
    expect(await place('open')).toBeLessThan(await place('get'))
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('the features stand on the page as a list', async ({ page }) => {
    await page.goto('/')
    for (const title of ['Draw it.', 'Keep it.']) await expect(page.getByRole('heading', { name: title })).toBeVisible()
  })
})

test.describe('links from when the app was at the site’s address', () => {
  test('a link to a note opens that note in the app, the words in it', async ({ page }) => {
    const note = await write(page, 'A pendulum swings')
    await page.goto(`/${note}`)
    await expect(page).toHaveURL(`/app/${note}`)
    await expect(page.locator('.nw-frame .ProseMirror').first()).toContainText('A pendulum swings')
  })

  test('one followed while the main page is open does too', async ({ page }) => {
    const note = await write(page, 'A pendulum swings')
    await page.goto('/')
    await page.evaluate((hash) => {
      location.hash = hash
    }, note)
    await expect(page).toHaveURL(`/app/${note}`)
  })

  test('a sample, a folder and Settings open in the app; a place on the main page stays on it', async ({ page }) => {
    await page.goto('/?sample=mixed')
    await expect(page).toHaveURL('/app/?sample=mixed')
    await page.goto('/#/settings/about')
    await expect(page).toHaveURL('/app/#/settings/about')
    await page.goto('/#features')
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
    await expect(page).toHaveURL('/#features')
  })
})

test.describe('the app at /app/', () => {
  test('keeps what is written, and finds its own files', async ({ page }) => {
    const note = await write(page, 'Lamps out at nine')
    await page.goto(`/app/${note}`)
    await page.reload()
    await expect(page.locator('.nw-frame .ProseMirror').first()).toContainText('Lamps out at nine')
    await page.goto('/app/#/settings/about')
    const licences = await page.locator('a[href*="licences/third-party"]').getAttribute('href')
    expect((await page.request.get(licences!)).status()).toBe(200)
  })
})

test('the terms and the privacy policy open from the foot of the page and lead back', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.law').getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy.html')
  for (const [path, title] of [
    ['/terms.html', 'Terms & conditions'],
    ['/privacy.html', 'Privacy policy'],
  ] as const) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
  }
})
