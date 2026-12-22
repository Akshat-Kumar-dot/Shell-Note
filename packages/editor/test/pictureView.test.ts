// A picture's width in its text: dragged by a corner, its shape kept; and how wide it is drawn.
import { describe, expect, it } from 'vitest'
import { draggedWidth } from '../src/frame/pictureView.js'
import { inText } from '../src/geometry.js'

describe("a picture dragged by a corner", () => {
  it('grows by the drag beside its words, and on both sides at once on a line of its own', () => {
    expect(draggedWidth(300, 'se', 100, 0, 2, 'left')).toBe(400)
    expect(draggedWidth(300, 'nw', -100, 0, 2, 'left')).toBe(400)
    expect(draggedWidth(300, 'ne', -100, 0, 2, 'right')).toBe(200)
    expect(draggedWidth(300, 'se', 100, 0, 2, null)).toBe(500)
  })

  it('follows whichever way it is dragged further, down by its shape', () => {
    // Twice as wide as tall: 100 down is 200 wider.
    expect(draggedWidth(300, 'se', 10, 100, 2, 'left')).toBe(500)
    expect(draggedWidth(300, 'ne', 10, 100, 2, 'left')).toBe(100)
  })

  it('is never narrower than a twentieth of its text, nor wider than it, and leaves words beside it room', () => {
    expect(draggedWidth(300, 'se', -900, 0, 1, 'left')).toBe(50)
    expect(draggedWidth(300, 'se', 900, 0, 1, null)).toBe(1000)
    expect(draggedWidth(300, 'se', 900, 0, 1, 'right')).toBe(800)
  })
})

describe('how wide a picture is drawn in a text', () => {
  const photo = { mime: 'image/png', bytes: 1, w: 960, h: 480 }
  it('is as wide as its share of the text, or its own size', () => {
    expect(inText({}, photo).picture).toEqual({ width: 'min(100%, 254mm, var(--nw-most, 100000mm) * 2)', aspectRatio: '960 / 480' })
    expect(inText({ width: 505 }, photo)).toEqual({ picture: { width: 'min(50.5%, var(--nw-most, 100000mm) * 2)', aspectRatio: '960 / 480' } })
    expect(inText({ width: 500 }, undefined)).toEqual({ picture: { width: '50%' } })
  })
  it('fills its figure at one side of the text, which leaves the words room when it gives no width', () => {
    expect(inText({ width: 300, wrap: 'left' }, photo)).toEqual({ figure: { width: 'min(30%, var(--nw-most, 100000mm) * 2)' }, picture: { width: '100%', aspectRatio: '960 / 480' } })
    expect(inText({ wrap: 'right' }, photo).figure!.width).toMatch(/^min\(40%, min\(100%, 254mm/u)
    expect(inText({ wrap: 'right' }, undefined)).toEqual({ figure: { width: 'min(40%, 100%)' }, picture: { width: '100%' } })
  })
})
