// A new version of the desktop app: whether there is one, looked for as the app starts and at most once a day, and
// what the person said of it. The app itself looks, fetches and checks the signature (apps/desktop/src-tauri/src/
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

/** Where a version's notes and files are. */
export const releasePage = (version: string): string => `https://github.com/Akshat-Kumar-dot/Shell-Note/releases/tag/v${version}`

const KEY = 'shellnote:update'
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

/**
 * The newer version to tell the person of, if any. Looked for once a day at most: a start within the day says again
 * what the last look found, unless it was put off, or the app has been updated since. A look that fails counts for
 * nothing: the next start looks again.
 */
export async function newVersion(host: UpdateHost, running: string, storage: Storage, now: number): Promise<NewVersion | undefined> {
  const last = lastLook(storage)
  // A clock set back since the last look does not put the next one off.
  if (last && now >= last.at && now - last.at < DAY) return last.by === running ? last.found : undefined
  const found = (await host.check()) ?? undefined
  keepLook(storage, { at: now, by: running, ...(found ? { found } : {}) })
  return found
}

/** Later: not told again until the next look, a day after the last. */
export function putOff(storage: Storage): void {
  const last = lastLook(storage)
  if (last) keepLook(storage, { at: last.at, by: last.by })
}
