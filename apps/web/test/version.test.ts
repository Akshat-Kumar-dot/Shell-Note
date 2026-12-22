// The app's one version number (scripts/version.mjs): set in every file that carries it before a release is tagged,
// and checked by the release workflow, which stops unless the tag and every file agree and the changelog has notes.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PLACES, isVersion, notesOf, problemsOf, released, versionIn, withVersion } from '../../../scripts/version.mjs'

const root = new URL('../../../', import.meta.url)
const real = (file: string): string => readFileSync(new URL(file, root), 'utf8')

const packageJson = '{\n  "name": "@shellnote/desktop",\n  "version": "0.1.0",\n  "devDependencies": {\n    "x": { "version": "9.9.9" }\n  }\n}\n'
const tauriConf = '{\n  "productName": "ShellNote",\n  "version": "0.1.0",\n  "plugins": { "updater": { "pubkey": "a key" }, "y": { "version": "8.8.8" } }\n}\n'
const cargoToml = '[package]\nname = "shellnote"\nversion = "0.1.0"\n\n[build-dependencies]\ntauri-build = { version = "=2.7.2" }\n'
const cargoLock = '[[package]]\nname = "serde"\nversion = "1.0.0"\n\n[[package]]\nname = "shellnote"\nversion = "0.1.0"\ndependencies = [\n "serde",\n]\n\n[[package]]\nname = "shellnote-other"\nversion = "3.0.0"\n'
const changelog = [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '### Added',
  '',
  '- A Windows installer.',
  '',
  '### Fixed',
  '',
  '- The pen keeps up.',
  '',
  '## [0.1.0] - 2026-11-01',
  '',
  '### Added',
  '',
  '- The first version.',
  '',
].join('\n')

describe('the version a release carries', () => {
  it('is numbered as releases are: three numbers, or a testing one after a dash', () => {
    expect(isVersion('0.2.0')).toBe(true)
    expect(isVersion('10.20.30')).toBe(true)
    expect(isVersion('1.2.3-beta.1')).toBe(true)
    expect(isVersion('v0.2.0')).toBe(false)
    expect(isVersion('0.2')).toBe(false)
    expect(isVersion('0.2.0 ')).toBe(false)
    expect(isVersion('0.2.0\n')).toBe(false)
  })

  it('changes only the app version in each file, never a package version beside it', () => {
    const files = { 'apps/desktop/package.json': packageJson, 'apps/desktop/src-tauri/tauri.conf.json': tauriConf, 'apps/desktop/src-tauri/Cargo.toml': cargoToml, 'apps/desktop/src-tauri/Cargo.lock': cargoLock }
    for (const [file, text] of Object.entries(files)) {
      expect(versionIn(text, file)).toBe('0.1.0')
      const changed = withVersion(text, file, '0.2.0')
      expect(versionIn(changed, file)).toBe('0.2.0')
      // One line changed, and only its version: everything else word for word.
      expect(changed.replace('0.2.0', '0.1.0')).toBe(text)
    }
    expect(withVersion(packageJson, 'apps/desktop/package.json', '0.2.0')).toContain('"version": "9.9.9"')
    expect(withVersion(cargoToml, 'apps/desktop/src-tauri/Cargo.toml', '0.2.0')).toContain('tauri-build = { version = "=2.7.2" }')
    expect(withVersion(cargoLock, 'apps/desktop/src-tauri/Cargo.lock', '0.2.0')).toContain('name = "shellnote-other"\nversion = "3.0.0"')
  })

  it('finds the lockfile entry with Windows line endings too', () => {
    const crlf = cargoLock.replaceAll('\n', '\r\n')
    expect(versionIn(crlf, 'apps/desktop/src-tauri/Cargo.lock')).toBe('0.1.0')
    expect(withVersion(crlf, 'apps/desktop/src-tauri/Cargo.lock', '0.2.0')).toBe(cargoLock.replace('"shellnote"\nversion = "0.1.0"', '"shellnote"\nversion = "0.2.0"').replaceAll('\n', '\r\n'))
  })

  it('says so when a file carries no version where it should, and changes nothing', () => {
    expect(versionIn('{\n    "version": "0.1.0"\n}\n', 'apps/desktop/package.json')).toBeUndefined()
    expect(() => withVersion('[dependencies]\n', 'apps/desktop/src-tauri/Cargo.toml', '0.2.0')).toThrow(/says no version/u)
    expect(versionIn('', 'README.md')).toBeUndefined()
  })

  it('is the same in every file of the repository today', () => {
    const said = Object.keys(PLACES).map((file) => versionIn(real(file), file))
    expect(said.every((version) => version !== undefined && isVersion(version))).toBe(true)
    expect(new Set(said).size).toBe(1)
  })
})

describe("the changelog's notes for a release", () => {
  it('moves what Unreleased lists under the version, dated, and leaves Unreleased empty above it', () => {
    const after = released(changelog, '0.2.0', '2026-12-21')
    expect(after).toBe(changelog.replace('## [Unreleased]\n', '## [Unreleased]\n\n## [0.2.0] - 2026-12-21\n'))
    expect(notesOf(after, '0.2.0')).toBe('### Added\n\n- A Windows installer.\n\n### Fixed\n\n- The pen keeps up.')
    expect(notesOf(after, '0.1.0')).toBe('### Added\n\n- The first version.')
    // Unreleased now lists nothing, so a second release of nothing is refused.
    expect(() => released(after, '0.2.1', '2026-12-22')).toThrow(/nothing to release/u)
  })

  it('keeps Windows line endings as they are', () => {
    const crlf = changelog.replaceAll('\n', '\r\n')
    const after = released(crlf, '0.2.0', '2026-12-21')
    expect(after).toBe(released(changelog, '0.2.0', '2026-12-21').replaceAll('\n', '\r\n'))
    expect(notesOf(after, '0.2.0')).toBe('### Added\r\n\r\n- A Windows installer.\r\n\r\n### Fixed\r\n\r\n- The pen keeps up.')
  })

  it('refuses a version it has already, and a changelog with no Unreleased heading', () => {
    expect(() => released(changelog, '0.1.0', '2026-12-21')).toThrow(/has 0\.1\.0 already/u)
    expect(() => released('# Changelog\n\n## [0.1.0] - 2026-11-01\n\n- x\n', '0.2.0', '2026-12-21')).toThrow(/no "## \[Unreleased\]"/u)
  })

  it('has no notes for a version it does not list, nor for one with an empty section', () => {
    expect(() => notesOf(changelog, '0.3.0')).toThrow(/no section for 0\.3\.0/u)
    // 0.1.0's dots are dots, not "any letter": 0a1b0 is not 0.1.0.
    expect(() => notesOf(changelog.replace('[0.1.0]', '[0a1b0]'), '0.1.0')).toThrow(/no section/u)
    expect(() => notesOf('## [0.4.0] - 2026-12-01\n\n## [0.3.0] - 2026-11-01\n\n- x\n', '0.4.0')).toThrow(/lists nothing for 0\.4\.0/u)
  })
})

describe('a tag the release workflow may release', () => {
  const files = (version: string, notes = changelog): Record<string, string> => ({
    'apps/desktop/package.json': withVersion(packageJson, 'apps/desktop/package.json', version),
    'apps/desktop/src-tauri/tauri.conf.json': withVersion(tauriConf, 'apps/desktop/src-tauri/tauri.conf.json', version),
    'apps/desktop/src-tauri/Cargo.toml': withVersion(cargoToml, 'apps/desktop/src-tauri/Cargo.toml', version),
    'apps/desktop/src-tauri/Cargo.lock': withVersion(cargoLock, 'apps/desktop/src-tauri/Cargo.lock', version),
    'CHANGELOG.md': notes,
  })

  it('passes when every file says its version and the changelog has notes for it', () => {
    expect(problemsOf('v0.2.0', files('0.2.0', released(changelog, '0.2.0', '2026-12-21')))).toEqual([])
  })

  it('names each file that says another version, and a changelog with no notes', () => {
    const mixed = { ...files('0.2.0', released(changelog, '0.2.0', '2026-12-21')), 'apps/desktop/src-tauri/Cargo.lock': cargoLock }
    expect(problemsOf('v0.2.0', mixed)).toEqual(['apps/desktop/src-tauri/Cargo.lock says 0.1.0, not 0.2.0'])
    expect(problemsOf('v0.2.0', files('0.2.0'))).toEqual(['The changelog has no section for 0.2.0'])
  })

  it('refuses an app with no key to check its updates with: its copies could never be updated', () => {
    const conf = 'apps/desktop/src-tauri/tauri.conf.json'
    const good = files('0.2.0', released(changelog, '0.2.0', '2026-12-21'))
    const without = { ...good, [conf]: good[conf]!.replace('a key', '') }
    expect(problemsOf('v0.2.0', without)).toEqual([`${conf} has no update key (plugins.updater.pubkey): a copy of this version could never update itself`])
  })

  it('refuses a tag that is not a version tag', () => {
    for (const tag of ['0.2.0', 'v0.2', 'release-1', 'v0.2.0;x']) expect(problemsOf(tag, files('0.2.0'))).toEqual([`"${tag}" is not a version tag such as v0.2.0`])
  })
})
