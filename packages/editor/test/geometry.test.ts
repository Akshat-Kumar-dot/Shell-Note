import { apply, createDoc, joinPages, sized } from '@shellnote/core'
import { describe, expect, it } from 'vitest'
import { BOARD, PHYSICS } from '../../core/test/fixtures/index.js'
import { frameSpotAt, keepTextFoot, shownSize } from '../src/geometry.js'
import { FIT_MAX_ZOOM, fitZoom, MIN_ZOOM, mm, oneSheet, PAGE_GAP, pageAt, pagesInView, px, stepZoom } from '../src/index.js'
import { listMarker } from '../src/markers.js'

describe('a sheet endless every way, grown left of its paper', () => {
  // One endless sheet growing every way, its text's column 20 mm in: drawn from a third of the paper's width left of it.
  const long = joinPages(createDoc({ title: 'Every way' }))
  const wide = apply(long, [{ op: 'update', id: long.pages[0]!, set: { wide: true } }]).doc
  const page = sized(wide.page[wide.pages[0]!]!)

  it('is drawn from as far left, however tall its texts make it', () => {
    expect(shownSize(wide, page)).toMatchObject({ left: 2000 - 7000 })
    keepTextFoot(page.id, 90000)
    expect(shownSize(wide, page)).toMatchObject({ left: 2000 - 7000, h: 90000 + 9900 })
  })

  it('has a frame made on it left of the paper where it is clicked, as wide as from the paper to its right margin', () => {
    const paper = { ...page, free: [] }
    // On the paper, as on any page: to its right margin.
    expect(frameSpotAt(paper, 5000, 4000)).toEqual({ x: 5000, y: 3700, w: 14000 })
    // Left of the paper's edge on the sheet grown left, as far as it is drawn.
    expect(frameSpotAt(paper, -4000, 4000, 26000, -5000)).toEqual({ x: -4000, y: 3700, w: 19000 })
    expect(frameSpotAt(paper, -9000, 4000, 26000, -5000)).toEqual({ x: -5000, y: 3700, w: 19000 })
    // A sheet not grown left keeps it on the paper.
    expect(frameSpotAt(paper, -4000, 4000)).toEqual({ x: 0, y: 3700, w: 19000 })
  })
})

describe('units on screen', () => {
  it('turn document units into CSS millimetres and pixels', () => {
    expect(mm(2000)).toBe('20mm')
    expect(mm(8250)).toBe('82.5mm')
    // An A4 page is 297 mm tall: 1122.5 CSS pixels at 100%, twice that at 200%.
    expect(px(29700)).toBeCloseTo(1122.52, 2)
    expect(px(29700, 2)).toBeCloseTo(2245.04, 2)
  })
})

describe('which pages to draw', () => {
  const pages = (n: number): number[] => Array.from({ length: n }, () => 1000)

  it('draws the pages on screen and one either side', () => {
    expect(pagesInView(pages(3), 0, 800)).toEqual({ first: 0, last: 1 })
    // 1500 to 2300 overlaps the second page (1048 to 2048) and the third (2072 to 3072).
    expect(pagesInView(pages(3), 1500, 800)).toEqual({ first: 0, last: 2 })
    expect(pagesInView(pages(30), 15000, 800)).toEqual({ first: 13, last: 16 })
    expect(pagesInView(pages(30), 15000, 800, 0)).toEqual({ first: 14, last: 15 })
  })

  it('copes with the edges', () => {
    expect(pagesInView([], 0, 800)).toEqual({ first: 0, last: -1 })
    // Scrolled past the bottom of the last page: still draw it.
    const end = 30 * (1000 + PAGE_GAP) + 500
    expect(pagesInView(pages(30), end, 800)).toEqual({ first: 28, last: 29 })
  })

  it('finds one sheet from the desk’s top, its pages with no gap between them', () => {
    // 2010 to 2020 is on the third page (2000 to 3000); with a gap above the first, still on the second (1032 to 2032).
    expect(pagesInView(pages(30), 2010, 10, 0, 0, 0)).toEqual({ first: 2, last: 2 })
    expect(pagesInView(pages(30), 2010, 10, 0, 0)).toEqual({ first: 1, last: 1 })
    expect(pageAt(pages(3), 1999, 0, 0)).toBe(1)
    expect(pageAt(pages(3), 2000, 0, 0)).toBe(2)
  })
})

describe('zoom steps', () => {
  it('step to the next level, and stop at the ends', () => {
    expect(stepZoom(1, 1)).toBe(1.1)
    expect(stepZoom(1, -1)).toBe(0.9)
    expect(stepZoom(0.95, 1)).toBe(1)
    expect(stepZoom(4, 1)).toBe(4)
    expect(stepZoom(0.25, -1)).toBe(0.25)
  })
})

describe('Fit width', () => {
  it('makes a sheet as wide as the room, a hair under, never past twice its size nor under the smallest zoom', () => {
    // An A4 sheet, 210 mm (793.7 CSS pixels), in a desk 1136 pixels across: some 143 %.
    const zoom = fitZoom(1136, 21000)
    expect(zoom).toBeCloseTo(1.43, 2)
    expect(px(21000, zoom)).toBeLessThan(1136)
    expect(px(21000, zoom)).toBeGreaterThan(1135)
    expect(fitZoom(4000, 21000)).toBe(FIT_MAX_ZOOM)
    expect(fitZoom(100, 21000)).toBe(MIN_ZOOM)
    // A desk not drawn yet, or a sheet of no width: the actual size.
    expect(fitZoom(0, 21000)).toBe(1)
    expect(fitZoom(1136, 0)).toBe(1)
  })

  it('is for one sheet: a long page, or pages with no breaks; not pages, nor a board', () => {
    expect(oneSheet(PHYSICS)).toBe(false)
    expect(oneSheet({ ...PHYSICS, view: 'seamless' })).toBe(true)
    expect(oneSheet(joinPages(PHYSICS))).toBe(true)
    expect(oneSheet(BOARD)).toBe(false)
  })
})

describe('list markers', () => {
  it('show 1., a. and i. by level, as word processors do', () => {
    expect([1, 2, 26, 27].map((n) => listMarker(0, n))).toEqual(['1', '2', '26', '27'])
    expect([1, 2, 26, 27].map((n) => listMarker(1, n))).toEqual(['a', 'b', 'z', 'aa'])
    expect([1, 4, 9, 14].map((n) => listMarker(2, n))).toEqual(['i', 'iv', 'ix', 'xiv'])
    expect(listMarker(3, 2)).toBe('2')
  })
})
