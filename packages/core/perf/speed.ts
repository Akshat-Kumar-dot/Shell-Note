// The speed log: how long the everyday jobs on very big notes take, and how much work each is, kept from run to run, so
// that what a change made faster or slower can be seen. It is not a test: it says nothing is right or wrong, and nothing
// waits for it.
//
//   pnpm perf:log [--note "before the change"]    run every job, keep the numbers, and show them beside the last run's
//   pnpm perf:log --show                          the runs kept so far, nothing run
//
// Times are this computer's: they change with how busy it is and with its battery. The work is counted, not timed, and
// is the same on every computer (test/steps.ts), so it says whether the code itself does more or less than before. The log is
// perf-speed.jsonl at the top of the repository, one line a run, never committed.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { stepsOf } from '../test/steps.js'
import { around, cursive, drawn } from '../test/ink/strokes.js'
import {
  apply,
  BoardLinks,
  boardLinks,
  canvasOrder,
  createDoc,
  cutPages,
  estimatedLines,
  fromFiles,
  joinPages,
  makeAliases,
  merge,
  moveOps,
  nodeSize,
  parseInline,
  preparePointers,
  stepOps,
  structureProblems,
  toFiles,
  userPrompt,
  type Block,
  type Doc,
  type Link,
  type NodeBlock,
  type Op,
  type Stroke,
} from '../src/index.js'
import { lexFlowchart } from '../src/board/code/lex.js'
import { inkBlocks, strokesAlong } from '../src/ink/hit.js'
import { recognise } from '../src/ink/shapes.js'

const LOG = fileURLToPath(new URL('../../../perf-speed.jsonl', import.meta.url))

interface Job {
  name: string
  /** Everything the job needs, made before it is timed; what it gives back is the job. */
  ready: () => () => unknown
}

/** A board of `count` steps in charts of `per`, every fifth step a decision whose "no" leads two steps back. */
function board(count: number, per: number): Doc {
  const doc = createDoc({ board: true })
  const page = doc.pages[0]!
  const blocks = doc.block.edit()
  const free: string[] = []
  for (let n = 0; n < count; n++) {
    const [chart, i] = [Math.floor(n / per), n % per]
    const decision = i % 5 === 4
    const [shape, md] = decision ? (['diamond', `Passed ${n}?`] as const) : (['box', `Step ${n}`] as const)
    const size = nodeSize(shape, md)
    const to: Link[] = []
    if (i + 1 < per && n + 1 < count) to.push(decision ? { node: `n${n + 1}`, label: 'yes' } : { node: `n${n + 1}` })
    if (decision) to.push({ node: `n${n - 2}`, label: 'no' })
    const x = (chart % 71) * 9000 + Math.round((5000 - size.w) / 2)
    blocks.set(`n${n}`, { id: `n${n}`, r: 0, type: 'node', page, x, y: Math.floor(chart / 71) * (per * 3600 + 6000) + i * 3600, w: size.w, h: size.h, shape, md, ...(to.length > 0 ? { to } : {}) } as Block)
    free.push(`n${n}`)
  }
  return { ...doc, block: blocks.freeze(), page: { [page]: { ...doc.page[page]!, free } } }
}

/** A note of one text, `count` paragraphs long. */
function longNote(count: number): Doc {
  const doc = createDoc({ title: 'Long' })
  const frame = doc.block.list().find((block) => block.type === 'frame')!
  const blocks = doc.block.edit()
  const kids = Array.from({ length: count }, (_, i) => `t${i}`)
  for (const id of kids) blocks.set(id, { id, r: 0, type: 'text', parent: frame.id, role: 'p', indent: 0, md: 'A paragraph of **some** words, as long as a line or two of a page are.' })
  blocks.set(frame.id, { ...frame, kids })
  return { ...doc, block: blocks.freeze() }
}

/** A page of forty blocks of handwriting, fifty strokes in each. */
function written(): Doc {
  const doc = createDoc({ title: 'Written' })
  const page = doc.pages[0]!
  const add = Array.from({ length: 40 }, (_, row): Op => {
    const strokes = Array.from({ length: 50 }, (_, i): Stroke => {
      const pts = drawn([{ x: i * 340, y: 0 }, { x: 200 + i * 340, y: 300 }], { seed: row * 50 + i, jitter: 5 })
      return { pts: pts.flatMap((pt) => [Math.max(0, Math.round(pt.x)), Math.max(0, Math.round(pt.y)), pt.p]), color: 'ink', width: 'm' }
    })
    return { op: 'add', block: { id: `k${row}`, r: 0, type: 'ink', page, x: 2000, y: 3000 + row * 600, w: 17_000, h: 400, strokes } }
  })
  return apply(doc, add).doc
}

const big = (): Doc => {
  const doc = board(49_999, 10)
  // As a board's screen does in a quiet moment after it opens.
  preparePointers(doc.block)
  return doc
}

// A change is made to the note the one before it left, as a person makes them: a change to an older version costs more.
const JOBS: Job[] = [
  {
    name: 'Check a board of 50,000 steps',
    ready: () => {
      const doc = big()
      return () => structureProblems(doc)
    },
  },
  {
    name: 'Move one step of 50,000',
    ready: () => {
      let doc = big()
      return () => (doc = apply(doc, moveOps(doc, ['n25000'], 100, 0)).doc)
    },
  },
  {
    name: 'Add a step to 50,000, and undo it',
    ready: () => {
      let doc = big()
      return () => {
        const added = apply(doc, stepOps(doc, 'n25003', 'after', { md: '' }, () => 'new').ops)
        return (doc = apply(added.doc, added.inverse).doc)
      }
    },
  },
  {
    name: 'What the AI is shown of 50,000 steps',
    ready: () => {
      const doc = big()
      const selection = { blocks: ['n25000'] }
      return () => userPrompt({ doc, selection, aliases: makeAliases(doc, selection), instruction: 'add a check after this' })
    },
  },
  {
    name: 'Make 2,000 steps, and undo it',
    ready: () => {
      const doc = createDoc({ board: true })
      const add = board(2000, 10).block.list().map((block): Op => ({ op: 'add', block: { ...(block as NodeBlock), page: doc.pages[0]! } }))
      return () => {
        const made = apply(doc, add)
        return apply(made.doc, made.inverse)
      }
    },
  },
  {
    name: 'Draw every link of a chart of 8,000',
    ready: () => {
      const doc = board(8000, 8000)
      return () => boardLinks(doc, doc.pages[0]!)
    },
  },
  {
    name: 'Draw the links again after one move',
    ready: () => {
      const doc = board(10_000, 1000)
      const page = doc.pages[0]!
      const moved = apply(doc, moveOps(doc, ['n4005'], 300, 0)).doc
      const links = new BoardLinks()
      links.update(doc, page)
      let there = false
      return () => {
        there = !there
        return links.update(there ? moved : doc, page)
      }
    },
  },
  {
    name: 'Read a canvas of 2,000 groups in order',
    ready: () => {
      const doc = createDoc({ canvas: true })
      const page = doc.pages[0]!
      const add = Array.from({ length: 2000 }, (_, i): Op => ({ op: 'add', block: { id: `g${i}`, r: 0, type: 'area', page, x: (i % 50) * 3000, y: Math.floor(i / 50) * 3000, w: 2000, h: 2000, name: `${i}` } }))
      const full = apply(doc, add).doc
      return () => canvasOrder(full, full.page[page]!)
    },
  },
  {
    name: 'Open a note of 5,000 paragraphs',
    ready: () => {
      const files = toFiles(longNote(5000))
      return () => fromFiles(files)
    },
  },
  {
    name: 'Type in a note of 5,000 paragraphs',
    ready: () => {
      let doc = longNote(5000)
      return () => (doc = apply(doc, [{ op: 'splice', id: 't2500', field: 'md', at: 5, del: 0, ins: 'x' }]).doc)
    },
  },
  {
    name: 'Cut 5,000 paragraphs into pages',
    ready: () => {
      const doc = joinPages(longNote(5000))
      return () => cutPages(doc, estimatedLines(doc))
    },
  },
  {
    name: 'Merge two changes to 5,000 paragraphs',
    ready: () => {
      const base = longNote(5000)
      const [mine, theirs] = [100, 4900].map((n) => apply(base, [{ op: 'update', id: `t${n}`, set: { md: 'Changed.' } }]).doc) as [Doc, Doc]
      return () => merge(mine, theirs, { base, first: 'mine' })
    },
  },
  {
    name: 'Read 100,000 characters of bold and links',
    ready: () => {
      const text = 'some **bold** words, a [link](https://a.b) and `code`; '.repeat(1800)
      return () => parseInline(text)
    },
  },
  {
    name: 'Read 100,000 characters of Mermaid',
    ready: () => {
      const text = `flowchart TD\n${'  A[Write it] -->|then| B{Good?}\n'.repeat(3000)}`
      return () => lexFlowchart(text)
    },
  },
  {
    name: 'Rub out across 2,000 strokes',
    ready: () => {
      const doc = written()
      const page = doc.pages[0]!
      inkBlocks(doc, page)
      return () => strokesAlong(doc, page, [{ x: 5000, y: 5000 }, { x: 5050, y: 5100 }], 100)
    },
  },
  {
    name: 'Know a drawn shape, 20 of them',
    ready: () => {
      const strokes = Array.from({ length: 10 }, (_, seed) => [drawn(around(3000, 3000, 2000, 2000, seed), { seed, wobble: 0.02 }), cursive(0, 0, 6, seed + 1)]).flat()
      return () => strokes.map((stroke) => recognise(stroke))
    },
  },
]

interface Run {
  at: string
  commit: string
  /** Changes not committed yet were in it. */
  changed: boolean
  note?: string
  cpu: string
  /** How long a loop that never changes took, in milliseconds: how fast the computer was just then. */
  pace: number
  jobs: Record<string, { ms: number; work: number }>
}

const middle = (times: number[]): number => times.sort((a, b) => a - b)[times.length >> 1]!

/** The middle of the runs that fit in half a second, five at least, after some to warm up. */
function timeOf(job: () => unknown): number {
  const times: number[] = []
  const from = performance.now()
  while (times.length < 8 || (performance.now() - from < 700 && times.length < 5000)) {
    const before = performance.now()
    job()
    times.push(performance.now() - before)
  }
  return middle(times.slice(3))
}

function pace(): number {
  const times = Array.from({ length: 7 }, () => {
    const before = performance.now()
    let sum = 0
    for (let i = 0; i < 2e7; i++) sum += i % 7
    return sum > 0 ? performance.now() - before : 0
  })
  return Math.min(...times)
}

const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8', cwd: fileURLToPath(new URL('.', import.meta.url)) }).trim()
const kept = (): Run[] => (existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Run) : [])

const inMs = (ms: number): string => (ms < 0.1 ? `${(ms * 1000).toFixed(0)} µs` : `${ms.toFixed(ms < 10 ? 2 : 0)} ms`)
const inFull = (work: number): string => work.toLocaleString('en')
/** How much more or less than before, or nothing where it is within `slack`: what no one should read anything into. */
function change(now: number, before: number | undefined, slack: number): string {
  if (before === undefined) return 'new'
  const by = now / Math.max(before, 1e-9) - 1
  if (Math.abs(by) <= slack) return 'same'
  return by > 0 ? `${(by * 100).toFixed(0)} % more` : `${(-by * 100).toFixed(0)} % less`
}
const day = (at: string): string => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const title = (run: Run): string => `${day(run.at)}, ${run.commit}${run.changed ? ' and changes not committed' : ''}${run.note ? `, "${run.note}"` : ''}`

function table(rows: string[][]): string {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => row[i]!.length)))
  return rows.map((row) => row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]!) : cell.padStart(widths[i]!))).join('   ')).join('\n')
}

/** How fast the computer was, against the fastest it was in any run of the log. */
function speedOf(run: Run, runs: readonly Run[]): number {
  return Math.min(...[...runs, run].filter((each) => each.cpu === run.cpu).map((each) => each.pace)) / run.pace
}

function compared(run: Run, runs: readonly Run[]): string {
  const last = runs.at(-1)
  const there = last?.cpu === run.cpu ? last : undefined
  const rows = [['', 'time', 'than last', 'work', 'than last']]
  for (const [name, { ms, work }] of Object.entries(run.jobs)) {
    rows.push([name, inMs(ms), change(ms, there?.jobs[name]?.ms, 0.2), inFull(work), change(work, last?.jobs[name]?.work, 0.005)])
  }
  const speed = speedOf(run, runs)
  const slow = [run, ...(there ? [there] : [])].some((each) => speedOf(each, runs) < 0.8)
  return [
    `Now:   ${title(run)}`,
    ...(last ? [`Last:  ${title(last)}`] : []),
    '',
    table(rows),
    '',
    `The computer ran at ${Math.round(speed * 100)} % of its best in this log.${slow ? ' It was slowed down in this run or the last: read the work, not the times.' : ''}`,
  ].join('\n')
}

const { values: args } = parseArgs({ options: { note: { type: 'string' }, show: { type: 'boolean' }, count: { type: 'boolean' } } })

if (args.count) {
  // Run by this very file, in a process of its own whose engine rewrites nothing while it runs: the count is then exact.
  console.log(JSON.stringify(JOBS.map(({ ready }) => {
    const job = ready()
    job()
    return stepsOf(job)
  })))
} else if (args.show) {
  const runs = kept()
  if (runs.length === 0) console.log('Nothing in the log yet: pnpm perf:log')
  const shown = runs.slice(-6)
  shown.forEach((run, i) => console.log(`${i + 1}  ${title(run)}, the computer at ${Math.round(speedOf(run, runs) * 100)} %`))
  const names = [...new Set(shown.flatMap((run) => Object.keys(run.jobs)))]
  const of = (what: (each: { ms: number; work: number }) => string): string => table([['', ...shown.map((_, i) => `${i + 1}`)], ...names.map((name) => [name, ...shown.map((run) => (run.jobs[name] ? what(run.jobs[name]) : ''))])])
  if (shown.length > 0) console.log(`\nWork\n${of((each) => inFull(each.work))}\n\nTime\n${of((each) => inMs(each.ms))}`)
} else {
  const counting = ['--no-opt', '--no-maglev', '--import', 'tsx', fileURLToPath(import.meta.url), '--count']
  const work = JSON.parse(execFileSync(process.execPath, counting, { encoding: 'utf8', maxBuffer: 1e7 })) as number[]
  const run: Run = {
    at: new Date().toISOString(),
    commit: git('rev-parse', '--short', 'HEAD'),
    changed: git('status', '--porcelain') !== '',
    ...(args.note ? { note: args.note } : {}),
    cpu: cpus()[0]?.model.trim() ?? '',
    pace: pace(),
    jobs: Object.fromEntries(JOBS.map(({ name, ready }, i) => [name, { ms: Number(timeOf(ready()).toPrecision(4)), work: work[i]! }])),
  }
  const runs = kept()
  appendFileSync(LOG, `${JSON.stringify(run)}\n`)
  console.log(compared(run, runs))
}
