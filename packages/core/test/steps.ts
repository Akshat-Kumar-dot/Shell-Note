// How much work the code does, counted and not timed: the same on any computer, however slow or busy, where a time is
// not. Import this before the code it counts, since the engine counts only what it reads after being asked to.
import { Session } from 'node:inspector'

interface Counted {
  result: { url: string; functions: { ranges: { count: number }[] }[] }[]
}

const session = new Session()
session.connect()
session.post('Profiler.enable')
session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true })

/** How often each function and each branch of the packages ran since this was last asked, added up. */
function ran(): number {
  let steps = 0
  // In a session of its own process, the answer comes before `post` returns.
  session.post('Profiler.takePreciseCoverage', (error, counted) => {
    if (error) throw error
    for (const { url, functions } of (counted as Counted).result) {
      if (/[\\/]packages[\\/]\w+[\\/]src[\\/]/u.test(url)) for (const { ranges } of functions) for (const { count } of ranges) steps += count
    }
  })
  return steps
}

type Method = (this: { length: number }, ...args: unknown[]) => unknown

/** How far a search from `from` went: to what it found, or to the end. */
const reached = (length: number, from: unknown, answer: unknown): number => {
  const start = typeof from === 'number' ? Math.min(Math.max(from, 0), length) : 0
  return typeof answer === 'number' && answer >= 0 ? answer + 1 - start : length - start
}
const whole = (length: number): number => length

/**
 * What walks a list or a text inside the engine, where nothing is counted, and how much of it goes in one step: a
 * search through a list looks at one thing after another, while one through a text, and a copy, take many at once.
 */
const WALKS: [object, string, (length: number, from: unknown, answer: unknown) => number, number][] = [
  [Array.prototype, 'indexOf', reached, 1],
  [Array.prototype, 'lastIndexOf', whole, 1],
  [Array.prototype, 'includes', whole, 1],
  [Array.prototype, 'slice', whole, 32],
  [Array.prototype, 'splice', whole, 32],
  [Array.prototype, 'concat', whole, 32],
  [String.prototype, 'indexOf', reached, 8],
  [String.prototype, 'includes', reached, 8],
]

/** The steps `run` takes. Not counted: what a regular expression looks at, and a copy made with `...`. */
export function stepsOf(run: () => void): number {
  let walked = 0
  const kept = WALKS.map(([owner, name]) => Object.getOwnPropertyDescriptor(owner, name)!)
  ran()
  try {
    WALKS.forEach(([owner, name, walk, atOnce], i) => {
      const real = kept[i]!.value as Method
      const counting: Method = function (...args) {
        const { length } = this
        const answer = real.apply(this, args)
        walked += walk(length, args[1], answer) / atOnce
        return answer
      }
      Object.defineProperty(owner, name, { ...kept[i], value: counting })
    })
    run()
  } finally {
    WALKS.forEach(([owner, name], i) => Object.defineProperty(owner, name, kept[i]!))
  }
  const steps = ran()
  if (steps === 0) throw new Error('No step was counted: import steps.ts before the code it counts.')
  return steps + Math.round(walked)
}

/** Well over five times the steps for five times the text: what follows is looked through again for each piece. */
export const TOO_FAST = 8

/**
 * How many times the steps `read` takes for five times the text, `piece` over and over: about five when each piece is
 * read once, up to twenty-five when what follows is looked through again for each. What a pattern looks at is not
 * counted, so a text that would hold the app for seconds is refused by the clock, far beyond what any of them takes.
 */
export function growthOf(read: (text: string) => void, piece: string): number {
  const text = (length: number): string => piece.repeat(Math.ceil(length / piece.length))
  const growth = stepsOf(() => read(text(20_000))) / stepsOf(() => read(text(4000)))
  // What grows too fast is known already, and would take minutes on a long text.
  if (growth >= TOO_FAST) return growth
  const before = performance.now()
  read(text(200_000))
  const took = performance.now() - before
  if (took > 10_000) throw new Error(`200,000 characters of ${JSON.stringify(piece)} took ${Math.round(took)} ms to read`)
  return growth
}
