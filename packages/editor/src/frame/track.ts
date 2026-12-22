/** Follow a pointer pressed on a handle until it is let go (done) or the press is taken away (not done). */
export function track(handle: HTMLElement, down: PointerEvent, move: (event: PointerEvent) => void, end: (done: boolean) => void): void {
  handle.setPointerCapture(down.pointerId)
  const finish = (event: PointerEvent): void => {
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', finish)
    handle.removeEventListener('pointercancel', finish)
    end(event.type === 'pointerup')
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', finish)
  handle.addEventListener('pointercancel', finish)
}
