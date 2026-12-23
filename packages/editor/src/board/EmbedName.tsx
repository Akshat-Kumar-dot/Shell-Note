// A card that shows a note or a file, by its name alone: a file the app cannot show, one drawn too small to read, and
// either in print and in a card that shows another canvas. A file says its size too.
import type { Doc, FreeBlock } from '@shellnote/core'
import { File, FileText } from 'lucide-react'

type EmbedBlock = Extract<FreeBlock, { type: 'embed' }>

/** A file's size, as people say it: 340 bytes, 24 KB, 3.1 MB. */
export function sizeWords(bytes: number): string {
  if (bytes < 1000) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`
  const [size, unit] = bytes < 999_500 ? [bytes / 1000, 'KB'] : [bytes / 1_000_000, 'MB']
  return `${size < 9.95 ? size.toFixed(1).replace(/\.0$/u, '') : Math.round(size)} ${unit}`
}

export function EmbedName({ block, doc, says }: { block: EmbedBlock; doc: Doc; says?: string | undefined }) {
  const file = block.asset === undefined ? undefined : doc.asset[block.asset]
  const Icon = block.note === undefined ? File : FileText
  const under = says ?? (file ? sizeWords(file.bytes) : undefined)
  return (
    <div className="nw-embed-only">
      <Icon className="nw-embed-icon" strokeWidth={1.5} aria-hidden />
      <span className="nw-embed-words">
        <span className="nw-embed-title">{block.name === '' ? (block.note === undefined ? 'A file' : 'Untitled') : block.name}</span>
        {under === undefined ? null : <span className="nw-embed-under">{under}</span>}
      </span>
    </div>
  )
}
