// A table's row heights (`heights`, version 10) kept in step with its rows, however the rows are changed: typed, moved,
// taken out, written again by the AI or merged. A row that stayed keeps its height, wherever it went; a new one is as
// tall as it is told to be, or as its words.

/** The heights of a table's rows after a change: `from[i]` is the row that new row `i` was, or takes its height from. None when no row has one. */
export function heightsFrom(heights: readonly number[], from: readonly (number | undefined)[]): number[] | undefined {
  const next = from.map((old) => (old === undefined ? 0 : (heights[old] ?? 0)))
  return next.some((height) => height > 0) ? next : undefined
}

const sameRow = (a: unknown, b: unknown): boolean => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((cell, i) => cell === b[i])

/**
 * The heights of a table's rows after a change that says only what the rows are now: the rows alike at the top and at
 * the foot kept theirs, and those between are as tall as their words.
 */
export function heightsKept(heights: readonly number[], before: readonly unknown[], after: readonly unknown[]): number[] | undefined {
  if (before.length === after.length) return heightsFrom(heights, after.map((_, i) => i))
  const most = Math.min(before.length, after.length)
  let top = 0
  while (top < most && sameRow(before[top], after[top])) top++
  let foot = 0
  while (foot < most - top && sameRow(before[before.length - 1 - foot], after[after.length - 1 - foot])) foot++
  return heightsFrom(heights, after.map((_, i) => (i < top ? i : i >= after.length - foot ? i - after.length + before.length : undefined)))
}
