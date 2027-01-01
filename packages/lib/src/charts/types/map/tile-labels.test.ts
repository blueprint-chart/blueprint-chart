import * as d3 from 'd3'
import { describe, expect, it } from 'vitest'
import type { Basemap, RegionFeature } from './basemaps'
import type { MapContext } from './context'
import { flatContext, regionOf, squareRing } from './test-helpers'
import { drawTileLabels, labelFill, tileCode, tileCodeBox } from './tile-labels'

const REGION = regionOf('FRA', [squareRing(0, 0, 100)])
const FRANCE: RegionFeature = { ...REGION, properties: { ...REGION.properties, iso2: 'FR' } }
const UNCODED = regionOf('ZZ', [squareRing(100, 0, 50)])

function tileMap(overrides: Partial<MapContext> = {}, planar = true): MapContext {
  const basemap = { entry: { planar }, features: [FRANCE, UNCODED] } as unknown as Basemap
  return flatContext([], {}, { basemap, ...overrides })
}

function attributesOf(element: Element, names: string[]): (string | null)[] {
  return names.map(name => element.getAttribute(name))
}

describe('labelFill', () => {
  it('reads over the region, or follows the theme as it does', () => {
    expect(labelFill('#000000')).toBe('#fff')
    expect(labelFill('#ffffff')).toBe('#333')
    expect(labelFill('var(--bc-map-land, #000)')).toBe('var(--bc-map-tile-label, #333)')
  })
})

describe('tileCode', () => {
  it('is the two-letter code, or the id of a region without one', () => {
    expect(tileCode(FRANCE)).toBe('FR')
    expect(tileCode(UNCODED)).toBe('ZZ')
  })
})

describe('tileCodeBox', () => {
  it('is centred on the tile', () => {
    expect(tileCodeBox(tileMap(), FRANCE)).toEqual({ x: 29, y: 34.25, width: 42, height: 31.5 })
  })

  it('moves and grows with the map', () => {
    const readerTransform = d3.zoomIdentity.translate(10, 0).scale(2)
    const ctx = tileMap({ readerTransform })
    expect(tileCodeBox(ctx, FRANCE)).toEqual({ x: 68, y: 68.5, width: 84, height: 63 })
  })
})

describe('drawTileLabels', () => {
  it('writes the code of each tile at its centroid, in proportion to its side', () => {
    const ctx = tileMap()
    drawTileLabels(ctx, ['#000000', '#ffffff'])
    const texts = [...ctx.overlay.querySelectorAll('.bc-map__tile-labels text')]
    expect(texts.map(text => text.textContent)).toEqual(['FR', 'ZZ'])
    const names = ['data-emphasis-id', 'x', 'y', 'font-size', 'fill']
    expect(attributesOf(texts[0], names)).toEqual(['FRA', '50', '50', '42px', '#fff'])
    expect(attributesOf(texts[1], names)).toEqual(['ZZ', '125', '25', '21px', '#333'])
  })

  it('moves and clips the codes with the ground', () => {
    const readerTransform = d3.zoomIdentity.translate(10, 0).scale(2)
    const ctx = tileMap({ readerTransform })
    ctx.plane.setAttribute('clip-path', 'url(#ground)')
    drawTileLabels(ctx, ['#000000', '#ffffff'])
    const group = ctx.overlay.querySelector('.bc-map__tile-labels')!
    expect(attributesOf(group, ['transform', 'clip-path'])).toEqual(['translate(10,0) scale(2)', 'url(#ground)'])
  })

  it.each([
    ['on a geographic basemap', tileMap({}, false)],
    ['while the view moves', tileMap({ flight: [] })],
    ['while the map turns into another drawing', tileMap({ isTurning: true })],
  ])('writes nothing %s', (_, ctx) => {
    drawTileLabels(ctx, ['#000000', '#ffffff'])
    expect(ctx.overlay.childElementCount).toBe(0)
  })
})
