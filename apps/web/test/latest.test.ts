// latest.json, which installed copies read to find a new version (scripts/latest.mjs), and the check before it is
// written: that the installer's signature is one the app will take. The signatures are the Tauri command line's own, of
// a stand-in for an installer, made with keys thrown away since (the desktop app's own tests check the same files).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { latestOf, signatureProblem } from '../../../scripts/latest.mjs'

const fixture = (name: string): Buffer => readFileSync(new URL(`../../desktop/src-tauri/fixtures/update/${name}`, import.meta.url))
const setup = fixture('setup.txt')
const key = fixture('key.pub').toString()
const signature = (name: string): string => fixture(`${name}.sig`).toString()

/** A signature with something in its text changed. */
const changed = (name: string, from: string, to: string): string => {
  const text = Buffer.from(signature(name), 'base64').toString()
  expect(text).toContain(from)
  return Buffer.from(text.replace(from, to)).toString('base64')
}

describe("an update's signature", () => {
  it('is one the app takes when it is of this file, for this version, by the key inside the app', () => {
    expect(signatureProblem(setup, signature('signed-9.0.0'), key, '9.0.0')).toBeUndefined()
  })

  it('stops the release when the app would refuse it', () => {
    expect(signatureProblem(Buffer.from('another file'), signature('signed-9.0.0'), key, '9.0.0')).toBe('the signature is not of this file')
    expect(signatureProblem(setup, signature('signed-other-key'), key, '9.0.0')).toBe("the signature was made with another key than the app's")
    expect(signatureProblem(setup, signature('signed-8.0.0'), key, '9.0.0')).toBe('the signature is for version 8.0.0, not 9.0.0')
    expect(signatureProblem(setup, signature('signed-no-version'), key, '9.0.0')).toBe('the signature is for no version, not 9.0.0')
    expect(signatureProblem(setup, changed('signed-8.0.0', 'version:8.0.0', 'version:9.0.0'), key, '9.0.0')).toBe("the signature's version was changed")
    expect(signatureProblem(setup, '', key, '9.0.0')).toBe('the signature is not one')
    expect(signatureProblem(setup, signature('signed-9.0.0'), 'not a key', '9.0.0')).toBe("the app's update key is not one")
    expect(signatureProblem(setup, signature('signed-9.0.0'), '', '9.0.0')).toBe('the app has no update key')
  })
})

describe('latest.json', () => {
  it("names the version, its notes, and its installer on its own release, never on the newest's address", () => {
    expect(latestOf({ version: '0.2.0', notes: '- A Windows installer.', date: '2026-12-22T10:00:00.000Z', file: 'ShellNote-Setup.exe', signature: 'signed' })).toEqual({
      version: '0.2.0',
      notes: '- A Windows installer.',
      pub_date: '2026-12-22T10:00:00.000Z',
      platforms: { 'windows-x86_64': { signature: 'signed', url: 'https://github.com/Akshat-Kumar-dot/Shell-Note/releases/download/v0.2.0/ShellNote-Setup.exe' } },
    })
  })
})
