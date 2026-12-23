// What a note needs before it is drawn as it prints: its diagrams drawn and its type loaded (drawnFirst), its pictures
// shown (pictures), and, for a note that is one long page, its texts drawn as they will print, out of sight, and
// measured (measurePrinted). Its pages are worked out from those lines (core's pages/cut.ts) when it prints, and when it
// is made pages from the Page menu, so the pages it is made are the pages it prints.
import type { Doc, Id, SizedPage } from '@shellnote/core'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { DrawnDiagrams, FrameView, type AssetUrls } from './blocks.js'
import { drawDiagram } from './diagram.js'
import { drawnText, type DrawnText } from './drawnLines.js'
import { mm } from './geometry.js'

/** How long the diagrams may take to draw before the pages are drawn without the ones not drawn yet. */
const DIAGRAMS_WAIT = 8000

/** How long the pictures may take to show before the pages are drawn without them: none holds the printing. */
const PICTURES_WAIT = 5000

/** The diagrams of a note, and of those its cards show, drawn, by their source (null for one that cannot be drawn), once the type has loaded too. */
export async function drawnFirst(...docs: readonly Doc[]): Promise<ReadonlyMap<string, string | null>> {
  const drawn = new Map<string, string | null>()
  const sources = new Set<string>()
  for (const doc of docs) for (const block of doc.block.list()) if (block.type === 'diagram') sources.add(block.src)
  const all = Promise.all([
    document.fonts.ready,
    ...[...sources].map((src) =>
      drawDiagram(src).then(
        (svg) => void drawn.set(src, svg),
        () => void drawn.set(src, null),
      ),
    ),
  ])
  await Promise.race([all, new Promise((done) => setTimeout(done, DIAGRAMS_WAIT))])
  return new Map(drawn)
}

/** Once every picture in `root` is shown, or could not be; at most a few seconds, so that none holds the printing. */
export function pictures(root: HTMLElement): Promise<void> {
  const shown = Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined))).then(() => undefined)
  return Promise.race([shown, new Promise<void>((done) => setTimeout(done, PICTURES_WAIT))])
}

/**
 * A long note's texts drawn as they will print, on a page of its paper's width out of sight, their pictures shown, and
 * measured: each text's lines and blocks, by its id. `diagrams`: the note's diagrams drawn already; drawn here if not.
 */
export async function measurePrinted(doc: Doc, long: SizedPage, assets: AssetUrls, diagrams?: ReadonlyMap<string, string | null>): Promise<Map<Id, DrawnText>> {
  // Awaited even when drawn already: the texts are drawn below at once, which React can do only outside its own work,
  // and a print's pages are measured from an effect.
  const drawn = await (diagrams ? Promise.resolve(diagrams) : drawnFirst(doc))
  const host = document.createElement('div')
  host.className = 'nw-print-measure'
  host.setAttribute('aria-hidden', 'true')
  document.body.append(host)
  const root = createRoot(host)
  try {
    flushSync(() =>
      root.render(
        <DrawnDiagrams.Provider value={drawn}>
          <div className="nw-page" style={{ width: mm(long.w), height: mm(long.h) }}>
            {long.free.map((id) => {
              const block = doc.block.get(id)
              return block?.type === 'frame' ? <FrameView key={id} frame={block} doc={doc} assets={assets} /> : null
            })}
          </div>
        </DrawnDiagrams.Provider>,
      ),
    )
    await pictures(host)
    const texts = new Map<Id, DrawnText>()
    for (const frame of host.querySelectorAll<HTMLElement>('.nw-frame[data-id]')) texts.set(frame.dataset.id!, drawnText(frame))
    return texts
  } finally {
    root.unmount()
    host.remove()
  }
}
