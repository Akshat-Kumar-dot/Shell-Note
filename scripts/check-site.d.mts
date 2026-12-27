/** The pages the site must have, each a file in its folder. */
export const PAGES: string[]
/** What is wrong with a built page, as sentences; none when it is as it should be. `closed`: a page that may reach no other site. */
export function problemsOf(html: string, options?: { closed?: boolean }): string[]
/** What is wrong with the built site, each with the page it is on. */
export function problemsOfSite(folder: string): string[]
