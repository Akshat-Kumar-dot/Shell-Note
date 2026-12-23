// Find in the open note, as word processors have it: Ctrl+F opens a small bar at the note's top right, every place the
// words stand is lit, Enter goes to the next and Shift+Enter to the one before; Ctrl+H adds the line that replaces them,
// one at a time or all in one step of Undo. The words are looked for in the note itself (core's find.ts), so a page not
// drawn is searched too. Escape closes the bar and leaves the place found selected.
import { canReplace, findIn, readingOrder, replaceOps, type FindOptions, type FoundWords, type Id } from '@shellnote/core'
import { ArrowDown, ArrowUp, CaseSensitive, ChevronRight, WholeWord, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { deskOf } from '../desks.js'
import { editorOf, frameEditors } from '../frame/active.js'
import type { EditorStore } from '../store.js'
import { finding, type Finding } from './finding.js'
import { bring, leaveAt, light, rangesOf } from './lit.js'

/** What was looked for last, and how, kept while the app is open. */
const last: { words: string; put: string } & FindOptions = { words: '', put: '' }
/** Words selected in the note are looked for when they are at most this many letters, on one line. */
const MOST_SELECTED = 100

/** The bar over a note, while it is asked for there. */
export function Find({ store, editable }: { store: EditorStore; editable: boolean }) {
  const asked = useSyncExternalStore(finding.subscribe, finding.snapshot)
  return asked?.store === store ? <FindBar store={store} asked={asked} editable={editable} /> : null
}

function selectedWords(store: EditorStore): string | undefined {
  const selection = getSelection()
  // A double-click takes the space after a word along, on Windows.
  const words = selection?.toString().trim() ?? ''
  const inside = selection?.anchorNode && deskOf(store)?.contains(selection.anchorNode)
  return inside && words !== '' && words.length <= MOST_SELECTED && !/[\r\n]/u.test(words) ? words : undefined
}

/** The first place at or after where the person was: the caret, or what is chosen; the first of all with neither. */
function firstFrom(store: EditorStore, found: readonly FoundWords[], from: Place | undefined): number {
  if (!from || found.length === 0) return 0
  if (found[0]!.block === from.block && found[0]!.start >= from.start) return 0
  const order = new Map<Id, number>()
  let n = 0
  for (const { block } of readingOrder(store.doc)) order.set(block.id, n++)
  const start = order.get(from.block)
  if (start === undefined) return 0
  const at = found.findIndex((one) => {
    const here = order.get(one.block) ?? 0
    return here > start || (here === start && (one.part.in !== 'md' || one.start >= from.start))
  })
  return Math.max(0, at)
}
interface Place {
  block: Id
  start: number
}

const samePart = (a: FoundWords, b: FoundWords): boolean => a.block === b.block && JSON.stringify(a.part) === JSON.stringify(b.part)

function FindBar({ store, asked, editable }: { store: EditorStore; asked: Finding; editable: boolean }) {
  const doc = useSyncExternalStore(store.subscribe, store.snapshot)
  const [words, setWords] = useState(last.words)
  const [put, setPut] = useState(last.put)
  const [options, setOptions] = useState<FindOptions>({ matchCase: last.matchCase === true, whole: last.whole === true })
  const [replacing, setReplacing] = useState(asked.replace)
  /** The place the bar is at, by its number; `said`, what replacing did. */
  const [at, setAt] = useState(0)
  const [said, setSaid] = useState<string>()
  const box = useRef<HTMLInputElement>(null)
  const from = useRef<Place>(undefined)
  const found = useMemo(() => findIn(doc, words, options), [doc, words, options])
  const now = found.length === 0 ? 0 : Math.min(at, found.length - 1)

  useEffect(() => {
    Object.assign(last, { words, put }, options)
  }, [words, put, options])

  // Asked for, or asked again: the words selected in the note, or given, into the box, and the caret with them.
  const looked = useRef({ words, options })
  looked.current = { words, options }
  useLayoutEffect(() => {
    const { selection } = store
    const range = selection.range ?? selection.words?.[0]
    const block = range?.block ?? selection.blocks[0]
    if (block !== undefined) from.current = { block, start: range?.start ?? 0 }
    const start = asked.words ?? selectedWords(store)
    if (start !== undefined) {
      setWords(start)
      looked.current = { ...looked.current, words: start }
    }
    if (asked.replace) setReplacing(true)
    setSaid(undefined)
    setAt(firstFrom(store, findIn(store.doc, looked.current.words, looked.current.options), from.current))
    toBring.current = 2
    box.current?.focus()
    toSelect.current = true
  }, [asked, store])
  // The box's words are selected as soon as they are in it, before another key can be typed.
  const toSelect = useRef(false)
  useLayoutEffect(() => {
    if (!toSelect.current || box.current?.value !== looked.current.words) return
    toSelect.current = false
    box.current.select()
  })

  // Lit again whenever the words, the note or what of it is drawn changes; the place the bar is at is brought into sight
  // once for each move, or twice where the first had to draw it.
  const toBring = useRef(0)
  const shown = useRef<Map<number, Range>>(new Map())
  const draw = useRef<() => void>(() => undefined)
  draw.current = () => {
    shown.current = rangesOf(store, found, words, options)
    light(shown.current, now)
    const place = found[now]
    if (toBring.current > 0 && place) toBring.current = bring(store, place, shown.current.get(now)) ? 0 : toBring.current - 1
  }
  useEffect(() => draw.current())
  useEffect(() => {
    const desk = deskOf(store)
    let frame = 0
    const again = (): void => {
      frame ||= requestAnimationFrame(() => {
        frame = 0
        draw.current()
      })
    }
    const seen = new MutationObserver(again)
    if (desk) seen.observe(desk, { subtree: true, childList: true, characterData: true })
    return () => {
      seen.disconnect()
      cancelAnimationFrame(frame)
      light()
    }
  }, [store])

  const look = (next: string, how: FindOptions = options): void => {
    setWords(next)
    setOptions(how)
    setSaid(undefined)
    setAt(firstFrom(store, findIn(store.doc, next, how), from.current))
    toBring.current = 2
  }
  const go = useCallback(
    (by: 1 | -1): void => {
      if (found.length === 0) return
      const next = (now + by + found.length) % found.length
      setSaid(undefined)
      setAt(next)
      // What is looked for next goes on from here.
      from.current = { block: found[next]!.block, start: found[next]!.start }
      toBring.current = 2
    },
    [found, now],
  )
  const close = (): void => {
    const place = found[now]
    // A card's words are drawn plainly until someone types in it: by its editor now, they are looked for there again.
    const block = place && store.doc.block.get(place.block)
    if (editable && doc.canvas && block && 'parent' in block && !frameEditors.has(block.parent) && editorOf(store, block.parent)) shown.current = rangesOf(store, found, words, options)
    finding.set(undefined)
    if (editable && place) leaveAt(store, place, shown.current.get(now))
  }
  const replaceOne = (): void => {
    const place = found[now]
    if (!place || !editable) return
    const ops = replaceOps(store.doc, [place], put)
    if (ops.length > 0) store.apply(ops, { origin: 'find' })
    // On to the next one after the words put in, which may hold what is looked for themselves.
    const left = findIn(store.doc, words, options)
    const next = left.findIndex((one, i) => i >= now && !(samePart(one, place) && one.start < place.start + put.length))
    setAt(next === -1 ? 0 : next)
    setSaid(undefined)
    toBring.current = 2
  }
  const replaceAll = (): void => {
    if (found.length === 0 || !editable) return
    const ops = replaceOps(store.doc, found, put)
    // A card's title is its note's own, and stays.
    const done = found.filter((place) => canReplace(store.doc, place)).length
    if (ops.length > 0) store.apply(ops, { origin: 'find' })
    setAt(0)
    setSaid(`${done} replaced`)
  }

  // F3 goes on with the keys in the note too, as elsewhere on Windows.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'F3' || event.ctrlKey || event.altKey || event.metaKey) return
      event.preventDefault()
      go(event.shiftKey ? -1 : 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go])

  const onKey = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      if (event.target === box.current) go(event.shiftKey ? -1 : 1)
      else replaceOne()
    }
  }
  const none = found.length === 0
  return (
    <div className="nw-find" role="search" aria-label="Find in this note" onKeyDown={onKey}>
      <div className="nw-find-line">
        {editable ? (
          <button type="button" className="sh-b" aria-label="Replace" title="Replace (Ctrl+H)" aria-expanded={replacing} onClick={() => setReplacing(!replacing)}>
            <ChevronRight size={16} aria-hidden />
          </button>
        ) : null}
        <input ref={box} type="text" aria-label="Find" placeholder="Find" value={words} spellCheck={false} autoComplete="off" onChange={(event) => look(event.target.value)} />
        <span className="nw-find-count" role="status" data-none={none && words !== '' ? '' : undefined}>
          {said ?? (words === '' ? '' : none ? 'None' : `${now + 1} of ${found.length}`)}
        </span>
        <button type="button" className="sh-b" aria-label="Match case" title="Match case" aria-pressed={options.matchCase === true} onClick={() => look(words, { ...options, matchCase: !options.matchCase })}>
          <CaseSensitive size={17} aria-hidden />
        </button>
        <button type="button" className="sh-b" aria-label="Whole words" title="Whole words" aria-pressed={options.whole === true} onClick={() => look(words, { ...options, whole: !options.whole })}>
          <WholeWord size={17} aria-hidden />
        </button>
        <button type="button" className="sh-b" aria-label="Previous" title="Previous (Shift+Enter)" disabled={none} onClick={() => go(-1)}>
          <ArrowUp size={16} aria-hidden />
        </button>
        <button type="button" className="sh-b" aria-label="Next" title="Next (Enter)" disabled={none} onClick={() => go(1)}>
          <ArrowDown size={16} aria-hidden />
        </button>
        <button type="button" className="sh-b" aria-label="Close" title="Close (Esc)" onClick={close}>
          <X size={16} aria-hidden />
        </button>
      </div>
      {replacing && editable ? (
        <div className="nw-find-line">
          <input type="text" aria-label="Replace with" placeholder="Replace with" value={put} spellCheck={false} autoComplete="off" onChange={(event) => setPut(event.target.value)} />
          <button type="button" className="sh-b sh-word" disabled={none} title="Replace this one (Enter)" onClick={replaceOne}>
            Replace
          </button>
          <button type="button" className="sh-b sh-word" disabled={none} title="Replace every one, as one step of Undo" onClick={replaceAll}>
            All
          </button>
        </div>
      ) : null}
    </div>
  )
}
