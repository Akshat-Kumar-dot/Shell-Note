// An update of the desktop app from start to finish, on the check copy: a newer version told, fetched and its signature
// checked, the notes kept, the installer started and the app ended; and what must not happen: an installer that was
// changed, or an older one passed off as newer, thrown away with the app still open; one installed over a note that is
// not kept; and the portable copy never replacing itself. Nothing is installed: in the installer's place is a small program that writes down how it was
// started, signed with a key made for this run and thrown away, and served from this computer.
//
// The app runs from a copy in the temporary folder, with a data folder of its own there.
//
//   node run.mjs update
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const here = fileURLToPath(new URL('.', import.meta.url))
const exe = process.env.SHELLNOTE_EXE ?? join(here, 'src-tauri/target/check/release/shellnote.exe')
const CDP_PORT = 9334
const NEXT = '99.0.0'

const place = mkdtempSync(join(tmpdir(), 'shellnote-update-'))
const at = (...parts) => join(place, ...parts)
const run = (program, args) => {
  const done = spawnSync(program, args, { encoding: 'utf8', cwd: place })
  if (done.status !== 0) throw new Error(`${program} failed: ${done.stderr || done.stdout || done.error}`)
}

/** The stand-in for the installer: it writes the words it was started with beside this run's files. */
function standIn(name, words) {
  writeFileSync(at(`${name}.rs`), `fn main() { let words: Vec<String> = std::env::args().skip(1).collect(); std::fs::write(std::env::var("SHELLNOTE_STAND_IN_LOG").unwrap(), format!("${words}{}", words.join(" "))).unwrap(); }`)
  run('rustc', ['--edition', '2021', '-o', at(`${name}.exe`), at(`${name}.rs`)])
}

const signer = (...args) => run(process.execPath, [createRequire(join(here, 'package.json')).resolve('@tauri-apps/cli/tauri.js'), 'signer', ...args])
/** A file's signature, for a version, made with this run's key. */
function signed(file, version) {
  signer('sign', '-f', at('run.key'), '-p', 'run', '--app-version', version, file)
  return readFileSync(`${file}.sig`, 'utf8')
}

const results = []
const check = (name, ok, detail = '') => results.push({ check: name, result: ok ? 'pass' : 'FAIL', detail })
const opened = []
let browser
let server

/** A window's web view starts on no page; the app's own comes a moment later. */
const onItsPage = (page) => page.waitForURL(/localhost/u)

/** The app opened from a folder, reached through its web view; `installed` puts the installer's own trace beside it. */
async function open(folder, installed) {
  mkdirSync(at(folder), { recursive: true })
  mkdirSync(at('temp'), { recursive: true })
  if (!existsSync(at(folder, 'shellnote.exe'))) copyFileSync(exe, at(folder, 'shellnote.exe'))
  if (installed) writeFileSync(at(folder, 'uninstall.exe'), '')
  const env = {
    ...process.env,
    SHELLNOTE_BROWSER_ARGS: `--remote-debugging-port=${CDP_PORT}`,
    WEBVIEW2_USER_DATA_FOLDER: at(`${folder}-data`),
    SHELLNOTE_OPENED_LOG: at('opened.txt'),
    SHELLNOTE_UPDATE_FROM: `http://127.0.0.1:${server.address().port}/latest.json`,
    SHELLNOTE_UPDATE_KEY: readFileSync(at('run.key.pub'), 'utf8'),
    SHELLNOTE_STAND_IN_LOG: at('installer.txt'),
    // Where the updater puts what it fetched, so that it goes with the rest of this check's files.
    TEMP: at('temp'),
    TMP: at('temp'),
  }
  const app = spawn(at(folder, 'shellnote.exe'), [], { env, stdio: 'ignore' })
  opened.push(app)
  const until = Date.now() + 30_000
  for (;;) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`)
      break
    } catch (error) {
      if (Date.now() > until) throw error
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
  const context = browser.contexts()[0]
  const page = context.pages()[0] ?? (await context.waitForEvent('page'))
  await onItsPage(page)
  return { app, context, page }
}

/** Whether a program ends within `ms`. */
const ended = (app, ms) =>
  new Promise((resolve) => {
    if (app.exitCode !== null) return resolve(true)
    const timer = setTimeout(() => resolve(false), ms)
    app.once('exit', () => {
      clearTimeout(timer)
      resolve(true)
    })
  })

/** Close the app as its window's own close does. */
async function close({ app }) {
  spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${app.pid}).CloseMainWindow() | Out-Null`])
  await ended(app, 5000)
  await browser.close().catch(() => undefined)
}

const notice = (page) => page.getByRole('complementary', { name: 'A new version' })
/** A new note of its own in this window, with these words typed in it. */
async function write(page, words) {
  await page.goto(`${new URL(page.url()).origin}/#/new`)
  await page.locator('.nw-frame .ProseMirror').first().click()
  await page.keyboard.type(words)
}

try {
  signer('generate', '--ci', '-p', 'run', '-w', at('run.key'))
  standIn('new', '')
  standIn('changed', 'changed ')
  const good = { version: NEXT, signature: signed(at('new.exe'), NEXT), file: at('new.exe') }
  /** What the server gives now, and what it was asked for. */
  let release = good
  const asked = []
  server = createServer((request, response) => {
    asked.push(request.url)
    if (request.url !== '/latest.json') return response.end(readFileSync(release.file))
    const one = { url: `http://${request.headers.host}/ShellNote-Setup.exe`, signature: release.signature }
    return response.end(JSON.stringify({ version: release.version, platforms: { 'windows-x86_64': one, 'windows-aarch64': one } }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const installer = () => (existsSync(at('installer.txt')) ? readFileSync(at('installer.txt'), 'utf8') : undefined)

  // The portable copy: told, with no button to install, and the command behind it refuses too.
  const portable = await open('portable', false)
  await notice(portable.page).waitFor({ timeout: 30_000 })
  const said = await notice(portable.page).innerText()
  const buttons = await notice(portable.page).getByRole('button').allInnerTexts()
  const refusals = await portable.page.evaluate(async () => {
    const { invoke, transformCallback } = window.__TAURI_INTERNALS__
    const why = (call) => call.then(() => 'done', String)
    const progress = `__CHANNEL__:${transformCallback(() => undefined)}`
    return { ours: await why(invoke('update_install', { progress })), theirs: await why(invoke('plugin:updater|check')), theirInstall: await why(invoke('plugin:updater|download_and_install', { rid: 1, onEvent: progress })) }
  })
  check('the portable copy only says there is a new version', said.includes(`ShellNote ${NEXT} is out.`) && buttons.join() === 'Later' && refusals.ours.includes('not put here by the installer'), `"${said.replace(/\s+/gu, ' ')}"; ${refusals.ours}`)
  check("the updater's own commands answer no page", /not allowed/u.test(refusals.theirs) && /not allowed/u.test(refusals.theirInstall), refusals.theirs)
  await close(portable)
  check('nothing was fetched but latest.json, once', asked.join() === '/latest.json', asked.join())

  // An installer that was changed since it was signed, then an older one under a newer number: both thrown away.
  asked.length = 0
  const app = await open('installed', true)
  const { page, context } = app
  // For the notes not kept, below: a word in the page's place, heard before the page's own answer, so it stops that.
  await page.addInitScript(() => {
    window.addEventListener('shellnote:keep', (event) => {
      if (window.__instead === undefined) return
      event.stopImmediatePropagation()
      if (window.__instead === 'no') void window.__TAURI_INTERNALS__.invoke('update_kept', { kept: false })
    })
  })
  await page.reload()
  await notice(page).getByRole('button', { name: 'Update now' }).waitFor({ timeout: 30_000 })
  await write(page, 'Typed while a false update was refused')
  for (const [name, bad] of [
    ['an installer that was changed is thrown away', { ...good, file: at('changed.exe') }],
    ['an older installer under a newer number is thrown away', { ...good, signature: signed(at('new.exe'), '0.0.9') }],
  ]) {
    release = bad
    await notice(page).getByRole('button', { name: /Update now|Try again/u }).click()
    await notice(page).getByText('thrown away').waitFor({ timeout: 20_000 })
    check(name, installer() === undefined && app.app.exitCode === null, await notice(page).locator('p').innerText())
  }

  // A good one, but a page whose note is not kept, then one that never says: nothing installed, the window back.
  release = good
  for (const [name, says] of [
    ['a note that could not be kept stops it, and the window comes back', 'no'],
    ['so does a page that never answers', 'nothing'],
  ]) {
    await page.evaluate((word) => void (window.__instead = word), says)
    await notice(page).getByRole('button', { name: 'Try again' }).click()
    await notice(page).getByText('could not be kept').waitFor({ timeout: 20_000 })
    const shown = spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${app.app.pid}).MainWindowHandle -ne 0`], { encoding: 'utf8' }).stdout.trim()
    check(name, installer() === undefined && app.app.exitCode === null && shown === 'True', `${await notice(page).locator('p').innerText()} The window shows: ${shown}`)
    await page.evaluate(() => void (window.__instead = undefined))
  }

  // The real one, with two windows open and words typed in each a moment before.
  const [second] = await Promise.all([context.waitForEvent('page'), page.evaluate(() => void window.open(`${location.origin}/#/`, '_blank'))])
  await onItsPage(second)
  await write(second, 'Second window, just before the update')
  await page.bringToFront()
  await write(page, 'First window, just before the update')
  const pressed = Date.now()
  await notice(page).getByRole('button', { name: 'Try again' }).click()
  const gone = await ended(app.app, 20_000)
  const took = Date.now() - pressed
  for (let i = 0; i < 50 && installer() === undefined; i++) await new Promise((resolve) => setTimeout(resolve, 100))
  check('a good one starts its installer, and the app ends', gone && installer() === '/P /UPDATE /R /ARGS', `ended ${took} ms after the click; the installer was started with "${installer()}"`)
  await browser.close().catch(() => undefined)

  const again = await open('installed', true)
  await again.page.goto(`${new URL(again.page.url()).origin}/#/`)
  await again.page.locator('.card-open').first().waitFor({ timeout: 30_000 })
  const kept = []
  const cards = await again.page.locator('.card-open').count()
  for (let i = 0; i < cards; i++) {
    await again.page.goto(`${new URL(again.page.url()).origin}/#/`)
    await again.page.locator('.card-open').nth(i).click()
    await again.page.locator('.nw-frame .ProseMirror').first().waitFor({ timeout: 30_000 })
    kept.push((await again.page.locator('.nw-frame .ProseMirror').first().innerText()).trim())
  }
  check('every note is kept, in both windows', ['First window, just before the update', 'Second window, just before the update', 'Typed while a false update was refused'].every((words) => kept.includes(words)), kept.join(' | '))
  await close(again)
} catch (error) {
  check('the check ran to its end', false, String(error))
} finally {
  await browser?.close().catch(() => undefined)
  for (const app of opened) app.kill()
  server?.close()
  server?.closeAllConnections()
  // WebView2 lets go of its folder a moment after the app closes.
  await new Promise((resolve) => setTimeout(resolve, 1500))
  rmSync(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
}

console.table(results)
if (results.some((r) => r.result !== 'pass')) process.exitCode = 1
