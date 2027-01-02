import * as d3 from 'd3'
import { describe, expect, it } from 'vitest'
import type { RegionFeature } from './basemaps'
import type { MapContext } from './context'
import { namedPlaces } from './labels'
import { alphaOf, clippedRegion, contains, coverRegions, drawRegionLabels, keepRegionLabelsOff, mixColors, projectedRings, regionCentre, type RegionLabel } from './region-labels'
import { flatContext, holeRing, regionOf, squareRing } from './test-helpers'

const THEMED_FILL = 'var(--bc-map-land, #e9e9e6)'
const MAP_BACKGROUND = 'var(--bc-map-halo, #fff)'

const SQUARE = regionOf('SQUARE', [squareRing(50, 0, 100)])
/** Its centroid is in its hole. */
const RING = regionOf('RING', [squareRing(0, 0, 100), holeRing(20, 20, 40)])
const ISLANDS = regionOf('ISLANDS', [squareRing(0, 0, 10)], [squareRing(100, 0, 80)])

function label(feature: RegionFeature, props: Partial<RegionLabel> = {}): RegionLabel {
  return { feature, text: 'AB', hasName: true, hasData: false, shortTexts: [], fill: '#000000', ...props }
}

function textsOf({ overlay }: MapContext): Element[] {
  return [...overlay.querySelectorAll('.bc-map__region-labels text')]
}

function idsOf(ctx: MapContext): (string | null)[] {
  return textsOf(ctx).map(text => text.getAttribute('data-label-id'))
}

function placeOf(ctx: MapContext): number[] {
  const [text] = textsOf(ctx)
  return ['x', 'y'].map(name => Number(text.getAttribute(name)))
}

function colorsOf(ctx: MapContext): (string | null)[] {
  const [text] = textsOf(ctx)
  return ['fill', 'stroke'].map(name => text.getAttribute(name))
}

describe('contains', () => {
  const rings = [squareRing(0, 0, 100), holeRing(20, 20, 40)]

  it('holds the points of a shape, but not those of its hole', () => {
    expect(contains(rings, [10, 10])).toBe(true)
    expect(contains(rings, [40, 40])).toBe(false)
    expect(contains(rings, [150, 10])).toBe(false)
  })
})

describe('projectedRings', () => {
  it('gives every ring as it is drawn', () => {
    const projection = d3.geoIdentity().scale(2) as unknown as d3.GeoProjection
    const ctx = flatContext([], {}, { projection })
    const rings = projectedRings(ctx, ISLANDS.geometry)
    expect(rings).toEqual([
      [[0, 0], [20, 0], [20, 20], [0, 20]],
      [[200, 0], [360, 0], [360, 160], [200, 160]],
    ])
  })
})

describe('regionCentre', () => {
  it('is the centroid of a region that holds it', () => {
    expect(regionCentre(SQUARE)).toEqual([100, 50])
  })

  it('is in the middle of the widest part beside a centroid that falls in a hole', () => {
    const [x, y] = regionCentre(RING)!
    expect(x).toBe(80)
    expect(y).toBeCloseTo(51.9)
  })

  it('is in the largest part of a region in several parts', () => {
    expect(regionCentre(ISLANDS)).toEqual([140, 40])
  })

  it('is undefined for a region without an area', () => {
    const point: RegionFeature = { ...SQUARE, geometry: { type: 'Point', coordinates: [1, 2] } }
    expect(regionCentre(point)).toBeUndefined()
  })
})

describe('alphaOf', () => {
  it.each([
    ['none', 0],
    ['#123456', 1],
    ['rgba(0, 0, 0, 0.25)', 0.25],
    [THEMED_FILL, 1],
  ])('of %s is %d', (color, alpha) => {
    expect(alphaOf(color)).toBe(alpha)
  })
})

describe('mixColors', () => {
  it.each([
    ['keeps the color under a transparent one', '#000000', 'none', 1, '#000000'],
    ['keeps the color under one of no opacity', '#000000', '#ffffff', 0, '#000000'],
    ['takes an opaque color as it is', '#000000', THEMED_FILL, 1, THEMED_FILL],
    ['mixes by the opacity', '#000000', '#ffffff', 0.5, '#808080'],
    ['mixes by the opacity and the alpha of the color together', '#000000', 'rgba(255, 255, 255, 0.5)', 0.5, '#404040'],
    ['cannot mix over a color of the theme', THEMED_FILL, '#ffffff', 0.5, MAP_BACKGROUND],
    ['cannot mix over a color that is not opaque', 'rgba(0, 0, 0, 0.5)', '#ffffff', 0.5, MAP_BACKGROUND],
    ['cannot mix a color of the theme', '#000000', THEMED_FILL, 0.5, MAP_BACKGROUND],
  ])('%s', (_, under, over, opacity, mixed) => {
    expect(mixColors(under, over, opacity)).toBe(mixed)
  })
})

describe('clippedRegion', () => {
  const features = [SQUARE, RING]

  it('is the region the map is clipped to', () => {
    const ctx = flatContext(features, { clip: 'RING' })
    expect(clippedRegion(ctx)).toBe(RING)
  })

  it('is undefined without a clip, or with one that is not on the map', () => {
    const whole = flatContext(features)
    const unknown = flatContext(features, { clip: 'Atlantis' })
    expect(clippedRegion(whole)).toBeUndefined()
    expect(clippedRegion(unknown)).toBeUndefined()
  })
})

describe('drawRegionLabels', () => {
  it('writes the label at the centroid, in a color that reads over the region', () => {
    const ctx = flatContext([SQUARE])
    drawRegionLabels(ctx, [label(SQUARE)])
    expect(textsOf(ctx).map(text => text.textContent)).toEqual(['AB'])
    expect(placeOf(ctx)).toEqual([100, 50])
    expect(colorsOf(ctx)).toEqual(['#fff', '#000000'])
  })

  it('writes the label in the widest part beside a centroid that falls in a hole', () => {
    const ctx = flatContext([RING])
    drawRegionLabels(ctx, [label(RING)])
    const [x] = placeOf(ctx)
    expect(x).toBe(80)
  })

  it('writes the label in the largest part of a region', () => {
    const ctx = flatContext([ISLANDS])
    drawRegionLabels(ctx, [label(ISLANDS)])
    expect(placeOf(ctx)).toEqual([140, 40])
  })

  it('leaves out a label that sticks out of its region, until the reader zooms in', () => {
    const small = regionOf('SMALL', [squareRing(20, 20, 10)])
    const ctx = flatContext([small])
    drawRegionLabels(ctx, [label(small)])
    expect(idsOf(ctx)).toEqual([])
    const zoomed = flatContext([small], {}, { readerTransform: d3.zoomIdentity.scale(2) })
    drawRegionLabels(zoomed, [label(small)])
    expect(idsOf(zoomed)).toEqual(['SMALL'])
  })

  it('leaves out a label that only fits while the map is flat', () => {
    const low = regionOf('LOW', [squareRing(50, 30, 20)])
    const flat = flatContext([low])
    const tilted = flatContext([low], { tilt: '60' })
    drawRegionLabels(flat, [label(low)])
    drawRegionLabels(tilted, [label(low)])
    expect(idsOf(flat)).toEqual(['LOW'])
    expect(idsOf(tilted)).toEqual([])
  })

  it('moves the label to the nearest row clear of the marks', () => {
    const ctx = flatContext([SQUARE])
    keepRegionLabelsOff(ctx, [{ x: 90, y: 40, width: 20, height: 24 }])
    drawRegionLabels(ctx, [label(SQUARE)])
    expect(placeOf(ctx)).toEqual([100, 33])
  })

  it('finds the marks where the reader moved the map', () => {
    const readerTransform = d3.zoomIdentity.translate(0, 20)
    const ctx = flatContext([SQUARE], {}, { readerTransform })
    keepRegionLabelsOff(ctx, [{ x: 90, y: 40, width: 20, height: 18 }])
    drawRegionLabels(ctx, [label(SQUARE)])
    expect(placeOf(ctx)).toEqual([100, 50])
  })

  it('leaves out a label when the only rows clear of the marks are too narrow for it', () => {
    const upperHalf: [number, number][] = [[50, 60], [50, 40], [98, 40], [98, 0], [102, 0], [102, 40], [150, 40]]
    const lowerHalf: [number, number][] = [[150, 60], [102, 60], [102, 100], [98, 100], [98, 60], [50, 60]]
    const cross = regionOf('CROSS', [[...upperHalf, ...lowerHalf]])
    const free = flatContext([cross])
    const marked = flatContext([cross])
    keepRegionLabelsOff(marked, [{ x: 50, y: 40, width: 100, height: 20 }])
    drawRegionLabels(free, [label(cross)])
    drawRegionLabels(marked, [label(cross)])
    expect(idsOf(free)).toEqual(['CROSS'])
    expect(idsOf(marked)).toEqual([])
  })

  it.each([
    ['top', -40, 2, 77],
    ['bottom', 40, 70, 23],
  ])('skips a nearer row out of sight past the %s of the plot', (_, moveY, markY, row) => {
    const readerTransform = d3.zoomIdentity.translate(0, moveY)
    const ctx = flatContext([SQUARE], {}, { readerTransform })
    keepRegionLabelsOff(ctx, [{ x: 90, y: markY, width: 20, height: 28 }])
    drawRegionLabels(ctx, [label(SQUARE)])
    expect(placeOf(ctx)).toEqual([100, row])
  })

  it('looks for a clear row at each pixel of the screen when the reader zooms in', () => {
    const readerTransform = d3.zoomIdentity.translate(-300, -150).scale(4)
    const ctx = flatContext([SQUARE], {}, { readerTransform })
    keepRegionLabelsOff(ctx, [{ x: 90, y: 40, width: 20, height: 24 }])
    drawRegionLabels(ctx, [label(SQUARE)])
    expect(placeOf(ctx)).toEqual([100, 45.75])
  })

  it('finds the marks where the tilt moves the map', () => {
    const high = regionOf('HIGH', [squareRing(50, 0, 80)])
    const ctx = flatContext([high], { tilt: '60' })
    keepRegionLabelsOff(ctx, [{ x: 80, y: 49, width: 20, height: 4 }])
    drawRegionLabels(ctx, [label(high)])
    expect(placeOf(ctx)).toEqual([90, 34])
  })

  it('gives the room to a region with data rather than to a larger one without', () => {
    const enclave = regionOf('ENCLAVE', [squareRing(80, 30, 40)])
    const ctx = flatContext([SQUARE, enclave])
    drawRegionLabels(ctx, [label(SQUARE), label(enclave, { hasData: true })])
    expect(idsOf(ctx)).toEqual(['ENCLAVE'])
  })

  it('writes a value alone where only its digits fit, like the value of a shortened label', () => {
    const low = regionOf('LOW', [[[0, 20], [60, 20], [60, 30], [0, 30], [0, 20]]])
    const ctx = flatContext([low])
    drawRegionLabels(ctx, [label(low, { text: '6', hasName: false })])
    expect(idsOf(ctx)).toEqual(['LOW'])
  })

  it('keeps the label of the larger region when two of them collide', () => {
    const enclave = regionOf('ENCLAVE', [squareRing(80, 30, 40)])
    const ctx = flatContext([enclave, SQUARE])
    drawRegionLabels(ctx, [label(enclave), label(SQUARE)])
    expect(idsOf(ctx)).toEqual(['SQUARE'])
  })

  it('leaves out a label the marks leave no room for', () => {
    const ctx = flatContext([SQUARE])
    keepRegionLabelsOff(ctx, [{ x: 50, y: 0, width: 100, height: 100 }])
    drawRegionLabels(ctx, [label(SQUARE)])
    expect(idsOf(ctx)).toEqual([])
  })

  it('suits the colors drawn over the region, from bottom to top', () => {
    const ctx = flatContext([SQUARE])
    coverRegions(ctx, [
      { features: [SQUARE], fill: '#ff0000', opacity: 1 },
      { features: [SQUARE], fill: '#ffffff', opacity: 0.5 },
    ])
    drawRegionLabels(ctx, [label(SQUARE)])
    expect(colorsOf(ctx)).toEqual(['#333', '#ff8080'])
  })

  it('ignores the colors drawn beside the label', () => {
    const ctx = flatContext([SQUARE])
    const corner = regionOf('CORNER', [squareRing(50, 0, 20)])
    coverRegions(ctx, [{ features: [corner], fill: '#ffffff', opacity: 1 }])
    drawRegionLabels(ctx, [label(SQUARE)])
    expect(colorsOf(ctx)).toEqual(['#fff', '#000000'])
  })

  it('only labels the region the map is clipped to', () => {
    const left = regionOf('LEFT', [squareRing(0, 0, 80)])
    const right = regionOf('RIGHT', [squareRing(100, 0, 80)])
    const labels = [label(left), label(right)]
    const whole = flatContext([left, right])
    const clipped = flatContext([left, right], { clip: 'RIGHT' })
    drawRegionLabels(whole, labels)
    drawRegionLabels(clipped, labels)
    expect(idsOf(whole)).toEqual(['LEFT', 'RIGHT'])
    expect(idsOf(clipped)).toEqual(['RIGHT'])
  })

  it('only names the regions whose label holds their name', () => {
    const left = regionOf('LEFT', [squareRing(0, 0, 80)])
    const right = regionOf('RIGHT', [squareRing(100, 0, 80)])
    const ctx = flatContext([left, right])
    drawRegionLabels(ctx, [label(left), label(right, { text: '12', hasName: false })])
    expect(idsOf(ctx)).toEqual(['LEFT', 'RIGHT'])
    expect(namedPlaces(ctx)).toEqual([left])
  })
})
