// The top of the column beside the rail, level with the tabs: the app's name, in words while the column shows (hidden,
// the rail's mark stands for it), and at its far side the button that hides the column.
import type { ReactNode } from 'react'

export function ColumnTop({ at, children }: { at: 'left' | 'right'; children?: ReactNode }) {
  return (
    <div className="tree-top" data-tauri-drag-region>
      {at === 'right' ? children : null}
      <b className="tree-brand" data-tauri-drag-region>
        Shell Note
      </b>
      {at === 'right' ? null : children}
    </div>
  )
}
