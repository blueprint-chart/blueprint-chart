import { createCanvas } from '@napi-rs/canvas'
import * as d3 from 'd3'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import '../../../render/backends/text-shim'
import { renderChart } from '../../../render/render-chart'
import { measureTextWidth } from '../../text-measure'
import { setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { overlaps, type LabelBox } from './labels'

type Point = [number, number]

interface Shape {
  id: string
  isName?: boolean
  covers: (point: Point) => boolean
}

const HEIGHT = 400
const LINE_HEIGHT = 1.2
const PIN_OUTLINE_START = 'M0,0C'
const PIN_HEAD_RADIUS = 8
const PIN_OUTLINE = 0.75
const PIN_HEAD_HEIGHT = 14
/** Half of the width of a pin, at each height above its tip. */
const PIN_STEM: Point[] = [[1.4, 2.5], [2.9, 4.4], [4.6, 6.4], [7, 10], [8, 14]]

const SWINGS = 'chart map { title = "Votes and swing" basemap = "us-states" data { series = "Votes","Swing" "California" = 10,20 "Texas" = 9,-30 "Florida" = 7,-60 "New York" = 6,0 "Pennsylvania" = 5,90 "Illinois" = 5,90 "Ohio" = 5,-90 "Georgia" = 4,10 "Michigan" = 4,-10 "Washington" = 3,120 "Colorado" = 2,180 "Maine" = 1,45 "Vermont" = 1,-90 } symbols { size = "Votes" shape = "arrow" angle = "Swing" labels = "name" callouts = true } }'
const LARGE_SWINGS = 'chart map { title = "Votes" basemap = "us-states" data { series = "Votes","Swing" "California" = 20,20 "Texas" = 18,-30 "Florida" = 16,-60 "Washington" = 8,120 "Colorado" = 6,180 "New York" = 14,45 "Pennsylvania" = 12,90 "Illinois" = 11,90 "Ohio" = 11,270 "Georgia" = 10,10 "Michigan" = 10,0 "Vermont" = 2,45 "Maine" = 3,270 } symbols { size = "Votes" shape = "arrow" labels = "name" angle = "Swing" callouts = true } }'
const TOWNS = 'chart map { title = "Crowded" center = "2.34,48.865" zoom = 5 marker "Alpha town" { at = "2.30,48.85" } marker "Beta town" { at = "2.40,48.86" } marker "Gamma town" { at = "2.50,48.87" style = "pin" } marker "Delta town" { at = "2.35,48.80" style = "icon" } marker "Epsilon town" { at = "2.45,48.90" } }'
const FIVE_TOWNS = 'chart map { title = "Five towns" center = "3,48" zoom = 6 marker "Alpha town" { at = "2.35,48.85" } marker "Beta town" { at = "2.50,48.85" } marker "Gamma town" { at = "2.35,48.70" style = "pin" } marker "Delta town" { at = "2.50,48.70" style = "icon" icon = "star" } marker "Epsilon town" { at = "2.42,48.78" } }'
const ICON_NAMES = ['map-pin', 'star', 'flag', 'warning', 'fire', 'airplane', 'train', 'car', 'boat', 'house', 'buildings', 'hospital', 'graduation-cap', 'factory', 'lightning', 'drop', 'tree', 'mountains', 'camera', 'info', 'circle', 'square', 'x', 'check', 'nonsense']
const ICON_MARKERS = ICON_NAMES.map((name, index) => {
  const longitude = -140 + index % 5 * 70
  const latitude = 65 - Math.floor(index / 5) * 28
  return `marker "${name}" { at = "${longitude},${latitude}" style = "icon" icon = "${name}" }`
})
const ICONS = `chart map { ${ICON_MARKERS.join(' ')} }`
const ITALY = 'chart map { title = "Regions of Italy" basemap = "world-countries" crop = "data" data { "Italy" = 4 "France" = 12 "Spain" = 30 "Germany" = 55 "Poland" = 72 } regions { labels = "both" } }'
const MARGINS = 'chart map { title = "Diverging margin by state" basemap = "us-states" data { "Alabama" = 3 "Alaska" = -9 "Arizona" = 5 "California" = -22 "Colorado" = -11 "Florida" = 9 "Georgia" = 2 "Illinois" = -12 "Kansas" = 15 "Maine" = -7 "Michigan" = 1 "Minnesota" = -4 "Montana" = 18 "Nevada" = 3 "New York" = -13 "Ohio" = 11 "Oregon" = -14 "Texas" = 14 "Utah" = 20 "Virginia" = -6 "Washington" = -18 "Wyoming" = 40 } regions { labels = "both" } }'
const EUROPE = 'chart map { title = "Europe with region labels" basemap = "nuts-0" data { "AT" = 5.1 "BE" = 5.5 "BG" = 4.3 "CH" = 4.1 "CY" = 5.8 "CZ" = 2.6 "DE" = 3.1 "DK" = 5.1 "EE" = 6.4 "EL" = 11.1 "ES" = 12.2 "FI" = 7.2 "FR" = 7.4 "HR" = 6.1 "HU" = 4.1 "IE" = 4.3 "IS" = 3.5 "IT" = 7.7 "LT" = 6.9 "LU" = 5.2 "LV" = 6.5 "ME" = 12.8 "MK" = 13.1 "MT" = 3.3 "NL" = 3.6 "NO" = 3.6 "PL" = 2.8 "PT" = 6.5 "RO" = 5.6 "RS" = 9.5 "SE" = 7.7 "SI" = 3.7 "SK" = 5.8 "TR" = 9.4 } regions { labels = "both" } }'
/** Width of the plot on a page of 900 px. */
const PAGE_PLOT_WIDTH = 628

let lastContext: MapContext

function draw(source: string, width: number): HTMLElement {
  const plot = { x: 0, y: 0, top: 0, left: 0, right: width, bottom: HEIGHT, width, height: HEIGHT, toJSON: () => ({}) }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(plot)
  const container = document.createElement('div')
  const definition = astToDefinition(parse(source))
  renderChart(container, definition)
  return container
}

function numberOf(element: Element, name: string): number {
  return Number(element.getAttribute(name))
}

function numbersIn(text: string | null): number[] {
  return [...text!.matchAll(/-?[\d.]+/g)].map(Number)
}

function boxOf(text: Element): LabelBox {
  const fontSize = Number.parseFloat(text.getAttribute('font-size')!)
  const fontWeight = text.getAttribute('font-weight') ?? undefined
  const lines = [...text.querySelectorAll('tspan')]
  const widths = lines.map(line => measureTextWidth(line.textContent!, fontSize, fontWeight))
  const width = Math.max(...widths)
  const height = lines.length * fontSize * LINE_HEIGHT
  const share = { start: 0, middle: 0.5, end: 1 }[text.getAttribute('text-anchor')!]!
  return { x: numberOf(text, 'x') - width * share, y: numberOf(text, 'y') - height / 2, width, height }
}

function labelsOf(container: HTMLElement) {
  const texts = [...container.querySelectorAll('.bc-map__overlay text.bc-map__label')]
  return texts.map(text => ({ id: text.getAttribute('data-label-id')!, box: boxOf(text) }))
}

function textsOf(container: HTMLElement): string[] {
  const texts = [...container.querySelectorAll('.bc-map__region-labels text')]
  return texts.map((text) => {
    const lines = [...text.querySelectorAll('tspan')].map(line => line.textContent)
    return lines.join(' ')
  })
}

function calloutIdsOf(container: HTMLElement): string[] {
  const lines = [...container.querySelectorAll('.bc-map__region-labels line.bc-map__callout')]
  return lines.map(line => line.getAttribute('data-label-id')!)
}

function regionsUnder(points: Point[]): string[] {
  const { basemap, projection, path } = lastContext
  const covered = basemap!.features.filter((feature) => {
    const [[left, top], [right, bottom]] = path.bounds(feature)
    const near = points.filter(point => isWithin(point, { x: left, y: top, width: right - left, height: bottom - top }))
    return near.some(point => d3.geoContains(feature, projection.invert!(point)!))
  })
  return covered.map(({ properties }) => properties.id)
}

function gridOf({ x, y, width, height }: LabelBox): Point[] {
  const shares = d3.range(0, 1.01, 0.25)
  return d3.cross(shares, shares, (across, down): Point => [x + width * across, y + height * down])
}

function isWithin([x, y]: Point, box: LabelBox): boolean {
  return x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height
}

/** The tip is left out: a town a pixel away has its line start there, whatever its direction. */
function pinShape(id: string, [x, y]: Point, scale: number): Shape {
  const radius = (PIN_HEAD_RADIUS + PIN_OUTLINE) * scale
  const headY = y - PIN_HEAD_HEIGHT * scale
  const right = PIN_STEM.map(([halfWidth, height]): Point => [x + (halfWidth + PIN_OUTLINE) * scale, y - height * scale])
  const left = right.map(([px, py]): Point => [2 * x - px, py])
  const stem = [...right, ...left.reverse()]
  const isInHead = ([px, py]: Point) => Math.hypot(px - x, py - headY) < radius
  return { id, covers: point => isInHead(point) || d3.polygonContains(stem, point) }
}

function markerShape(marker: Element): Shape {
  const id = marker.getAttribute('data-marker-id')!
  const [x, y] = numbersIn(marker.getAttribute('transform'))
  const body = marker.querySelector('.bc-map__marker__body')!
  const [scale] = numbersIn(body.getAttribute('transform'))
  const outline = marker.querySelector('path')?.getAttribute('d')
  if (outline?.startsWith(PIN_OUTLINE_START)) {
    return pinShape(id, [x, y], scale)
  }
  const radius = numberOf(marker.querySelector('circle')!, 'r') * scale
  return { id, covers: ([px, py]) => Math.hypot(px - x, py - y) < radius }
}

function symbolShape(symbol: Element): Shape {
  const [x, y] = numbersIn(symbol.getAttribute('transform'))
  const outline = numbersIn(symbol.querySelector('path')!.getAttribute('d'))
  const corners = d3.pairs(outline).filter((_, index) => index % 2 === 0)
  const polygon = corners.map(([dx, dy]): Point => [x + dx, y + dy])
  return { id: symbol.getAttribute('data-emphasis-id')!, covers: point => d3.polygonContains(polygon, point) }
}

function namesOf(container: HTMLElement): Shape[] {
  return labelsOf(container).map(({ id, box }) => ({ id, isName: true, covers: point => isWithin(point, box) }))
}

function shapesOf(container: HTMLElement): Shape[] {
  const markers = [...container.querySelectorAll('.bc-map__overlay g.bc-map__marker')].map(markerShape)
  const symbols = [...container.querySelectorAll('.bc-map__overlay g.bc-map__symbol')].map(symbolShape)
  return [...namesOf(container), ...markers, ...symbols]
}

function pointsOf(line: Element): Point[] {
  const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(name => numberOf(line, name))
  return d3.range(0, 1.001, 0.005).map(ratio => [x1 + (x2 - x1) * ratio, y1 + (y2 - y1) * ratio])
}

function crossingsOf(container: HTMLElement, shapes = shapesOf(container)): string[] {
  const lines = [...container.querySelectorAll('.bc-map__overlay line.bc-map__callout')]
  return lines.flatMap((line) => {
    const id = line.getAttribute('data-label-id')
    const points = pointsOf(line)
    // Two marks can overlap: a line that starts on both does not run over the other.
    const others = shapes.filter(shape => shape.id !== id && (shape.isName || !shape.covers(points[0])))
    const crossed = others.filter(shape => points.some(shape.covers))
    return crossed.map(shape => `${id} over ${shape.id}`)
  })
}

function nameCrossingsOf(container: HTMLElement): string[] {
  return crossingsOf(container, namesOf(container))
}

function coveredNamesOf(container: HTMLElement): string[] {
  const pairs = d3.cross(labelsOf(container), labelsOf(container)).filter(([a, b]) => a.id < b.id)
  return pairs.filter(([a, b]) => overlaps(a.box, b.box)).map(([a, b]) => `${a.id} on ${b.id}`)
}

function cutNamesOf(container: HTMLElement): string[] {
  const { width, height } = lastContext
  const cut = labelsOf(container).filter(({ box }) => {
    return box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height
  })
  return cut.map(({ id }) => id)
}

beforeAll(async () => {
  // The names are as wide as in a browser, unlike with the stub of the other tests.
  const context = createCanvas(1, 1).getContext('2d')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    set font(font: string) {
      context.font = font.replace('system-ui, -apple-system, ', '')
    },
    measureText: (text: string) => context.measureText(text),
  } as never)
  measureTextWidth('')
  registerMapLayer('test-context', (ctx) => {
    lastContext = ctx
  }, 90, true)
  setAssetLoader(loadGeoAsset)
  await Promise.all([loadBasemap('us-states'), loadBasemap('world-countries'), loadBasemap('nuts-0')])
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('labels of regions', () => {
  it('writes the label of Italy on another row than its centroid', () => {
    const container = draw(ITALY, PAGE_PLOT_WIDTH)
    expect(textsOf(container)).toContain('Italy 4')
  })

  it.each([['California −22', '06'], ['Florida 9', '12']])('links %s to its state from the sea', (text, id) => {
    const container = draw(MARGINS, PAGE_PLOT_WIDTH)
    expect(textsOf(container)).toContain(text)
    expect(calloutIdsOf(container)).toContain(id)
  })

  it('writes the value alone in a state too narrow for its name, between others', () => {
    const container = draw(MARGINS, PAGE_PLOT_WIDTH)
    expect(textsOf(container)).toContain('−12')
  })

  it('shows the name, the value or the code of most countries of Europe', () => {
    const container = draw(EUROPE, PAGE_PLOT_WIDTH)
    const ids = labelsOf(container).map(({ id }) => id)
    expect(ids).toEqual(expect.arrayContaining(['DE', 'ES', 'FI', 'FR', 'IT', 'PL', 'PT', 'RO', 'SE', 'TR']))
    expect(ids.length).toBeGreaterThanOrEqual(24)
    expect(coveredNamesOf(container)).toEqual([])
    expect(cutNamesOf(container)).toEqual([])
    expect(nameCrossingsOf(container)).toEqual([])
  })

  it('crosses no other region with a line', () => {
    const container = draw(EUROPE, PAGE_PLOT_WIDTH)
    const lines = [...container.querySelectorAll('.bc-map__region-labels line.bc-map__callout')]
    const crossed = lines.flatMap((line) => {
      const id = line.getAttribute('data-label-id')
      return regionsUnder(pointsOf(line)).filter(other => other !== id)
    })
    expect(crossed).toEqual([])
  })

  it.each([EUROPE, MARGINS])('keeps the labels linked by a line off every region', (source) => {
    const container = draw(source, PAGE_PLOT_WIDTH)
    const linkedIds = calloutIdsOf(container)
    const linked = labelsOf(container).filter(({ id }) => linkedIds.includes(id))
    const covered = linked.filter(({ box }) => regionsUnder(gridOf(box)).length > 0)
    expect(linked.length).toBeGreaterThan(0)
    expect(covered).toEqual([])
  })

  it('crosses no line with another', () => {
    const container = draw(EUROPE, PAGE_PLOT_WIDTH)
    const lines = [...container.querySelectorAll('.bc-map__region-labels line.bc-map__callout')].map(pointsOf)
    const pairs = d3.cross(lines, lines).filter(([a, b]) => lines.indexOf(a) < lines.indexOf(b))
    const crossing = pairs.filter(([a, b]) => a.some(([x, y]) => b.some(([bx, by]) => Math.hypot(x - bx, y - by) < 0.5)))
    expect(crossing).toHaveLength(0)
  })

  it('keeps the labels of the states inside the map', () => {
    const container = draw(MARGINS, PAGE_PLOT_WIDTH)
    expect(cutNamesOf(container)).toEqual([])
  })

  it('leaves out the label of an island beyond the edge', () => {
    const container = draw('chart map { basemap = "world-countries" projection = "mercator" center = "18.4,38" zoom = 5 data { "Cyprus" = 4 "Italy" = 9 } regions { labels = "both" } }', PAGE_PLOT_WIDTH)
    const [x] = lastContext.project([33.2, 35])!
    expect(x).toBeGreaterThan(PAGE_PLOT_WIDTH)
    expect(x).toBeLessThan(PAGE_PLOT_WIDTH + 40)
    expect(calloutIdsOf(container)).toEqual([])
  })

  it('moves labels out of the way of others between many small countries', async () => {
    const { features } = await loadBasemap('world-countries')
    const path = d3.geoPath(d3.geoNaturalEarth1())
    const small = d3.sort(features, feature => path.area(feature)).slice(60, 115)
    const rows = small.map(({ properties }, index) => `"${properties.id}" = ${index}`)
    const source = `chart map { basemap = "world-countries" data { ${rows.join(' ')} } regions { labels = "name" } }`
    const container = draw(source, PAGE_PLOT_WIDTH)
    expect(calloutIdsOf(container).length).toBeGreaterThanOrEqual(13)
  })

  it('draws no lines on a map with many regions', async () => {
    const { features } = await loadBasemap('world-countries')
    const rows = features.map(({ properties }, index) => `"${properties.id}" = ${index % 40}`)
    const source = `chart map { basemap = "world-countries" data { ${rows.join(' ')} } regions { labels = "both" } }`
    const container = draw(source, PAGE_PLOT_WIDTH)
    expect(textsOf(container).length).toBeGreaterThan(10)
    expect(calloutIdsOf(container)).toEqual([])
  })
})

describe('labels of a small crowded map', () => {
  it.each([424, 266])('keeps the lines of 13 arrows off the names and the arrows at %i px', (width) => {
    const container = draw(SWINGS, width)
    expect(crossingsOf(container)).toEqual([])
    expect(coveredNamesOf(container)).toEqual([])
    expect(cutNamesOf(container)).toEqual([])
    expect(labelsOf(container)).toHaveLength(13)
  })

  it('keeps the lines of large arrows off the names at 424 px', () => {
    const container = draw(LARGE_SWINGS, 424)
    expect(nameCrossingsOf(container)).toEqual([])
    expect(labelsOf(container)).toHaveLength(13)
  })

  // The line of the last name would run over "New York".
  it.each([286, 288, 290, 292])('leaves out one name of 13 large arrows rather than cross another at %i px', (width) => {
    const container = draw(LARGE_SWINGS, width)
    expect(nameCrossingsOf(container)).toEqual([])
    expect(labelsOf(container)).toHaveLength(12)
  })

  it('keeps the lines of 25 icons off the names and the icons at 392 px', () => {
    const container = draw(ICONS, 392)
    expect(crossingsOf(container)).toEqual([])
    expect(coveredNamesOf(container)).toEqual([])
    expect(labelsOf(container)).toHaveLength(25)
  })

  // No arrangement found so far keeps all the lines of 25 icons clear on a map this small.
  it.each([[266, 23], [272, 21], [368, 3], [370, 3], [372, 3]])('writes the names of 25 icons apart and inside the map at %i px, with at most %i crossings', (width, maxCrossings) => {
    const container = draw(ICONS, width)
    expect(crossingsOf(container).length).toBeLessThanOrEqual(maxCrossings)
    expect(coveredNamesOf(container)).toEqual([])
    expect(cutNamesOf(container)).toEqual([])
    expect(labelsOf(container)).toHaveLength(25)
  })

  it.each([309, 424, 626])('keeps the line of a town off the pin of another at %i px', (width) => {
    const container = draw(TOWNS, width)
    expect(crossingsOf(container)).toEqual([])
    expect(labelsOf(container)).toHaveLength(5)
  })

  it.each([309, 424, 626])('keeps the lines of five close towns off each other at %i px', (width) => {
    const container = draw(FIVE_TOWNS, width)
    expect(crossingsOf(container)).toEqual([])
    expect(coveredNamesOf(container)).toEqual([])
    expect(labelsOf(container)).toHaveLength(5)
  })
})
