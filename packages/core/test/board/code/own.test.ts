// ShellNote's own code: each line read on its own, all a flowchart holds said, and read back as itself.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { CodeChart } from '../../../src/board/code/change.js'
import { lexOwn, readOwn, writeOwn } from '../../../src/board/code/own.js'
import { AnyColor, NodeShape } from '../../../src/index.js'

const why = (src: string): string[] => readOwn(src).problems.map((problem) => `${problem.line}: ${problem.why}`)
/** What each mistake marks in the code. */
const marked = (src: string): string[] => readOwn(src).problems.map((problem) => src.slice(problem.from, problem.to))

describe('the tokens of ShellNote code', () => {
  it('are the text, put together again, whatever it is', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.array(fc.constantFrom('step ', 'link', 'area', 'A', '"', '""', '"a b"', ' ', '\n', '\r\n', '#', '->', '--', '<->', '40x16', '-2.5,3', 'at', 'size', 'blue', '#e0563a', 'é', '한', '.', 'x', ',')).map((parts) => parts.join(''))), (src) => {
        const tokens = lexOwn(src)
        expect(tokens.map((token) => token.text).join('')).toBe(src)
        const lines = src.split(/\r\n?|\n/u)
        for (const token of tokens) {
          expect(token.text).not.toBe('')
          expect(src.startsWith(token.text, token.at)).toBe(true)
          if (token.kind !== 'newline') expect(lines[token.line - 1]!.startsWith(token.text, token.col)).toBe(true)
        }
      }),
      { numRuns: 4000 },
    )
  })

  it('say what each part is', () => {
    const kinds = (line: string): string => lexOwn(line).filter((token) => token.kind !== 'space').map((token) => `${token.kind}:${token.text}`).join(' ')
    expect(kinds('flowchart right')).toBe('keyword:flowchart flow:right')
    expect(kinds('step A "Hard" box at 20,10 size 40x16 color blue')).toBe('keyword:step name:A words:"Hard" look:box look:at number:20,10 look:size number:40x16 look:color look:blue')
    expect(kinds('step A "Hard" color #E0563A')).toBe('keyword:step name:A words:"Hard" look:color color:#E0563A')
    expect(kinds('link A -> B "Text" dotted')).toBe('keyword:link name:A arrow:-> name:B words:"Text" look:dotted')
    expect(kinds('  # a note to self')).toBe('comment:# a note to self')
    // A step's name may be any word, and a number.
    expect(kinds('step box "x"')).toBe('keyword:step name:box words:"x"')
    expect(kinds('link 1 -> step')).toBe('keyword:link name:1 arrow:-> name:step')
    expect(kinds('step A widgets')).toBe('keyword:step name:A bad:widgets')
  })
})

describe('a line of ShellNote code', () => {
  it('says a step: its words, shape, place, size and colour, in any order after its words', () => {
    expect(readOwn('step A "Hard" box at 20,10 size 40x16 color blue').chart.nodes).toEqual([{ key: 'A', md: 'Hard', shape: 'box', at: { x: 2000, y: 1000 }, size: { w: 4000, h: 1600 }, color: 'blue' }])
    expect(readOwn('step A "Hard" color #E0563A size 40.5 x 16 diamond at -20.25, 0').chart.nodes).toEqual([{ key: 'A', md: 'Hard', shape: 'diamond', at: { x: -2025, y: 0 }, size: { w: 4050, h: 1600 }, color: '#e0563a' }])
    expect(readOwn('step A').chart.nodes).toEqual([{ key: 'A', md: 'A', shape: 'box' }])
    expect(readOwn('step A ""').chart.nodes).toEqual([{ key: 'A', md: '', shape: 'box' }])
    expect(readOwn('step A "Say ""yes"" # twice"').chart.nodes[0]!.md).toBe('Say "yes" # twice')
  })

  it('says a link, before or after the steps it joins', () => {
    const { chart, problems } = readOwn('link A -> B "Text" curved dotted\nstep A\nstep B\nlink B -- A thick')
    expect(problems).toEqual([])
    expect(chart.links).toEqual([{ from: 'A', to: 'B', label: 'Text', path: 'curved', line: 'dotted' }, { from: 'B', to: 'A', head: 'none', line: 'thick' }])
    expect(readOwn('step A\nstep B\nlink A <-> B "x"').chart.links).toEqual([{ from: 'A', to: 'B', label: 'x' }, { from: 'B', to: 'A', label: 'x' }])
  })

  it('says an area, and the way it all runs', () => {
    const { chart } = readOwn('flowchart left\narea "Page 1" at 0,0 size 210x297')
    expect(chart).toMatchObject({ flow: 'left', whole: true, areas: [{ name: 'Page 1', x: 0, y: 0, w: 21_000, h: 29_700 }] })
    expect(readOwn('flowchart').chart.flow).toBe('down')
    expect(readOwn('').problems).toEqual([])
  })

  it('that does not read is a mistake with its place, and the others are read', () => {
    const src = 'flowchart sideways\nstep A "Hard" boks\nstep "x"\nstep B "open\nstep C at 2\nstep D size 0x4\nstep E color blu\nbox F\nstep G\narea at 0,0 size 1x1'
    expect(why(src)).toEqual([
      '1: a flowchart runs down, right, up or left: flowchart down, or right, up, left',
      '2: "boks" means nothing on a step: step A "Words" box at 20,10 size 40x16 color blue',
      '3: ""x"" is no name for a step: step A "Words" box at 20,10 size 40x16 color blue',
      '4: the quote is not closed: step A "Words" box at 20,10 size 40x16 color blue',
      '5: a place is two numbers in millimetres: step A "Words" box at 20,10 size 40x16 color blue',
      '6: a size is at least 1 millimetre each way: step A "Words" box at 20,10 size 40x16 color blue',
      '7: a colour is ink, gray, red, orange, yellow, green, blue, purple, or a code such as #e0563a: step A "Words" box at 20,10 size 40x16 color blue',
      '8: a line begins with flowchart, step, link or area, not "box"',
      '10: an area has a name in quotes: area "Page 1" at 0,0 size 210x297',
    ])
    expect(marked(src)).toEqual(['sideways', 'boks', '"x"', '"open', '2', '0x4', 'blu', 'box', 'at'])
    expect(readOwn(src).chart.nodes.map((node) => node.key)).toEqual(['G'])
  })

  it('that says what cannot be is a mistake too', () => {
    expect(why('step A\nstep A')).toEqual(['2: there is a step A already: give this one another name'])
    expect(why('step A\nlink A -> B')).toEqual(['2: there is no step B: write step B on a line of its own'])
    expect(marked('step A\nlink A -> B')).toEqual(['B'])
    // A step whose own line is wrong is told of there alone.
    expect(why('step A\nstep B boks\nlink A -> B')).toHaveLength(1)
    expect(why('step A\nlink A -> A')[0]).toContain('a step does not lead to itself')
    expect(why('step A\nstep B\nlink A -> B\nlink A -> B')).toEqual(['4: A leads to B already: one link for each two steps, each way'])
    expect(why('step A box round')[0]).toContain('a shape is said twice')
    expect(why('step A at 0,0 at 1,1')[0]).toContain('at is said twice')
    expect(why('step A at 9999999,0')[0]).toContain('at most 100000 millimetres')
    expect(why('step A box "late"')[0]).toContain("a step's words come after its name")
    expect(why('step A "a" "b"')[0]).toContain("a step's words come after its name")
    expect(why('step A\nstep B\nlink A to B')[0]).toContain('an arrow comes between two steps')
    expect(readOwn('step A\nstep B\nstep C', 2).problems).toMatchObject([{ line: 3, whole: true }])
  })

  it('may be a comment, which the reading tells of', () => {
    expect(readOwn('# first\nstep A').comments).toBe(true)
    expect(readOwn('step A "# not one"').comments).toBe(false)
  })
})

describe('a chart written in ShellNote code', () => {
  const key = fc.constantFrom('A', 'B2', 'step', 'box', '7', '3x4', 's1', 'at', 'Größe', 'a-b', 'v1.2', 'end', '한국')
  const words = fc.oneof(fc.string({ maxLength: 30 }), fc.array(fc.constantFrom('a', ' ', '"', '""', '\\', '#', '->', '%%', ',', '3x4', '$x$', '**b**', '\n'), { maxLength: 8 }).map((parts) => parts.join('')))
  const tidy = (md: string): string => md.replace(/\s+/gu, ' ').trim()
  const place = fc.integer({ min: -900_000, max: 900_000 })
  const side = fc.integer({ min: 100, max: 90_000 })
  const color = fc.oneof(fc.constantFrom('ink', 'blue', 'red'), fc.constantFrom('#e0563a', '#000000')).map((each) => AnyColor.parse(each))
  const chart: fc.Arbitrary<CodeChart> = fc
    .record({
      flow: fc.constantFrom('down' as const, 'right' as const, 'up' as const, 'left' as const),
      nodes: fc.uniqueArray(
        fc.record({ key, shape: fc.constantFrom(...NodeShape.options), md: words, at: fc.option(fc.record({ x: place, y: place }), { nil: undefined }), size: fc.option(fc.record({ w: side, h: side }), { nil: undefined }), color: fc.option(color, { nil: undefined }) }),
        { maxLength: 6, selector: (each) => each.key },
      ),
      joins: fc.array(fc.record({ from: fc.nat(5), to: fc.nat(5), label: words, line: fc.constantFrom(undefined, 'dotted' as const, 'thick' as const), head: fc.constantFrom(undefined, 'none' as const), path: fc.constantFrom(undefined, 'curved' as const, 'straight' as const) }), { maxLength: 8 }),
      areas: fc.array(fc.record({ name: words.map(tidy).filter((name) => name !== ''), x: place, y: place, w: side, h: side }), { maxLength: 2 }),
    })
    .map(({ flow, nodes, joins, areas }): CodeChart => {
      const known = <T extends object>(from: T): T => Object.fromEntries(Object.entries(from).filter(([, value]) => value !== undefined)) as T
      const seen = new Set<string>()
      const links = joins.flatMap(({ from, to, label, ...rest }) => {
        const [a, b] = [nodes[from]?.key, nodes[to]?.key]
        if (a === undefined || b === undefined || a === b || seen.has(`${a}>${b}`)) return []
        seen.add(`${a}>${b}`)
        return [known({ from: a, to: b, label: tidy(label) || undefined, ...rest })]
      })
      return { flow, nodes: nodes.map((node) => known({ ...node, md: tidy(node.md) })), links, areas, whole: true } as CodeChart
    })

  it('reads back as itself, whatever its words hold', () => {
    fc.assert(
      fc.property(chart, (from) => {
        const src = writeOwn(from)
        const { chart: back, problems } = readOwn(src)
        expect(problems, src).toEqual([])
        expect(back).toEqual(from)
        expect(writeOwn(back)).toBe(src)
      }),
      { numRuns: 3000 },
    )
  })

  it('is one line for each thing', () => {
    expect(writeOwn({ flow: 'down', nodes: [{ key: 'A', shape: 'box', md: 'Say "yes"', at: { x: 2050, y: -1000 }, size: { w: 4000, h: 1600 }, color: 'blue' }, { key: 'B', shape: 'round', md: '' }], links: [{ from: 'A', to: 'B', label: 'Text', line: 'dotted', path: 'curved' }], areas: [{ name: 'Page 1', x: 0, y: 0, w: 21_000, h: 29_700 }] })).toBe(
      'flowchart down\nstep A "Say ""yes""" box at 20.5,-10 size 40x16 color blue\nstep B "" round\nlink A -> B "Text" dotted curved\narea "Page 1" at 0,0 size 210x297',
    )
  })

  it('is read in time whatever it holds', () => {
    for (const piece of ['"', '""', 'step A "', '#', '-', '1x', 'a.', 'step A at 1,1\n', '<-> ']) {
      const src = piece.repeat(Math.ceil(100_000 / piece.length))
      const from = performance.now()
      readOwn(src)
      expect(performance.now() - from, piece).toBeLessThan(3000)
    }
  })
})
