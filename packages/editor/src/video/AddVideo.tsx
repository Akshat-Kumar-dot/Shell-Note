// Adding a video to the note: a YouTube link pasted, or a video file of the person's own. The same box and button in
// the Video button's menu and in the panel itself while no video is shown.
import { idTaken, newId, type Op } from '@shellnote/core'
import { useRef, useState } from 'react'
import { VIDEO_TYPES } from '../assets.js'
import { commands, NOT_YOUTUBE } from '../commands/index.js'
import type { EditorStore } from '../store.js'
import { videoShown } from './state.js'
import { youTubeId } from './youtube.js'

export interface Adding {
  link: string
  setLink: (link: string) => void
  problem: string | undefined
  setProblem: (problem: string | undefined) => void
  /** A file is being added. */
  busy: boolean
  addLink: () => void
  addFile: (file: File, show?: boolean) => Promise<void>
}

/** What is typed, what went wrong and the two ways to add; `done` once a video is in the note. */
export function useAddVideo(store: EditorStore, done?: () => void): Adding {
  const [link, setLink] = useState('')
  const [problem, setProblem] = useState<string>()
  const [busy, setBusy] = useState(false)

  /** A YouTube link (video.add): an empty box or another link says so here. */
  const addLink = (): void => {
    if (!youTubeId(link)) {
      setProblem(NOT_YOUTUBE)
      return
    }
    try {
      commands.do('video.add', { link })
    } catch (error) {
      setProblem(error instanceof Error ? error.message : NOT_YOUTUBE)
      return
    }
    setLink('')
    setProblem(undefined)
    done?.()
  }

  /** A video file into the note; shown in the panel unless it is a recording just made, which leaves the panel be. */
  const addFile = async (file: File, show = true): Promise<void> => {
    setBusy(true)
    try {
      const added = await store.assets.addVideo(file)
      const id = newId((candidate) => idTaken(store.doc, candidate))
      const ops: Op[] = []
      if (!store.doc.asset[added.hash]) ops.push({ op: 'asset', hash: added.hash, meta: added.meta })
      ops.push({ op: 'update', id: store.doc.id, set: { media: [...(store.doc.media ?? []), { id, kind: 'file', asset: added.hash, name: file.name }] } })
      store.apply(ops, { origin: 'toolbar' })
      if (show) videoShown.set(id)
      setProblem(undefined)
      done?.()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'This video could not be added.')
    } finally {
      setBusy(false)
    }
  }

  return { link, setLink, problem, setProblem, busy, addLink, addFile }
}

/** The box for a link, and the button for a file. */
export function AddVideo({ adding }: { adding: Adding }) {
  const picker = useRef<HTMLInputElement>(null)
  return (
    <>
      <form
        className="nw-video-link"
        onSubmit={(event) => {
          event.preventDefault()
          adding.addLink()
        }}
      >
        <input aria-label="YouTube link" data-command="video.add" placeholder="Paste a YouTube link" value={adding.link} onChange={(event) => adding.setLink(event.target.value)} />
        <button type="submit" className="nw-video-add" data-command="video.add">
          Add
        </button>
      </form>
      <button type="button" className="nw-video-add" disabled={adding.busy} onClick={() => picker.current?.click()}>
        {adding.busy ? 'Adding…' : 'Add a video file (MP4, WebM)'}
      </button>
      <input
        ref={picker}
        type="file"
        accept={VIDEO_TYPES.join(',')}
        aria-label="Video file"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void adding.addFile(file)
        }}
      />
    </>
  )
}

/** What went wrong, said where the video was being added. */
export function AddVideoProblem({ adding }: { adding: Adding }) {
  return adding.problem ? (
    <p className="nw-video-problem" role="alert">
      {adding.problem}
    </p>
  ) : null
}
