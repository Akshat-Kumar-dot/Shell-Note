/** What is wrong with an installer's signature, or undefined when the app, with this public key, would take it for this version. */
export function signatureProblem(installer: Uint8Array, signature: string, key: string, version: string): string | undefined
/** What installed copies read to find a new version. */
export interface Latest {
  version: string
  notes: string
  pub_date: string
  platforms: Record<string, { signature: string; url: string }>
}
/** latest.json for a version, its installer named `file` on the release. */
export function latestOf(release: { version: string; notes: string; date: string; file: string; signature: string }): Latest
