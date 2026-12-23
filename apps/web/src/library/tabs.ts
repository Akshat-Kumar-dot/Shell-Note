// Tabs of ShellNote in the same browser tell each other which notes they
// edit (two, side by side), over a BroadcastChannel, so two tabs never write the same note
// without knowing. A tab that opens a note
// another tab edits shows it read-only and says so; "Edit here" asks the
// other tab to save and step back. Home pages hear when notes change, and
// refresh.

/** What tabs say to each other. */
export type TabMessage =
  | { t: 'who'; from: string }
  | { t: 'editing'; from: string; note: string }
  | { t: 'closed'; from: string; note: string }
  | { t: 'take'; from: string; note: string }
  | { t: 'released'; from: string; note: string }
  | { t: 'saved'; from: string; note: string }
  | { t: 'library'; from: string }

const CHANNEL = 'shellnote'

export class Tabs {
  /** This tab's own name, random for each page load. */
  readonly id = Math.random().toString(36).slice(2, 10)
  readonly #channel: BroadcastChannel | undefined
  /** The notes this tab edits: one, or two side by side. */
  readonly #editing = new Set<string>()
  /** The notes each other tab edits, by tab. */
  readonly #others = new Map<string, Set<string>>()
  readonly #listeners = new Set<(message: TabMessage) => void>()
  readonly #kept = new Set<(note: string | undefined) => void>()
  /** The other tabs have been asked once and had their moment to answer: from then on each says what it edits as it does. */
  #asked = false

  constructor() {
    if (typeof BroadcastChannel === 'undefined') return
    this.#channel = new BroadcastChannel(CHANNEL)
    this.#channel.onmessage = (event: MessageEvent<TabMessage>) => this.#receive(event.data)
    void this.survey(150).then(() => {
      this.#asked = true
    })
  }

  /** No other tab edits this note, as far as they have said: false too until they have been asked. */
  free(note: string): boolean {
    return this.#asked && !this.editedElsewhere().has(note)
  }

  /** The notes other tabs edit now. */
  editedElsewhere(): Set<string> {
    return new Set([...this.#others.values()].flatMap((notes) => [...notes]))
  }

  /** Ask the other tabs which notes they edit, and wait a moment for them to answer. */
  async survey(wait = 200): Promise<Set<string>> {
    this.#post({ t: 'who', from: this.id })
    await new Promise((done) => setTimeout(done, wait))
    return this.editedElsewhere()
  }

  /** Tell the others this tab edits a note now, or (`on` false) no longer. */
  editing(note: string, on = true): void {
    if (on) {
      this.#editing.add(note)
      this.#post({ t: 'editing', from: this.id, note })
    } else if (this.#editing.delete(note)) this.#post({ t: 'closed', from: this.id, note })
  }

  /** Ask the tab that edits a note to save it and step back, so this one can edit it. */
  take(note: string): void {
    this.#post({ t: 'take', from: this.id, note })
  }

  /** Tell the others this tab has saved a note and stepped back from it. */
  released(note: string): void {
    this.#editing.delete(note)
    this.#post({ t: 'released', from: this.id, note })
  }

  /** Tell the others a note was just saved, so a tab showing it read-only can show the new version; and this tab's own screens that show it on a card. */
  saved(note: string): void {
    this.kept(note)
    this.#post({ t: 'saved', from: this.id, note })
  }

  /** Tell the others something in the library changed: a new, moved, renamed or deleted item. */
  libraryChanged(): void {
    this.kept(undefined)
    this.#post({ t: 'library', from: this.id })
  }

  /**
   * Tell this tab's own screens what a tab would: for a change that came from outside the app altogether, such as
   * another device writing into the library's folder.
   */
  told(message: TabMessage): void {
    for (const listener of [...this.#listeners]) listener(message)
  }

  /** Listen to what the other tabs say. Returns the function that stops listening. */
  subscribe(listener: (message: TabMessage) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** A note in the library is new: kept by this tab, or changed from outside the app; undefined when it is not known which. */
  kept(note: string | undefined): void {
    for (const listener of [...this.#kept]) listener(note)
  }

  /** Listen to the notes kept anew, but by other tabs, which say so themselves (subscribe). Returns the function that stops listening. */
  onKept(listener: (note: string | undefined) => void): () => void {
    this.#kept.add(listener)
    return () => this.#kept.delete(listener)
  }

  #post(message: TabMessage): void {
    try {
      this.#channel?.postMessage(message)
    } catch {
      // The channel was closed with the page.
    }
  }

  #receive(message: TabMessage): void {
    if (!message || typeof message !== 'object' || message.from === this.id) return
    switch (message.t) {
      case 'who':
        for (const note of this.#editing) this.#post({ t: 'editing', from: this.id, note })
        break
      case 'editing':
      case 'take': {
        const notes = this.#others.get(message.from) ?? new Set<string>()
        this.#others.set(message.from, notes.add(message.note))
        break
      }
      case 'closed':
      case 'released': {
        const notes = this.#others.get(message.from)
        notes?.delete(message.note)
        if (notes?.size === 0) this.#others.delete(message.from)
        break
      }
    }
    for (const listener of [...this.#listeners]) listener(message)
  }
}
