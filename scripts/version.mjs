// The app's one version number, in each file that carries it, and the changelog's notes for each version. Run before
// tagging a release; the release workflow runs it too, and stops unless the tag and every file agree.
//
//   node scripts/version.mjs 0.2.0           0.2.0 in every file, and what the changelog lists as Unreleased becomes
//                                            its 0.2.0 section, dated today
//   node scripts/version.mjs --check v0.2.0  fails unless every file says 0.2.0 and the changelog has notes for it
//   node scripts/version.mjs --notes v0.2.0  prints those notes: the release's own
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** A version as releases are numbered: 1.2.3, or a testing one such as 1.2.3-beta.1. */
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u

/**
 * The files that carry the app's version, each with where it says it: the top-level "version" of the JSON files (two
 * spaces in), the [package] version of Cargo.toml (the first line that starts with `version`), and the app's own entry
 * in Cargo.lock, which cargo's `--locked` holds to.
 */
export const PLACES = {
  'apps/desktop/package.json': /^( {2}"version": ")([^"]*)(")/mu,
  'apps/desktop/src-tauri/tauri.conf.json': /^( {2}"version": ")([^"]*)(")/mu,
  'apps/desktop/src-tauri/Cargo.toml': /^(version = ")([^"]*)(")/mu,
  'apps/desktop/src-tauri/Cargo.lock': /(\[\[package\]\]\r?\nname = "shellnote"\r?\nversion = ")([^"]*)(")/u,
}

const SETTINGS = 'apps/desktop/src-tauri/tauri.conf.json'

/** Whether a version is numbered as releases are. */
export function isVersion(version) {
  return VERSION.test(version)
}

/** The version a file says, or undefined when it says none where it should. */
export function versionIn(text, file) {
  return PLACES[file]?.exec(text)?.[2]
}

/** The file saying another version; throws when it says none where it should. */
export function withVersion(text, file, version) {
  const place = PLACES[file]
  if (!place?.test(text)) throw new Error(`${file} says no version where it should`)
  return text.replace(place, (_, before, _old, after) => `${before}${version}${after}`)
}

const UNRELEASED = /^## \[Unreleased\][^\S\r\n]*$/mu
/** The next version's heading: `###` and deeper are a section's own parts. */
const NEXT = /^## /mu
const escaped = (words) => words.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')

/** What follows a heading, up to the next version's heading. */
function sectionAfter(changelog, heading) {
  const rest = changelog.slice(heading.index + heading[0].length)
  const next = NEXT.exec(rest)
  return { body: next ? rest.slice(0, next.index) : rest, after: next ? rest.slice(next.index) : '' }
}

/**
 * The changelog with everything Unreleased lists moved under the version's own heading, dated, and Unreleased left
 * empty above it. Throws when Unreleased lists nothing, or the version is in the changelog already.
 */
export function released(changelog, version, date) {
  const heading = UNRELEASED.exec(changelog)
  if (!heading) throw new Error('The changelog has no "## [Unreleased]" heading')
  if (new RegExp(`^## \\[${escaped(version)}\\]`, 'mu').test(changelog)) throw new Error(`The changelog has ${version} already`)
  const { body, after } = sectionAfter(changelog, heading)
  if (!/\S/u.test(body)) throw new Error('The changelog lists nothing under Unreleased: there is nothing to release')
  const newline = changelog.includes('\r\n') ? '\r\n' : '\n'
  const upTo = changelog.slice(0, heading.index + heading[0].length)
  return `${upTo}${newline}${newline}## [${version}] - ${date}${body}${after}`
}

/** What the changelog lists for a version: the release's notes. Throws when it lists nothing for it. */
export function notesOf(changelog, version) {
  const heading = new RegExp(`^## \\[${escaped(version)}\\][^\\r\\n]*$`, 'mu').exec(changelog)
  if (!heading) throw new Error(`The changelog has no section for ${version}`)
  const notes = sectionAfter(changelog, heading).body.trim()
  if (!notes) throw new Error(`The changelog lists nothing for ${version}`)
  return notes
}

/** Whether the app's settings carry the public key its updates are checked with (scripts/latest.mjs signs for it). */
function hasUpdateKey(settings) {
  try {
    return Boolean(JSON.parse(settings).plugins.updater.pubkey)
  } catch {
    return false
  }
}

/**
 * What keeps a tag from being released, as sentences: a tag that is no version, each file that says another version, an
 * app that could never be updated, having no key to check an update with, and a changelog without notes for it. `files` holds each file of PLACES, and CHANGELOG.md, by its path.
 */
export function problemsOf(tag, files) {
  const version = tag.replace(/^v/u, '')
  if (!tag.startsWith('v') || !isVersion(version)) return [`"${tag}" is not a version tag such as v0.2.0`]
  const problems = []
  for (const file of Object.keys(PLACES)) {
    const said = versionIn(files[file] ?? '', file)
    if (said !== version) problems.push(`${file} says ${said ?? 'no version'}, not ${version}`)
  }
  if (!hasUpdateKey(files[SETTINGS] ?? '')) problems.push(`${SETTINGS} has no update key (plugins.updater.pubkey): a copy of this version could never update itself`)
  try {
    notesOf(files['CHANGELOG.md'] ?? '', version)
  } catch (error) {
    problems.push(error.message)
  }
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const read = (file) => readFileSync(join(root, file), 'utf8')
  const [first, second] = process.argv.slice(2)
  try {
    if (first === '--check' && second) {
      const files = Object.fromEntries([...Object.keys(PLACES), 'CHANGELOG.md'].map((file) => [file, read(file)]))
      const problems = problemsOf(second, files)
      if (problems.length > 0) {
        console.error(`${second} cannot be released:\n${problems.map((problem) => `- ${problem}`).join('\n')}`)
        process.exit(1)
      }
      console.log(`${second}: every file says ${second.slice(1)}, and the changelog has its notes.`)
    } else if (first === '--notes' && second) {
      process.stdout.write(`${notesOf(read('CHANGELOG.md'), second.replace(/^v/u, ''))}\n`)
    } else if (first && isVersion(first)) {
      // Every file worked out first, so that a fault in one leaves all of them as they were.
      const changed = Object.keys(PLACES).map((file) => [file, withVersion(read(file), file, first)])
      changed.push(['CHANGELOG.md', released(read('CHANGELOG.md'), first, new Date().toISOString().slice(0, 10))])
      for (const [file, text] of changed) writeFileSync(join(root, file), text)
      console.log(`Every file says ${first}, and the changelog's Unreleased is now ${first}: commit, then tag v${first}.`)
    } else {
      console.error('Use: node scripts/version.mjs <version> | --check <tag> | --notes <tag>')
      process.exit(1)
    }
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
