/** The files that carry the app's version, each with the pattern that finds where it says it. */
export const PLACES: Record<string, RegExp>
/** Whether a version is numbered as releases are: 1.2.3, or a testing one such as 1.2.3-beta.1. */
export function isVersion(version: string): boolean
/** The version a file says, or undefined when it says none where it should. */
export function versionIn(text: string, file: string): string | undefined
/** The file saying another version; throws when it says none where it should. */
export function withVersion(text: string, file: string, version: string): string
/** The changelog with what Unreleased lists moved under the version's own dated heading. */
export function released(changelog: string, version: string, date: string): string
/** What the changelog lists for a version: the release's notes. */
export function notesOf(changelog: string, version: string): string
/** What keeps a tag from being released, as sentences; none when it can be. */
export function problemsOf(tag: string, files: Record<string, string>): string[]
