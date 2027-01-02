import chroma from 'chroma-js'
import * as d3 from 'd3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { contrastTextColor } from '../../contrast'
import { measureTextWidth } from '../../text-measure'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { render } from './map'
import { importGeometry } from './upload'

const DATA: ChartData = {
  labels: ['FRA', 'DEU', 'Atlantis'],
  values: [10, 20, 5],
  series: [{ name: 'Rate', values: [10, 20, 5] }],
}
const TWO_BINS = { value: 'Rate', steps: 'quantize', classes: 2 }

describe('regions layer', () => {
  let container: HTMLElement

  const q = (selector: string) => container.querySelector(selector)!
  const region = (id: string) => q(`path.bc-map__region[data-region-id="${id}"]`)
  const fill = (id: string) => region(id).getAttribute('fill')
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
  const legendItems = () => [...container.querySelectorAll('g.bc-map__legend__item')]
  const plotTransform = () => q('svg.bc-map > g').getAttribute('transform')!
  const planeClip = () => q('.bc-map__plane').getAttribute('clip-path')!

  function renderMap(props: Record<string, string | number>, options: ChartOptions = {}, data = DATA, transition = false): void {
    const layers = [{ kind: 'regions', props }]
    render(container, data, { basemap: 'world-countries', layers, ...options }, transition)
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  it('fills matched regions from the scale and marks the rest as no data', () => {
    renderMap(TWO_BINS)
    expect(fill('FRA')).not.toBe(fill('DEU'))
    expect(region('FRA').getAttribute('data-legend-key')).toBe('0')
    expect(region('DEU').getAttribute('data-legend-key')).toBe('1')
    expect(region('BRA').classList.contains('bc-map__region--no-data')).toBe(true)
    expect(region('BRA').getAttribute('data-legend-key')).toBe('no-data')
    expect(fill('BRA')).not.toBe(fill('FRA'))
  })

  it('leaves unmatched rows out of the scale', () => {
    renderMap(TWO_BINS)
    expect(legendItems()[0].textContent).toBe('10 – 15')
  })

  it('reports unmatched rows in the notice and still renders', () => {
    renderMap(TWO_BINS)
    expect(notice()).toBe('1 row not matched: Atlantis')
    expect(fill('FRA')).toMatch(/^#/)
  })

  it.each([
    ['a repeated name', 'Atlantis', '1 row not matched: "Portland, Oregon"'],
    ['a name with a comma', '"Portland, Oregon"', '2 rows not matched: Atlantis, Atlantis (2)'],
    ['every unknown name', 'Atlantis,"Portland, Oregon"', ''],
  ])('does not count the rows left off the map: %s', (_, leaveOff, expected) => {
    const labels = ['Atlantis', 'FRA', 'Atlantis (2)', 'Portland, Oregon', 'DEU']
    renderMap({ steps: 'quantize', classes: 2 }, { leaveOff }, { labels, values: [1, 10, 2, 3, 20] })
    expect(notice()).toBe(expected)
    expect(region('FRA').getAttribute('data-legend-key')).toBe('0')
    expect(region('DEU').getAttribute('data-legend-key')).toBe('1')
  })

  it('leaves off a row that would match', () => {
    renderMap(TWO_BINS, { leaveOff: 'DEU' })
    expect(region('DEU').getAttribute('data-legend-key')).toBe('no-data')
  })

  it('leaves out the legend and the unmatched rows without a basemap', () => {
    renderMap(TWO_BINS, { basemap: 'none' })
    expect(notice()).toBe('')
    expect(legendItems()).toEqual([])
  })

  it('keeps the notice inside the plot that the legend leaves', () => {
    renderMap(TWO_BINS)
    const plotHeight = Number(q('clipPath rect').getAttribute('height'))
    expect(plotHeight).toBeLessThan(400)
    expect(Number(q('.bc-map__notice').getAttribute('y'))).toBeLessThan(plotHeight)
  })

  it('shortens a long list of unmatched rows', () => {
    renderMap({}, {}, { labels: ['FRA', 'Aa', 'Zz', 'Cc', 'Dd', 'Ee'], values: [1, 2, 3, 4, 5, 6] })
    expect(notice()).toBe('5 rows not matched: Aa, Zz, Cc and 2 more')
  })

  it('describes an empty name and keeps a name with a comma in one piece', () => {
    renderMap({}, {}, { labels: ['FRA', 'Xyzzyville', 'Portland, Oregon', ' '], values: [1, 2, 3, 4] })
    expect(notice()).toBe('3 rows not matched: Xyzzyville, "Portland, Oregon", (empty)')
  })

  it('keeps the start and the end of a name that holds quotes clear', () => {
    renderMap({}, {}, { labels: ['FRA', 'The "Big", Apple', 'Bb'], values: [1, 2, 3] })
    expect(notice()).toBe(String.raw`2 rows not matched: "The \"Big\", Apple", Bb`)
  })

  it('quotes a name that holds quotes but no comma', () => {
    renderMap({}, {}, { labels: ['FRA', '"A', 'B"'], values: [1, 2, 3] })
    expect(notice()).toBe(String.raw`2 rows not matched: "\"A", "B\""`)
  })

  it('shows a notice when the value column does not exist', () => {
    renderMap({ value: 'Nope' })
    expect(notice()).toBe('Column "Nope" not found')
    expect(fill('FRA')).toContain('--bc-map-land')
    expect(legendItems()).toHaveLength(0)
  })

  it('suggests the nearest value column', () => {
    const series = [{ name: 'Rate', values: [1] }, { name: 'Total', values: [2] }]
    renderMap({ value: 'Rat' }, {}, { labels: ['FRA'], values: [1], series })
    expect(notice()).toBe('Column "Rat" not found. Did you mean "Rate"?')
  })

  it('draws a legend with one item per bin plus No data', () => {
    renderMap(TWO_BINS)
    const keys = legendItems().map(item => item.getAttribute('data-legend-key'))
    expect(keys).toEqual(['0', '1', 'no-data'])
    expect(q('.bc-map__legend__item rect').getAttribute('fill')).toBe(fill('FRA'))
  })

  describe('in scenes with different data', () => {
    const SCENE_DATA = 'scene { data { "FRA" = 20 "DEU" = 40 "ITA" = 80 "World" = 9999 } }'
    const legendTexts = () => legendItems().map(item => item.textContent)

    function renderScene(props: string, sceneIndex: number | undefined, scenes = SCENE_DATA): void {
      const data = 'data { "FRA" = 10 "DEU" = 20 "ITA" = 30 }'
      const chart = parse(`chart map { ${data} regions { ${props} } ${scenes} }`)
      renderChart(container, astToDefinition(chart), { sceneIndex })
    }

    it.each(['quantile', 'quantize', 'natural'])('shares one %s scale when asked to', (steps) => {
      const props = `steps = "${steps}" sharedScale = true`
      renderScene(props, undefined)
      const baseFill = fill('DEU')
      const baseLegend = legendTexts()
      renderScene(props, 0)
      expect(fill('FRA')).toBe(baseFill)
      expect(fill('ITA')).not.toBe(baseFill)
      expect(legendTexts()).toEqual(baseLegend)
    })

    it('shares the kind and the midpoint of the scale', () => {
      const scenes = 'scene { data { "FRA" = -20 "DEU" = 20 "ITA" = 5 } }'
      renderScene('sharedScale = true', undefined, scenes)
      const baseFill = fill('DEU')
      renderScene('sharedScale = true', 0, scenes)
      expect(fill('DEU')).toBe(baseFill)
    })

    it('reads the column that each scene shows', () => {
      const data = 'data { series = "Old","New" "FRA" = 10,20 "DEU" = 20,40 "ITA" = 30,80 }'
      const chart = parse(`chart map { ${data} regions { value = "Old" sharedScale = true } scene { regions { value = "New" } } }`)
      const definition = astToDefinition(chart)
      renderChart(container, definition)
      const baseFill = fill('DEU')
      renderChart(container, definition, { sceneIndex: 0 })
      expect(fill('FRA')).toBe(baseFill)
    })

    it('counts the values of a scene that keeps the data once', () => {
      renderScene('sharedScale = true', 0)
      const legend = legendTexts()
      renderScene('sharedScale = true', 1, `scene { highlight "FRA" } ${SCENE_DATA}`)
      expect(legendTexts()).toEqual(legend)
    })

    it('counts the value of Antarctica in the scenes that leave it out', () => {
      const scenes = 'scene { data { "FRA" = 20 "ATA" = 80 } }'
      const props = 'steps = "quantize" sharedScale = true'
      renderScene(props, undefined, scenes)
      const baseLegend = legendTexts()
      renderScene(props, 0, scenes)
      expect(legendTexts()).toEqual(baseLegend)
    })

    it('counts the rows that a scene keeps or filters once', () => {
      renderScene('sharedScale = true', undefined, '')
      const legend = legendTexts()
      renderScene('sharedScale = true', undefined, 'scene { data { "FRA" = 10 "DEU" = 20 } } scene { data { "FRA" = 10 } }')
      expect(legendTexts()).toEqual(legend)
    })

    it('reads the scenes of a definition that only lists its map frames', () => {
      const layers = [{ kind: 'regions', props: { sharedScale: 'true' } }]
      const first: ChartData = { labels: ['FRA', 'DEU', 'ITA'], values: [10, 20, 30] }
      const second: ChartData = { labels: ['FRA', 'DEU', 'ITA'], values: [20, 40, 80] }
      const mapFrames = [{ data: first, layers }, { data: second, layers }]
      const definition = { ...astToDefinition(parse('chart map { }')), layers, mapFrames }
      renderChart(container, { ...definition, data: first })
      const baseFill = fill('DEU')
      const baseLegend = legendTexts()
      renderChart(container, { ...definition, data: second })
      expect(fill('FRA')).toBe(baseFill)
      expect(legendTexts()).toEqual(baseLegend)
    })

    it('matches the data of each scene once in a render', () => {
      const props = { ...TWO_BINS, sharedScale: 'true' }
      const readData = vi.fn(() => DATA)
      const frame = {
        layers: [{ kind: 'regions', props }],
        get data() {
          return readData()
        },
      }
      renderMap(props, { mapFrames: [frame] })
      expect(readData).toHaveBeenCalledTimes(1)
    })

    it('does not count the rows that a scene leaves off the map', () => {
      renderScene('sharedScale = true', undefined, '')
      const legend = legendTexts()
      renderScene('sharedScale = true', undefined, 'scene { leaveOff = "FRA" data { "FRA" = 900 } }')
      expect(legendTexts()).toEqual(legend)
    })

    it('leaves out a scene of another chart type', () => {
      renderScene('sharedScale = true', undefined, '')
      const legend = legendTexts()
      renderScene('sharedScale = true', undefined, 'scene { type = bar-vertical data { "FRA" = 900 } }')
      expect(legendTexts()).toEqual(legend)
    })

    it('keeps numbers readable next to a scene that shows text', () => {
      const scenes = 'scene { data { series = "Side" "FRA" = "Left" "DEU" = "Right" } }'
      renderScene('sharedScale = true', 0, scenes)
      expect(legendTexts()).toEqual(['Left', 'Right', 'No data'])
      renderScene('sharedScale = true', undefined, scenes)
      const legend = legendTexts()
      renderScene('sharedScale = true', undefined, '')
      expect(legendTexts()).toEqual(legend)
    })

    it('gives each scene its own scale otherwise', () => {
      renderScene('', undefined)
      const baseLegend = legendTexts()
      renderScene('', 0)
      expect(legendTexts()).not.toEqual(baseLegend)
    })
  })

  describe('no data', () => {
    const hatches = () => [...container.querySelectorAll('.bc-map__no-data-hatch')]
    const hatchedIds = () => hatches().map(hatch => hatch.getAttribute('data-emphasis-id'))
    const legendHatches = () => [...container.querySelectorAll('.bc-map__legend__no-data-hatch')]
    const patternOf = (hatch: Element) => q(hatch.getAttribute('fill')!.slice('url('.length, -1))

    it('stands out from the palest class, on the map and in the legend', () => {
      renderMap(TWO_BINS)
      const swatches = legendItems().map(item => item.querySelector('rect')!.getAttribute('fill')!)
      expect(swatches.at(-1)).toBe(fill('BRA'))
      const [noData] = fill('BRA')!.match(/#\w+/)!
      expect(chroma.contrast(noData, swatches[0])).toBeGreaterThan(1.5)
    })

    it('is hatched, on the map and in the legend', () => {
      renderMap(TWO_BINS)
      expect(hatchedIds()).toContain('BRA')
      expect(hatchedIds()).not.toContain('FRA')
      expect(patternOf(hatches()[0]).tagName).toBe('pattern')
      expect(legendHatches()).toHaveLength(1)
      expect(legendHatches()[0].getAttribute('fill')).toBe(hatches()[0].getAttribute('fill'))
      expect(legendHatches()[0].closest('[data-legend-key="no-data"]')).not.toBeNull()
    })

    it('stays flat in the color the author picks', () => {
      renderMap({ ...TWO_BINS, noDataColor: '#eeeeee' })
      expect(fill('BRA')).toBe('#eeeeee')
      expect(hatches()).toHaveLength(0)
      expect(legendHatches()).toHaveLength(0)
    })

    it('leaves the hatch to the pattern of the author', () => {
      const layers = [{ kind: 'regions', props: TWO_BINS }, { kind: 'pattern', target: 'BRA', props: {} }]
      render(container, DATA, { basemap: 'world-countries', layers })
      expect(hatchedIds()).not.toContain('BRA')
      expect(hatchedIds()).toContain('ARG')
    })

    it('leaves plain land without a hatch', () => {
      renderMap({ value: 'Nope' })
      expect(hatches()).toHaveLength(0)
    })
  })

  it('draws a gradient legend for continuous steps', () => {
    renderMap({ value: 'Rate', steps: 'continuous', legendTitle: 'Cases' })
    const gradient = q('.bc-map__legend linearGradient')
    expect(q('.bc-map__legend rect').getAttribute('fill')).toBe(`url(#${gradient.id})`)
    const texts = [...container.querySelectorAll('.bc-map__legend text')].map(text => text.textContent)
    expect(texts).toEqual(['Cases', '10', '20', 'No data'])
  })

  it('gives the ends of a gradient legend the same decimals', () => {
    const data = { labels: ['FRA', 'DEU', 'ESP'], values: [10, 12.5, 20] }
    renderMap({ steps: 'continuous' }, {}, data)
    const texts = [...container.querySelectorAll('.bc-map__legend text')].map(text => text.textContent)
    expect(texts).toEqual(['10.0', '20.0', 'No data'])
  })

  describe('legend title', () => {
    const title = () => container.querySelector('.bc-map__legend__title')?.textContent
    const renderSource = (props: string) => {
      const source = `chart map { regions { ${props} } data { series = "Rate", "Share" FRA = 1, 3 DEU = 2, 4 } }`
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
    }

    it('is the name of the column by default', () => {
      renderSource('value = "Share"')
      expect(title()).toBe('Share')
    })

    it('is the name of the first column when the layer names none', () => {
      renderSource('')
      expect(title()).toBe('Rate')
    })

    it('is the text of the author', () => {
      renderSource('legendTitle = "Cases"')
      expect(title()).toBe('Cases')
    })

    it('goes away when it is empty', () => {
      renderSource('legendTitle = ""')
      expect(title()).toBeUndefined()
      expect(legendItems()).not.toHaveLength(0)
    })

    it('is left out when the column has no name', () => {
      renderMap({}, {}, { labels: ['FRA', 'DEU'], values: [1, 2] })
      expect(title()).toBeUndefined()
    })
  })

  it('hides the legend when legend = false', () => {
    renderMap(TWO_BINS, { legend: false })
    expect(q('.bc-map__legend').childElementCount).toBe(0)
    expect(plotTransform()).toBe('translate(0,0)')
  })

  it('makes room for the legend and keeps a zoomed map out of it', () => {
    renderMap(TWO_BINS, { zoom: '4' })
    expect(plotTransform()).toMatch(/^translate\(0,[2-9]\d/)
    expect(planeClip()).toMatch(/^url/)
  })

  it.each(['bottom-left', 'bottom-right'] as const)('floats a %s legend over the whole plot, above the notice', (legendPosition) => {
    renderMap(TWO_BINS, { legendPosition })
    expect(plotTransform()).toBe('translate(0,0)')
    const attribute = (selector: string, name: string) => Number(q(selector).getAttribute(name))
    const background = '.bc-map__legend__background'
    const shift = Number(q('.bc-map__legend').getAttribute('transform')!.match(/,(-?\d+)\)/)![1])
    const legendBottom = attribute(background, 'y') + attribute(background, 'height') + shift
    const noticeTop = attribute('.bc-map__notice', 'y') - 11
    expect(legendBottom).toBeLessThanOrEqual(noticeTop)
  })

  it('floats the legend in the corner asked for in the source', () => {
    const source = 'chart map { legendPosition = "bottom-right" regions { } data { FRA = 1 DEU = 2 } }'
    const definition = astToDefinition(parse(source))
    renderChart(container, definition)
    expect(container.querySelector('.bc-map__legend__background')).not.toBeNull()
    expect(plotTransform()).toBe('translate(0,0)')
  })

  it('keeps the legend room clear when the map is also clipped to a region', () => {
    renderMap(TWO_BINS, { clip: 'FRA' })
    const id = planeClip().slice('url(#'.length, -1)
    expect(q(`clipPath[id="${id}"]`).getAttribute('clip-path')).toMatch(/^url/)
  })

  it('uses noDataColor, stroke and strokeWidth props', () => {
    renderMap({ ...TWO_BINS, noDataColor: '#abcdef', stroke: '#123456', strokeWidth: 2 })
    expect(fill('BRA')).toBe('#abcdef')
    expect(region('FRA').getAttribute('stroke')).toBe('#123456')
    expect(region('FRA').getAttribute('stroke-width')).toBe('2')
    expect(legendItems()[2].querySelector('rect')!.getAttribute('fill')).toBe('#abcdef')
  })

  it('colors categories from a text column', () => {
    const textColumns = [{ name: 'Party', values: ['Red', 'Blue', undefined] }]
    renderMap({ value: 'Party' }, {}, { ...DATA, textColumns })
    expect(region('FRA').getAttribute('data-legend-key')).toBe('Red')
    expect(legendItems().map(item => item.textContent)).toEqual(['Red', 'Blue', 'No data'])
  })

  describe('with numbers it cannot read', () => {
    const unread = (values: string[]) => ({ ...DATA, textColumns: [{ name: 'Rate', values }] })

    it.each([
      [['1,234', '3,14', '3,100']],
      [['$1,234', '$7,500', '$3,100']],
    ])('says so for %j and colors no region', (values) => {
      renderMap({ value: 'Rate' }, {}, unread(values))
      expect(notice()).toContain('Column "Rate" has no numbers')
      expect(region('FRA').getAttribute('data-legend-key')).toBe('no-data')
      expect(legendItems().map(item => item.textContent)).toEqual(['No data'])
    })

    it('names the first column when the layer names none', () => {
      renderMap({}, {}, unread(['1,234', '3,14', '3,100']))
      expect(notice()).toContain('Column "Rate" has no numbers')
    })

    it('colors them as categories when asked to', () => {
      renderMap({ value: 'Rate', scale: 'categorical' }, {}, unread(['1,2', '3,4', '5,6']))
      expect(notice()).not.toContain('has no numbers')
      expect(region('FRA').getAttribute('data-legend-key')).toBe('1,2')
    })

    it('keeps ranges and names as categories', () => {
      renderMap({ value: 'Rate' }, {}, unread(['0-10', '10-20', 'high']))
      expect(notice()).not.toContain('has no numbers')
      expect(region('FRA').getAttribute('data-legend-key')).toBe('0-10')
    })
  })

  it('shows the region name and the formatted value in one tooltip, also after a transition', () => {
    const props = { ...TWO_BINS, numberFormat: '|.1f|%' }
    renderMap(props, { tooltips: true })
    renderMap(props, { tooltips: true }, DATA, true)
    const tooltips = document.querySelectorAll('.bc-tooltip')
    expect(tooltips).toHaveLength(1)
    region('FRA').dispatchEvent(new MouseEvent('mouseenter'))
    expect(tooltips[0].textContent).toBe('France: 10.0%')
    region('BRA').dispatchEvent(new MouseEvent('mouseenter'))
    expect(tooltips[0].textContent).toBe('Brazil: No data')
  })

  it('has tooltips unless the chart turns them off', () => {
    const source = (options: string) => `chart map { ${options} regions { } data { FRA = 1 DEU = 2 } }`
    renderChart(container, astToDefinition(parse(source('tooltips = false'))))
    expect(document.querySelectorAll('.bc-tooltip')).toHaveLength(0)
    renderChart(container, astToDefinition(parse(source(''))))
    expect(document.querySelectorAll('.bc-tooltip')).toHaveLength(1)
  })

  describe('labels', () => {
    type Point = [number, number]

    const EUROPE: ChartOptions = { center: '5,48', zoom: '4', legend: false }
    const labels = () => [...container.querySelectorAll('text.bc-map__label')]
    const label = (id: string) => q(`text.bc-map__label[data-label-id="${id}"]`)
    const linesOf = (element: Element) => [...element.querySelectorAll('tspan')].map(line => line.textContent ?? '')

    function positionOf(element: Element): Point {
      return [Number(element.getAttribute('x')), Number(element.getAttribute('y'))]
    }

    function boxOf(element: Element) {
      const [x, y] = positionOf(element)
      const widths = linesOf(element).map(line => measureTextWidth(line, 11))
      const halfWidth = Math.max(...widths) / 2
      const halfHeight = widths.length * 11 / 2
      return { left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight }
    }

    function largestRing(id: string): Point[] {
      const outline = region(id).getAttribute('d')!
      const rings = outline.split('M').slice(1).map((subpath) => {
        const points = subpath.replace('Z', '').split('L')
        return points.map(point => point.split(',').map(Number) as Point)
      })
      const byArea = d3.sort(rings, ring => -Math.abs(d3.polygonArea(ring)))
      return byArea[0]
    }

    it('labels regions at their visual centre and drops the ones that do not fit', () => {
      renderMap({ ...TWO_BINS, labels: 'name' }, EUROPE)
      expect(label('FRA').textContent).toBe('France')
      expect(d3.polygonContains(largestRing('FRA'), positionOf(label('FRA')))).toBe(true)
      expect(labels().length).toBeGreaterThan(3)
      expect(labels().length).toBeLessThan(container.querySelectorAll('path.bc-map__region').length)
      expect(label('LUX')).toBeNull()
      const boxes = labels().map(boxOf)
      const collisions = d3.cross(boxes, boxes).filter(([a, b]) => {
        const overlapsAcross = a.left < b.right && b.left < a.right
        const overlapsDown = a.top < b.bottom && b.top < a.bottom
        return a !== b && overlapsAcross && overlapsDown
      })
      expect(collisions).toEqual([])
    })

    it('moves the label inside a region whose centroid falls outside it', () => {
      renderMap({ labels: 'value' }, { center: '16.5,44.5', zoom: '7', legend: false }, { labels: ['HRV'], values: [7] })
      const croatia = largestRing('HRV')
      expect(d3.polygonContains(croatia, d3.polygonCentroid(croatia))).toBe(false)
      expect(d3.polygonContains(croatia, positionOf(label('HRV')))).toBe(true)
    })

    it('labels = "value" formats with numberFormat; "both" stacks name and value', () => {
      const props = { ...TWO_BINS, numberFormat: '|.1f|%' }
      renderMap({ ...props, labels: 'value' }, EUROPE)
      const values = labels().map(element => element.textContent).sort()
      expect(values).toEqual(['10.0%', '20.0%'])
      renderMap({ ...props, labels: 'both' }, EUROPE)
      expect(linesOf(label('FRA'))).toEqual(['France', '10.0%'])
      expect(linesOf(label('ESP'))).toEqual(['Spain'])
    })

    it('label color contrasts with the region fill', () => {
      renderMap({ ...TWO_BINS, labels: 'name' }, { ...EUROPE, center: '4,46', zoom: '5' })
      const france = label('FRA').getAttribute('fill')
      const germany = label('DEU').getAttribute('fill')
      expect(france).toBe(contrastTextColor(fill('FRA')!))
      expect(germany).toBe(contrastTextColor(fill('DEU')!))
      expect(france).not.toBe(germany)
      expect(label('ESP').getAttribute('fill')).toContain('--bc-map-tile-label')
    })

    it('writes over a faint region in the colors that suit the page', () => {
      renderMap({ ...TWO_BINS, labels: 'name', noDataColor: 'rgba(0,0,0,0.15)' }, EUROPE)
      expect(label('ESP').getAttribute('fill')).toContain('--bc-map-tile-label')
      expect(label('ESP').getAttribute('stroke')).toContain('--bc-map-halo')
    })

    it('labels only the region the map is clipped to', () => {
      renderMap({ ...TWO_BINS, labels: 'name' }, { ...EUROPE, clip: 'FRA' })
      expect(labels().map(element => element.textContent)).toEqual(['France'])
    })

    it('has no labels unless asked', () => {
      renderMap(TWO_BINS, EUROPE)
      expect(labels()).toHaveLength(0)
      renderMap({ ...TWO_BINS, labels: 'none' }, EUROPE)
      expect(labels()).toHaveLength(0)
    })

    it('replaces the codes of a tile basemap instead of covering them', async () => {
      await loadBasemap('us-states-hex')
      renderMap({ labels: 'both' }, { basemap: 'us-states-hex' }, { labels: ['California', 'Texas'], values: [10, 20] })
      expect(container.querySelectorAll('.bc-map__tile-label')).toHaveLength(0)
      expect(labels().map(element => element.textContent)).toContain('CA10')
    })

    describe('under an area', () => {
      const CLOSE: ChartOptions = { ...EUROPE, center: '4,46', zoom: '5' }
      const ZONE: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[-4, 43], [-4, 50], [7, 50], [7, 43], [-4, 43]]] }

      function renderUnder(areas: LayerConfig[]): void {
        const regions = { kind: 'regions', props: { ...TWO_BINS, labels: 'name' } }
        renderMap({}, { ...CLOSE, layers: [regions, ...areas] })
      }

      function area(target: string, color: string, opacity: number): LayerConfig {
        return { kind: 'area', target, props: { fill: color, opacity } }
      }

      function expectGround(id: string, ground: string): void {
        expect(label(id).getAttribute('stroke')).toBe(ground)
        expect(label(id).getAttribute('fill')).toBe(contrastTextColor(ground))
      }

      it('suits the mixed color of the region and the area', () => {
        renderUnder([area('DEU', '#f5d76e', 0.8)])
        const mixed = chroma.mix(fill('DEU')!, '#f5d76e', 0.8, 'rgb').hex()
        expect(contrastTextColor(mixed)).not.toBe(contrastTextColor(fill('DEU')!))
        expectGround('DEU', mixed)
        expectGround('FRA', fill('FRA')!)
      })

      it.each<[string, Record<string, string | number>]>([
        ['none', {}],
        ['none', { opacity: 1 }],
        ['transparent', {}],
        ['transparent', { opacity: 1 }],
      ])('keeps the region color under an area that only has an outline (fill = "%s", %o)', (color, props) => {
        renderUnder([{ kind: 'area', target: 'DEU', props: { fill: color, stroke: '#102030', ...props } }])
        expectGround('DEU', fill('DEU')!)
      })

      it.each([
        ['#f5d76e80', 0.8],
        ['#f5d76e80', 1],
        ['rgba(245, 215, 110, 0.5)', 0.8],
      ])('sees the region through a translucent fill (%s at %d)', (color, opacity) => {
        renderUnder([area('DEU', color, opacity)])
        const alpha = chroma(color).alpha() * opacity
        expectGround('DEU', chroma.mix(fill('DEU')!, '#f5d76e', alpha, 'rgb').hex())
      })

      it('mixes the areas in the order they are drawn', () => {
        renderUnder([area('DEU', '#f5d76e', 0.8), area('DEU', '#102030', 0.5)])
        const first = chroma.mix(fill('DEU')!, '#f5d76e', 0.8, 'rgb').hex()
        expectGround('DEU', chroma.mix(first, '#102030', 0.5, 'rgb').hex())
      })

      it('counts an uploaded geometry that covers the label', () => {
        const { topojson } = importGeometry(JSON.stringify(ZONE))
        const geometry = { kind: 'geometry', target: 'zone', props: { topojson } }
        renderUnder([geometry, { kind: 'area', props: { geometry: 'zone', fill: '#102030', opacity: 0.9 } }])
        expectGround('FRA', chroma.mix(fill('FRA')!, '#102030', 0.9, 'rgb').hex())
        expectGround('DEU', fill('DEU')!)
      })

      it('follows the theme over a region without data, unless the area hides it', () => {
        renderUnder([area('ESP', '#102030', 0.5)])
        expect(label('ESP').getAttribute('fill')).toContain('--bc-map-tile-label')
        expect(label('ESP').getAttribute('stroke')).toContain('--bc-map-halo')
        renderUnder([area('ESP', '#102030', 1)])
        expectGround('ESP', '#102030')
      })
    })

    describe('with symbols', () => {
      const POPULATION: ChartData = {
        labels: ['FRA', 'DEU', 'ESP', 'POL'],
        values: [82, 81, 83, 78],
        series: [{ name: 'Life', values: [82, 81, 83, 78] }, { name: 'Pop', values: [68, 83, 47, 38] }],
      }

      function symbolBoxes() {
        const symbols = [...container.querySelectorAll('g.bc-map__symbol')]
        return symbols.map((symbol) => {
          const [x, y] = symbol.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
          const radius = Number(symbol.querySelector('path')!.getAttribute('d')!.match(/-?[\d.]+/)![0])
          return { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius }
        })
      }

      function renderWithSymbols(options: ChartOptions, symbolProps: Record<string, string | number> = {}): void {
        const layers = [
          { kind: 'regions', props: { value: 'Life', labels: 'name' } },
          { kind: 'symbols', props: { size: 'Pop', ...symbolProps } },
        ]
        renderMap({}, { ...EUROPE, ...options, layers }, POPULATION)
      }

      it.each<[string, ChartOptions, Record<string, string | number>]>([
        ['a map', { zoom: '5' }, {}],
        ['a tilted map', { zoom: '5', tilt: '40' }, {}],
        ['a map with clusters', { zoom: '5' }, { cluster: 40 }],
      ])('moves the labels of %s off the symbols, inside their region', (_, options, symbolProps) => {
        renderWithSymbols(options, symbolProps)
        const boxes = labels().map(boxOf)
        const collisions = d3.cross(boxes, symbolBoxes()).filter(([a, b]) => {
          return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
        })
        expect(collisions).toEqual([])
        expect(label('FRA').textContent).toBe('France')
      })

      it('keeps a moved label inside its region', () => {
        renderWithSymbols({ zoom: '5' })
        expect(d3.polygonContains(largestRing('FRA'), positionOf(label('FRA')))).toBe(true)
      })

      it('leaves out a label without room beside the symbol', () => {
        renderWithSymbols({ zoom: '4' }, { maxSize: 60 })
        expect(container.querySelector('text.bc-map__label[data-label-id="POL"]')).toBeNull()
      })
    })
  })

  describe('between scenes', () => {
    const settleTween = () => new Promise(resolve => setTimeout(resolve, 800))

    function renderScenes(scene: string): () => void {
      const source = `chart map {
        regions { value = "A" steps = "continuous" }
        data {
          series = "A","B","Party"
          "FRA" = 10,30,"Red"
          "DEU" = 20,10,"Blue"
          "ESP" = 30,"","Red"
        }
        scene "next" { ${scene} }
      }`
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      return () => renderChart(container, definition, { sceneIndex: 0, transition: true })
    }

    it('tweens fill and outline together on the same element', async () => {
      const goToScene = renderScenes('zoom = 3 regions { value = "B" }')
      const france = region('FRA')
      const fillBefore = fill('FRA')
      const outlineBefore = france.getAttribute('d')
      goToScene()
      expect(region('FRA')).toBe(france)
      expect(fill('FRA')).toBe(fillBefore)
      await settleTween()
      expect(region('FRA')).toBe(france)
      expect(fill('FRA')).not.toBe(fillBefore)
      expect(france.getAttribute('d')).not.toBe(outlineBefore)
    })

    it('never passes through a broken color on the way to no data', () => {
      const goToScene = renderScenes('regions { value = "B" }')
      goToScene()
      expect(fill('ESP')).toBe('var(--bc-map-no-data, #bdbdb9)')
    })

    it('keeps a category named like a color as the legend key', async () => {
      const goToScene = renderScenes('regions { value = "Party" }')
      goToScene()
      await settleTween()
      expect(region('FRA').getAttribute('data-legend-key')).toBe('Red')
    })

    it('goes back to plain land when a scene hides the layer', async () => {
      const goToScene = renderScenes('regions { visible = false }')
      goToScene()
      await settleTween()
      expect(fill('FRA')).toContain('--bc-map-land')
      expect(region('FRA').hasAttribute('data-legend-key')).toBe(false)
      expect(region('BRA').classList.contains('bc-map__region--no-data')).toBe(false)
    })
  })
})
