// A new version of the desktop app: whether there is one, looked for as the app starts and at most once a day (unless
// the person turned that off), or when they ask in Settings, and what they said of it. The app itself looks, fetches and checks the signature (apps/desktop/src-tauri/src/
// update.rs), and gives its part to this page (desktop.ts); in a browser there is none, and the website is always the
// newest. Nothing is fetched or installed until the person clicks Update now (shell/UpdateNotice.tsx).
import { Shared } from '@shellnote/editor'

/** A version newer than the one running. */
export interface NewVersion {
  version: string
  /** Whether this copy can install it. The portable copy cannot: it only says there is one. */
  installs: boolean
}

export interface UpdateHost {
  /** The newer version there is, or null when this is the newest. */
  check: () => Promise<NewVersion | null>
  /** Fetch it, keep every note and install it: the app then ends, and the new one opens. It fails with why it could not. */
  install: (told: (percent: number) => void) => Promise<void>
}

/** The app's part; none in a browser. */
export const updateHost = new Shared<UpdateHost | undefined>(undefined)

/** The newer version the person is told of now (shell/UpdateNotice.tsx), whichever look found it; none, or put off. */
export const updateFound = new Shared<NewVersion | undefined>(undefined)

/** The version of the app this page is; none where it was not built with one. */
export const RUNNING = typeof __SHELLNOTE_VERSION__ === 'string' ? __SHELLNOTE_VERSION__ : ''

/** Where a version's notes and files are. */
export const releasePage = (version: string): string => `https://github.com/Akshat-Kumar-dot/Shell-Note/releases/tag/v${version}`

const KEY = 'shellnote:update'
const DAILY_KEY = 'shellnote:update-daily'
const DAY = 24 * 60 * 60 * 1000

/** The last look: when, by which version of the app, and what it found that is not put off yet. */
interface Look {
  at: number
  by: string
  found?: NewVersion
}

function lastLook(storage: Storage): Look | undefined {
  try {
    const look = JSON.parse(storage.getItem(KEY) ?? 'null') as Look | null
    return look && typeof look.at === 'number' ? look : undefined
  } catch {
    return undefined
  }
}

function keepLook(storage: Storage, look: Look): void {
  try {
    storage.setItem(KEY, JSON.stringify(look))
  } catch {
    // Storage full or refused: it is looked for again at the next start.
  }
}

/** Whether the app looks by itself, once a day: so until the person turns it off (Settings, About). */
export function looksDaily(storage: Storage): boolean {
  try {
    return storage.getItem(DAILY_KEY) !== 'off'
  } catch {
    return true
  }
}

/** Turn the daily look on or off. It fails where nothing can be stored, so that Off is never said and not kept. */
export function setLooksDaily(storage: Storage, on: boolean): void {
  if (on) storage.removeItem(DAILY_KEY)
  else storage.setItem(DAILY_KEY, 'off')
}

/** When a version was last looked for and answered, whichever look it was. */
export const lookedAt = (storage: Storage): number | undefined => lastLook(storage)?.at

/** Look now, and keep what is found. A look that fails counts for nothing: the last one that did not still stands. */
export async function lookNow(host: UpdateHost, running: string, storage: Storage, now: number): Promise<NewVersion | undefined> {
  const found = (await host.check()) ?? undefined
  keepLook(storage, { at: now, by: running, ...(found ? { found } : {}) })
  return found
}

/**
 * The newer version to tell the person of as the app starts, if any. Looked for once a day at most, and not at all with
 * the daily look off: a start that does not look says again what the last look found, unless it was put off, or the app
 * has been updated since.
 */
export async function newVersion(host: UpdateHost, running: string, storage: Storage, now: number): Promise<NewVersion | undefined> {
  const last = lastLook(storage)
  // A clock set back since the last look does not put the next one off.
  const looked = last !== undefined && now >= last.at && now - last.at < DAY
  if (looked || !looksDaily(storage)) return last?.by === running ? last.found : undefined
  return lookNow(host, running, storage, now)
}

/** Later: not told again until the next look, a day after the last. */
export function putOff(storage: Storage): void {
  const last = lastLook(storage)
  if (last) keepLook(storage, { at: last.at, by: last.by })
}
