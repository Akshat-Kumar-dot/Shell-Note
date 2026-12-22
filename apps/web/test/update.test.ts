// When the desktop app looks for a new version, and when it says so: once a day at most, again at each start until the
// person puts it off, and never of a version that is running already.
import { describe, expect, it, vi } from 'vitest'
import { newVersion, putOff, releasePage, type NewVersion, type UpdateHost } from '../src/update.js'

const HOUR = 60 * 60 * 1000
const START = Date.UTC(2027, 0, 4, 9)
const NEXT: NewVersion = { version: '0.3.0', installs: true }

const host = (found: NewVersion | null) => ({ check: vi.fn(async () => found), install: vi.fn(async () => undefined) }) satisfies UpdateHost

/** A page's storage, in memory; `full` refuses to keep anything. */
function storageOf(full = false): Storage {
  const kept = new Map<string, string>()
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('full')
      kept.set(key, value)
    },
  } as unknown as Storage
}

describe('a new version of the app', () => {
  it('is looked for at the first start, then not again until a day has passed', async () => {
    const [app, storage] = [host(null), storageOf()]
    expect(await newVersion(app, '0.2.0', storage, START)).toBeUndefined()
    await newVersion(app, '0.2.0', storage, START + 23 * HOUR)
    expect(app.check).toHaveBeenCalledTimes(1)
    await newVersion(app, '0.2.0', storage, START + 24 * HOUR)
    expect(app.check).toHaveBeenCalledTimes(2)
  })

  it('is told at each start until it is put off, with no second look that day', async () => {
    const [app, storage] = [host(NEXT), storageOf()]
    expect(await newVersion(app, '0.2.0', storage, START)).toEqual(NEXT)
    expect(await newVersion(app, '0.2.0', storage, START + HOUR)).toEqual(NEXT)
    putOff(storage)
    expect(await newVersion(app, '0.2.0', storage, START + 2 * HOUR)).toBeUndefined()
    expect(app.check).toHaveBeenCalledTimes(1)
    // The next day it is told again.
    expect(await newVersion(app, '0.2.0', storage, START + 25 * HOUR)).toEqual(NEXT)
  })

  it('is not told once the app has been updated', async () => {
    const [app, storage] = [host(NEXT), storageOf()]
    await newVersion(app, '0.2.0', storage, START)
    expect(await newVersion(app, '0.3.0', storage, START + HOUR)).toBeUndefined()
  })

  it('is looked for again after a look that failed, a clock set back, or a storage it cannot read', async () => {
    const [app, storage] = [host(NEXT), storageOf()]
    app.check.mockRejectedValueOnce(new Error('no connection'))
    await expect(newVersion(app, '0.2.0', storage, START)).rejects.toThrow('no connection')
    expect(await newVersion(app, '0.2.0', storage, START + 1000)).toEqual(NEXT)
    await newVersion(app, '0.2.0', storage, START - 48 * HOUR)
    expect(app.check).toHaveBeenCalledTimes(3)
    storage.setItem('shellnote:update', 'not what the app keeps')
    expect(await newVersion(app, '0.2.0', storage, START)).toEqual(NEXT)
  })

  it('is still told when nothing can be stored', async () => {
    expect(await newVersion(host(NEXT), '0.2.0', storageOf(true), START)).toEqual(NEXT)
  })

  it('has its notes on its own release page', () => {
    expect(releasePage('0.3.0')).toBe('https://github.com/Akshat-Kumar-dot/Shell-Note/releases/tag/v0.3.0')
  })
})
