// What the letters just typed ask to become: Markdown's signs round some words, and quotes, dashes and dots typed plain.
// Worked out from the text before the caret alone.

/** The words between two signs, to be given these marks and lose the signs; or some letters, to become others. */
export type TypedChange = { from: number; to: number; sign: number; marks: readonly string[] } | { from: number; to: number; text: string }

/** Double quotes and single ones, each opening and closing. */
export type Quotes = readonly [open: string, close: string, inOpen: string, inClose: string]

const APOSTROPHE = '\u2019'
const ENGLISH: Quotes = ['\u201c', '\u201d', '\u2018', '\u2019']
const GERMAN: Quotes = ['\u201e', '\u201c', '\u201a', '\u2018']
const POLISH: Quotes = ['\u201e', '\u201d', '\u201a', '\u2019']
const SWEDISH: Quotes = ['\u201d', '\u201d', '\u2019', '\u2019']
const RUSSIAN: Quotes = ['\u00ab', '\u00bb', '\u201e', '\u201c']
/** French sets its quotes off with a space that never ends a line. */
const FRENCH: Quotes = ['\u00ab\u00a0', '\u00a0\u00bb', '\u2018', '\u2019']

/** The quotes of a language as word processors type them, by its code; the English ones for any not named. */
const BY_LANGUAGE: Readonly<Record<string, Quotes>> = {
  de: GERMAN, cs: GERMAN, sk: GERMAN, sl: GERMAN, bg: GERMAN, is: GERMAN, lt: GERMAN, ka: GERMAN,
  pl: POLISH, ro: POLISH, hu: POLISH, hr: POLISH, sr: POLISH, bs: POLISH,
  sv: SWEDISH, fi: SWEDISH, he: SWEDISH,
  ru: RUSSIAN, uk: RUSSIAN, be: RUSSIAN, no: RUSSIAN, nb: RUSSIAN, nn: RUSSIAN, el: RUSSIAN,
  fr: FRENCH,
}

export const quotesFor = (language: string): Quotes => BY_LANGUAGE[language.toLowerCase().split('-')[0] ?? ''] ?? ENGLISH

/** Markdown's signs, the longer first, and the marks they stand for. */
const SIGNS: readonly (readonly [sign: string, marks: readonly string[]])[] = [
  ['***', ['bold', 'italic']],
  ['**', ['bold']],
  ['__', ['bold']],
  ['*', ['italic']],
  ['_', ['italic']],
  ['~~', ['strike']],
  ['==', ['highlight']],
  ['`', ['code']],
]

/** What may stand before an opening sign or quote: a space, a bracket, a dash, another opening quote. */
const OPENS_AFTER = /[\s([{<\-/|\u2013\u2014\u2018\u201a\u201c\u201e\u00ab]/u
const LETTER = /[\p{L}\p{N}]/u

function marked(text: string): TypedChange | undefined {
  for (const [sign, marks] of SIGNS) {
    if (!text.endsWith(sign)) continue
    const one = sign[0]!
    const end = text.length - sign.length
    // The words hold no sign of the kind: back to the nearest one.
    const inner = text.lastIndexOf(one, end - 1) + 1
    const from = inner - sign.length
    if (inner === 0 || inner >= end || from < 0 || text.slice(from, inner) !== sign || text[from - 1] === one) continue
    if (/^\s|\s$/u.test(text.slice(inner, end))) continue
    // `snake_case_name` and 2*3*4 stay as they are; code may begin after a letter.
    if (sign !== '`' && from > 0 && !OPENS_AFTER.test(text[from - 1]!)) continue
    return { from, to: text.length, sign: sign.length, marks }
  }
  return undefined
}

const count = (text: string, sign: string): number => text.split(sign).length - 1

/** Whether a quote opened before is still open. */
const isOpen = (text: string, open: string, close: string): boolean => (open === close ? count(text, open) % 2 === 1 : text.lastIndexOf(open) > text.lastIndexOf(close))

function printed(text: string, quotes: Quotes): TypedChange | undefined {
  const last = text.at(-1)
  const at = text.length - 1
  const before = text.slice(0, at)
  const [open, close, inOpen, inClose] = quotes
  if (last === '"') {
    if (before === '' || OPENS_AFTER.test(before.at(-1)!)) return { from: at, to: text.length, text: open }
    // After a number with no quote open, inches or seconds.
    if (/\d$/u.test(before) && !isOpen(before, open, close)) return undefined
    return { from: at, to: text.length, text: close }
  }
  if (last === "'") {
    if (before === '' || OPENS_AFTER.test(before.at(-1)!)) return { from: at, to: text.length, text: inOpen }
    const inside = inOpen !== inClose && isOpen(before, inOpen, inClose)
    if (/\d$/u.test(before) && !inside) return undefined
    return { from: at, to: text.length, text: inside ? inClose : APOSTROPHE }
  }
  if (last === '.') return /(?:^|[^.\u2026])\.\.\.$/u.test(text) ? { from: text.length - 3, to: text.length, text: '\u2026' } : undefined
  // Hyphens become a dash once the word after them begins, so that `--help` stays as it is.
  const joined = /([^\s-])--([^\s-])$/u.exec(text)
  if (joined && (LETTER.test(last!) || OPENS_AFTER.test(last!)) && !/[<!]/u.test(joined[1]!)) {
    return { from: text.length - 3, to: text.length - 1, text: /\d/u.test(joined[1]!) && /\d/u.test(last!) ? '\u2013' : '\u2014' }
  }
  if (/[^\s-] -- [^\s-]$/u.test(text)) return { from: text.length - 4, to: text.length - 2, text: '\u2013' }
  return undefined
}

/** Whether what is being typed is an address or code not closed yet, where every sign means itself. */
function isLiteral(text: string): boolean {
  if (count(text, '`') % 2 === 1) return true
  const word = text.slice(text.search(/\S+$/u))
  return /:\/\/|^www\./iu.test(word) || word.includes('\\')
}

/** The change the letters before the caret ask for, `text` ending with the one just typed; none for most. */
export function typedChange(text: string, { smart, quotes }: { smart: boolean; quotes: Quotes }): TypedChange | undefined {
  return marked(text) ?? (smart && !isLiteral(text) ? printed(text, quotes) : undefined)
}
