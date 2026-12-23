// The library's notes, as a line names one to put on a canvas (board.note): by its id, or by its title. Never a guess:
// two of one title are offered with their folders, and a title that fits none says which come closest.
import { quoted } from './picture.js'

/** A note of the library, as it can be named. */
export interface NoteSource {
  id: string
  title: string
  /** The folder it lies in, in words, for two of one title; left out at the top of the library. */
  folder?: string
}

export type NoteFound = { ok: true; note: NoteSource } | { ok: false; why: string }

const plain = (text: string): string => text.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
const offer = (note: NoteSource): string => `${quoted(note.title)} (${note.id}${note.folder === undefined ? '' : `, in ${note.folder}`})`

/** The note a line names: its id, its title whole, or the start of one title alone. */
export function noteFrom(written: string, notes: readonly NoteSource[]): NoteFound {
  const byId = notes.find((note) => note.id === written.trim())
  if (byId) return { ok: true, note: byId }
  const wanted = plain(written)
  const whole = notes.filter((note) => plain(note.title) === wanted)
  const fits = whole.length > 0 ? whole : wanted.length >= 3 ? notes.filter((note) => plain(note.title).startsWith(wanted)) : []
  if (fits.length === 1) return { ok: true, note: fits[0]! }
  if (fits.length > 1) return { ok: false, why: `${fits.length} notes fit "${written}": ${fits.slice(0, 6).map(offer).join('; ')}. Name one by its id.` }
  const words = wanted.split(' ').filter((word) => word.length >= 3)
  const close = notes.filter((note) => words.some((word) => plain(note.title).includes(word))).slice(0, 4)
  return { ok: false, why: `No note of the library is called "${written}".${close.length > 0 ? ` The closest: ${close.map(offer).join('; ')}.` : ''}` }
}
