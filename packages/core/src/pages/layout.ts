// How a new note's paper is laid out, as the question a new note starts with offers it and note.new's layout= says it:
// A4 pages one below another, one endless sheet as wide as its paper that grows down, or one that grows every way.

export const LAYOUTS = ['pages', 'endless down', 'endless every way'] as const

/** How a new note's paper is laid out. */
export type Layout = (typeof LAYOUTS)[number]
