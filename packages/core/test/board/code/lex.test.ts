// The first phase of reading a flowchart's code: every character in one token, each of its right kind and in its
// right place, whatever the text.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { lexFlowchart, type Token } from '../../../src/board/code/lex.js'

/** A line's tokens but its spaces, as kind:text. */
const kinds = (src: string): string[] => lexFlowchart(src).filter((token) => token.kind !== 'space' && token.kind !== 'newline').map((token) => `${token.kind}:${token.text}`)
/** The tokens of a statement after the first line. */
const line = (src: string): string[] => kinds(`flowchart TD\n${src}`).slice(2)

/** Every token follows the one before it, and its line and column say where it is. */
function covers(src: string, tokens: readonly Token[]): boolean {
  const starts = [0, ...[...src.matchAll(/\r\n?|\n/gu)].map((found) => found.index + found[0].length)]
  let at = 0
  for (const token of tokens) {
    if (token.text === '' || token.at !== at || src.slice(at, at + token.text.length) !== token.text) return false
    if (starts[token.line - 1]! + token.col !== at) return false
    at += token.text.length
  }
  return at === src.length
}

describe('the first line of a flowchart', () => {
  it('names the chart and the way it runs', () => {
    expect(kinds('flowchart LR')).toEqual(['keyword:flowchart', 'flow:LR'])
    expect(kinds('graph TD;')).toEqual(['keyword:graph', 'flow:TD', 'semi:;'])
    expect(kinds('flowchart-elk\nA')).toEqual(['keyword:flowchart-elk', 'name:A'])
    expect(kinds('graph')).toEqual(['keyword:graph'])
  })

  it('may be left out, and a step may be called Graph', () => {
    expect(kinds('A --> B')).toEqual(['name:A', 'arrow:-->', 'name:B'])
    expect(kinds('Graph[Draw it]')).toEqual(['name:Graph', 'open:[', 'words:Draw it', 'close:]'])
    expect(kinds('graph --> B')).toEqual(['name:graph', 'arrow:-->', 'name:B'])
  })

  it('comes after a fence, front matter and comments', () => {
    expect(kinds('```mermaid\n---\ntitle: x\n---\n%% why\ngraph LR\n```')).toEqual(['wrap:```mermaid', 'wrap:---', 'wrap:title: x', 'wrap:---', 'comment:%% why', 'keyword:graph', 'flow:LR', 'wrap:```'])
  })
})

describe('steps', () => {
  it('have names in any script, with a hyphen or a dot inside', () => {
    expect(line('A')).toEqual(['name:A'])
    expect(line('step-1')).toEqual(['name:step-1'])
    expect(line('v1.2')).toEqual(['name:v1.2'])
    expect(line('開始')).toEqual(['name:開始'])
    expect(line('चरण')).toEqual(['name:चरण'])
  })

  it('open and close with the brackets of their shape', () => {
    expect(line('A[box]')).toEqual(['name:A', 'open:[', 'words:box', 'close:]'])
    expect(line('A(round)')).toEqual(['name:A', 'open:(', 'words:round', 'close:)'])
    expect(line('A([pill])')).toEqual(['name:A', 'open:([', 'words:pill', 'close:])'])
    expect(line('A(((twice)))')).toEqual(['name:A', 'open:(((', 'words:twice', 'close:)))'])
    expect(line('A[/slant/]')).toEqual(['name:A', 'open:[/', 'words:slant', 'close:/]'])
    expect(line('A[/wide\\]')).toEqual(['name:A', 'open:[/', 'words:wide', 'close:\\]'])
    expect(line('A>flag]')).toEqual(['name:A', 'open:>', 'words:flag', 'close:]'])
    expect(line('A[]')).toEqual(['name:A', 'open:[', 'close:]'])
  })

  it('keep brackets, quotes, arrows and ; that are part of their words', () => {
    expect(line('A[Force (F)]')).toEqual(['name:A', 'open:[', 'words:Force (F)', 'close:]'])
    expect(line('A((Force (F)))')).toEqual(['name:A', 'open:((', 'words:Force (F)', 'close:))'])
    expect(line('A[todo [ ] it]')).toEqual(['name:A', 'open:[', 'words:todo [ ] it', 'close:]'])
    expect(line('A["x] --> y"]')).toEqual(['name:A', 'open:[', 'words:"x] --> y"', 'close:]'])
    expect(line('A[x -- y]')).toEqual(['name:A', 'open:[', 'words:x -- y', 'close:]'])
    expect(line('A[this; that]; B')).toEqual(['name:A', 'open:[', 'words:this; that', 'close:]', 'semi:;', 'name:B'])
  })

  it('that are not closed keep the rest of their line as words, and no more', () => {
    expect(line('A[open\nB')).toEqual(['name:A', 'open:[', 'words:open', 'name:B'])
    expect(line('A["open]\nB')).toEqual(['name:A', 'open:[', 'words:"open]', 'name:B'])
  })

  it('may be written the longer way, and carry a class', () => {
    expect(line('A@{ shape: diamond, label: "a } b" } --> B')).toEqual(['name:A', 'detail:@{ shape: diamond, label: "a } b" }', 'arrow:-->', 'name:B'])
    expect(line('A[x]:::warm')).toEqual(['name:A', 'open:[', 'words:x', 'close:]', 'class::::warm'])
  })
})

describe('links', () => {
  it('are one arrow, of every kind and length', () => {
    for (const arrow of ['-->', '---', '-.->', '-.-', '==>', '===', '---->', '-..->', '<-->', '<--', '--o', '--x', 'o--o', 'x--x', '->', '--', '~~~', '<==>', '<-.->'])
      expect(line(`A ${arrow} B`), arrow).toEqual(['name:A', `arrow:${arrow}`, 'name:B'])
  })

  it('need no spaces', () => {
    expect(line('A-->B')).toEqual(['name:A', 'arrow:-->', 'name:B'])
    expect(line('A[x]-->B')).toEqual(['name:A', 'open:[', 'words:x', 'close:]', 'arrow:-->', 'name:B'])
    expect(line('A-->ox')).toEqual(['name:A', 'arrow:-->', 'name:ox'])
    expect(line('A---ox')).toEqual(['name:A', 'arrow:---', 'name:ox'])
  })

  it('have words between bars or in the middle', () => {
    expect(line('A -->|yes| B')).toEqual(['name:A', 'arrow:-->', 'bar:|', 'label:yes', 'bar:|', 'name:B'])
    expect(line('A -->|"yes | no"| B')).toEqual(['name:A', 'arrow:-->', 'bar:|', 'label:"yes | no"', 'bar:|', 'name:B'])
    expect(line('A -- yes --> B')).toEqual(['name:A', 'arrow:--', 'label:yes', 'arrow:-->', 'name:B'])
    expect(line('A -. so .-> B')).toEqual(['name:A', 'arrow:-.', 'label:so', 'arrow:.->', 'name:B'])
    expect(line('A == so ==> B')).toEqual(['name:A', 'arrow:==', 'label:so', 'arrow:==>', 'name:B'])
    expect(line('A -- "x --> y" --> B')).toEqual(['name:A', 'arrow:--', 'label:"x --> y"', 'arrow:-->', 'name:B'])
  })

  it('end their words with the kind of line they began with', () => {
    expect(line('A -- B -. so .-> C')).toEqual(['name:A', 'arrow:--', 'name:B', 'arrow:-.', 'label:so', 'arrow:.->', 'name:C'])
  })

  it('leave a statement after ; to itself', () => {
    expect(line('A -- B; C --> D')).toEqual(['name:A', 'arrow:--', 'name:B', 'semi:;', 'name:C', 'arrow:-->', 'name:D'])
  })
})

describe('other lines', () => {
  it('are a keyword and what follows it, only where a statement begins', () => {
    expect(line('subgraph One [The one]')).toEqual(['keyword:subgraph', 'rest:One [The one]'])
    expect(line('end')).toEqual(['keyword:end'])
    expect(line('style A fill:#f96,stroke:#333')).toEqual(['keyword:style', 'rest:A fill:#f96,stroke:#333'])
    expect(line('click A "x; y"; B')).toEqual(['keyword:click', 'rest:A "x; y"', 'semi:;', 'name:B'])
    expect(line('ending --> style')).toEqual(['name:ending', 'arrow:-->', 'name:style'])
  })

  it('that no rule knows are shown as one piece', () => {
    expect(line('A ?! B')).toEqual(['name:A', 'bad:?!', 'name:B'])
    expect(line('A --> B %% note')).toEqual(['name:A', 'arrow:-->', 'name:B', 'bad:%% note'])
  })
})

describe('any text', () => {
  const piece = fc.constantFrom(...'ABox1-_.=<>|&;:%"\'`~()[]{}/\\@# \t\n'.split(''), '\r\n', '-->', '---', '-.', '.->', '==', ':::', '%%', '```', 'flowchart TD', 'subgraph', 'end', '開始', '🙂')

  it('is cut into tokens that put together again are the text, each where it says', () => {
    fc.assert(fc.property(fc.array(piece, { maxLength: 60 }).map((all) => all.join('')), (src) => covers(src, lexFlowchart(src))), { numRuns: 4000 })
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 60 }), (src) => covers(src, lexFlowchart(src))), { numRuns: 1000 })
  })

  it('costs what its length asks, however it is made', () => {
    // The quickest of three: a computer busy with other tests stops any one of them for a while.
    const timed = (src: string): number =>
      Math.min(
        ...[0, 0, 0].map(() => {
          const from = performance.now()
          lexFlowchart(src)
          return performance.now() - from
        }),
      )
    const parts = ['A -- ', 'A[(', 'A((x) ', 'A["', '-', '=', '<', 'A -- "', 'A( () & ', 'A[x & ', 'A@{', '|', 'A -. x == y -- ', '%%', '&', ';A--B', 'x.', ' ', 'o--', 'click A "', '[[[', 'A]']
    for (const part of parts) {
      const [fifth, full] = [20_000, 100_000].map((length) => part.repeat(Math.ceil(length / part.length))) as [string, string]
      timed(fifth)
      // Five times the length takes about five times as long; were what follows looked through again for each piece, it
      // would be twenty-five times.
      expect(timed(full) / Math.max(5, timed(fifth)), part).toBeLessThan(12)
      expect(covers(full, lexFlowchart(full)), part).toBe(true)
    }
  })
})
