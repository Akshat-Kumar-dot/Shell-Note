// The worker that makes what a note is kept as in a folder (the library's making.ts), off the screen's thread. It is
// told of the note by the page, answers with bytes, and reaches nothing else: no page, no storage, no command of the app.
import './plainChecks.js'
import { Maker, type ToMaker } from '@shellnote/library'

const maker = new Maker()
const port = globalThis as unknown as { onmessage: ((event: MessageEvent<ToMaker>) => void) | null; postMessage(answer: unknown, move: Transferable[]): void }
port.onmessage = ({ data }) =>
  void maker.take(data).then((answer) => {
    if (!answer) return
    const { made } = answer
    // The bytes go to the page rather than a copy of them.
    port.postMessage(answer, made instanceof Uint8Array && made.byteLength === made.buffer.byteLength ? [made.buffer as ArrayBuffer] : [])
  })
