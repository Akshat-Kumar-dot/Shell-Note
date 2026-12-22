// latest.json, on each release: what installed copies of the app read to find a newer version. It holds the version, its
// notes, the installer's address and the installer's signature. Before it is written the signature is checked as the
// app will check it, against the public key inside the app: with a wrong key, or a signature made for another version,
// every copy would refuse the update, so the release stops here instead.
//
//   node scripts/latest.mjs v0.2.0 release/ShellNote-Setup.exe > latest.json
//
// The signature is read from the file beside the installer, ShellNote-Setup.exe.sig, as `tauri signer sign` writes it.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isVersion, notesOf } from './version.mjs'

const RELEASES = 'https://github.com/Akshat-Kumar-dot/Shell-Note/releases/download'
/** What comes before an Ed25519 key's 32 bytes in the form Node reads (SubjectPublicKeyInfo). */
const ED25519 = Buffer.from('302a300506032b6570032100', 'hex')

const linesOf = (base64) => Buffer.from(base64, 'base64').toString('utf8').split(/\r?\n/u)

/**
 * What is wrong with an installer's signature, or undefined when the app would take it. `key` is the public key as
 * tauri.conf.json has it. Both are in minisign's form: a key is the letters "Ed", its number (8 bytes) and the key;
 * a signature is "ED", the number of its key, and the signature of the file's BLAKE2b hash; a second signature covers
 * the first and the comment after it, which names the version.
 */
export function signatureProblem(installer, signature, key, version) {
  if (!key) return 'the app has no update key'
  const keyBytes = Buffer.from(linesOf(key)[1] ?? '', 'base64')
  const [, first = '', comment = '', second = ''] = linesOf(signature)
  const signed = Buffer.from(first, 'base64')
  const both = Buffer.from(second, 'base64')
  const trusted = /^trusted comment: (.*)$/u.exec(comment)?.[1]
  if (keyBytes.length !== 42 || keyBytes.toString('latin1', 0, 2) !== 'Ed') return "the app's update key is not one"
  if (signed.length !== 74 || signed.toString('latin1', 0, 2) !== 'ED' || both.length !== 64 || trusted === undefined) return 'the signature is not one'
  if (!signed.subarray(2, 10).equals(keyBytes.subarray(2, 10))) return "the signature was made with another key than the app's"
  const publicKey = createPublicKey({ key: Buffer.concat([ED25519, keyBytes.subarray(10)]), format: 'der', type: 'spki' })
  const seal = signed.subarray(10)
  if (!verify(null, createHash('blake2b512').update(installer).digest(), publicKey, seal)) return 'the signature is not of this file'
  if (!verify(null, Buffer.concat([seal, Buffer.from(trusted, 'utf8')]), publicKey, both)) return "the signature's version was changed"
  const said = trusted.split('\t').find((field) => field.startsWith('version:'))?.slice('version:'.length)
  if (said !== version) return `the signature is for ${said === undefined ? 'no version' : `version ${said}`}, not ${version}`
  return undefined
}

/** latest.json for a version: one installer, for Windows on an x64 processor. */
export function latestOf({ version, notes, date, file, signature }) {
  return { version, notes, pub_date: date, platforms: { 'windows-x86_64': { signature, url: `${RELEASES}/v${version}/${file}` } } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [tag = '', path] = process.argv.slice(2)
  const version = tag.replace(/^v/u, '')
  if (!tag.startsWith('v') || !isVersion(version) || !path) {
    console.error('Use: node scripts/latest.mjs <tag> <installer>')
    process.exit(1)
  }
  const root = fileURLToPath(new URL('..', import.meta.url))
  const signature = readFileSync(`${path}.sig`, 'utf8').trim()
  const key = JSON.parse(readFileSync(join(root, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8')).plugins.updater.pubkey
  const problem = signatureProblem(readFileSync(path), signature, key, version)
  if (problem) {
    console.error(`No copy of the app would take ${tag}: ${problem}.`)
    process.exit(1)
  }
  const notes = notesOf(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), version)
  process.stdout.write(`${JSON.stringify(latestOf({ version, notes, date: new Date().toISOString(), file: basename(path), signature }), null, 2)}\n`)
}
