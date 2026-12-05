// The seamless view: a note's pages drawn as one sheet with no breaks. The pages are the same as in the pages view
// (a view, never a change): between two pages, the bottom margin of the one above and the top margin of the one below
// are folded away where they hold nothing (core's foldsOf), so typed lines run on and the page line is never seen.
// Where something lies in a margin, that much of it shows, so nothing is ever hidden. Under the last page there is room
// to write; what is put there goes on a new page (core's settle).

/** The room to write in under the last page of the seamless view stands for that page, past its foot: its sheet. */
export function sheetOfSpare(target: Element): HTMLElement | null {
  const spare = target.closest<HTMLElement>('.nw-spare')
  const id = spare?.dataset.for
  if (!spare || id === undefined) return null
  return spare.parentElement?.querySelector<HTMLElement>(`.nw-page[data-page="${CSS.escape(id)}"]`) ?? null
}
