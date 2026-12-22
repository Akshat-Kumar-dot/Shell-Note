// What the letters just typed become: worked out from the text before the caret.
import { describe, expect, it } from 'vitest'
import { quotesFor, typedChange, type Quotes } from '../src/frame/typed.js'

/** Some letters typed one after another, as the editor does it: each is put in, and what it asks for is done. */
function type(letters: string, { smart = true, quotes = quotesFor('en-GB') }: { smart?: boolean; quotes?: Quotes } = {}): string {
  let text = ''
  for (const letter of letters) {
    text += letter
    for (let turn = 0; turn < 3; turn++) {
      const change = typedChange(text, { smart, quotes })
      if (!change) break
      if ('marks' in change) {
        const words = text.slice(change.from + change.sign, change.to - change.sign)
        text = `${text.slice(0, change.from)}<${change.marks.join(' ')}:${words}>`
        break
      }
      text = text.slice(0, change.from) + change.text + text.slice(change.to)
    }
  }
  return text
}

describe('Markdown typed inside a line', () => {
  it.each([
    ['**done** now', '<bold:done> now'],
    ['__done__', '<bold:done>'],
    ['so *very* small', 'so <italic:very> small'],
    ['_very_', '<italic:very>'],
    ['***both***', '<bold italic:both>'],
    ['~~old~~ new', '<strike:old> new'],
    ['==lit==', '<highlight:lit>'],
    ['run `pnpm test` first', 'run <code:pnpm test> first'],
    ['(**in brackets**)', '(<bold:in brackets>)'],
    ['three **words of it** here', 'three <bold:words of it> here'],
  ])('%s', (typed, shown) => {
    expect(type(typed, { smart: false })).toBe(shown)
  })

  it.each(['2 * 3 * 4', '2*3*4', 'snake_case_name', 'a ** b ** c', '****', '====', '`` ``', '** done **', 'a == b == c', '* '])('leaves %s as it is', (typed) => {
    expect(type(typed, { smart: false })).toBe(typed)
  })
})

describe('smart punctuation', () => {
  it.each([
    ['"Yes," she said.', '“Yes,” she said.'],
    ["don't", 'don’t'],
    ["'one' and 'two'", '‘one’ and ‘two’'],
    ['("so")', '(“so”)'],
    ['wait...', 'wait…'],
    ['word--word', 'word—word'],
    ['word -- word', 'word – word'],
    ['pages 10--12', 'pages 10–12'],
    ['he said--"yes"', 'he said—“yes”'],
    ['"in 1990"', '“in 1990”'],
  ])('%s', (typed, shown) => {
    expect(type(typed)).toBe(shown)
  })

  it.each(['run --help', '---', 'a 5" pipe', "6' tall", '....', 'https://x.org/a--b', 'C:\\old--name', '`say "hi"', '<!--note'])('leaves %s as it is', (typed) => {
    expect(type(typed)).toBe(typed === '....' ? '….' : typed)
  })

  it('types the quotes of the language', () => {
    expect(type('"ja"', { quotes: quotesFor('de-DE') })).toBe('„ja“')
    expect(type("'ja' geht's", { quotes: quotesFor('de') })).toBe('‚ja‘ geht’s')
    expect(type('"oui"', { quotes: quotesFor('fr-FR') })).toBe('«\u00a0oui\u00a0»')
    expect(type("l'eau", { quotes: quotesFor('fr') })).toBe('l’eau')
    expect(type('"ja"', { quotes: quotesFor('sv') })).toBe('”ja”')
    expect(quotesFor('xx')).toEqual(quotesFor('en'))
  })

  it('leaves them plain when switched off', () => {
    expect(type(`"don't" -- wait... a--b`, { smart: false })).toBe(`"don't" -- wait... a--b`)
  })
})
