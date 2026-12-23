// A note kept in a folder is fingerprinted, copied and zipped whole each time it is kept: a second for one of 50,000
// blocks. Here that is done in a worker (worker.ts), so the screen goes on answering; where no worker starts, or it
// stops, the page does it as before (the library's making.ts).
import { MadeElsewhere, madeHere, type FromMaker, type Making } from '@shellnote/library'

/** Made in a worker, started when the first note is kept. */
export function madeInWorker(): Making {
  let making: Making | undefined
  const start = (): Making => {
    if (typeof Worker === 'undefined') return madeHere
    try {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      const elsewhere = new MadeElsewhere({ post: (message) => worker.postMessage(message) })
      const stop = (): void => {
        elsewhere.broke()
        worker.terminate()
      }
      worker.onmessage = ({ data }: MessageEvent<FromMaker>) => elsewhere.answered(data)
      worker.onmessageerror = stop
      worker.onerror = (event) => {
        console.warn('shellnote: notes are made into files on the page from now on', event.message ?? '')
        stop()
      }
      return elsewhere
    } catch {
      return madeHere
    }
  }
  const its = (): Making => (making ??= start())
  return { fingerprint: (doc) => its().fingerprint(doc), copy: (doc) => its().copy(doc), file: (doc, assets, lineage) => its().file(doc, assets, lineage) }
}
