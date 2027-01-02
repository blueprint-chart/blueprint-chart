import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { AnnotationKind, AnnotationLineStyle, CompassDirection } from '../../../enums'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { contrastTextColor } from '../../contrast'
import { measureTextWidth } from '../../text-measure'
import type { AnnotationConfig, ChartData, ChartOptions, LayerConfig, PointAnnotationConfig } from '../../types'
import { annotationAnchor } from './annotations'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { setReaderView } from './interaction'
import { render } from './map'
import { controlClock, sceneChangeMs, settleMap, stubTileServer } from './test-helpers'
import { TILE_STYLES } from './tiles/tile-style'

type Point = [number, number]

const NO_DATA: ChartData = { labels: [], values: [] }
const PARIS: Point = [2.35, 48.85]
const TEXT_PX = 12
const FRANCE_VIEW = { projection: 'mercator', center: '2.35,48.85', zoom: '5' }

let lastContext: MapContext

function annotation(target: string, props: Partial<PointAnnotationConfig> = {}): AnnotationConfig {
  return { kind: AnnotationKind.Point, target, text: `About ${target}`, ...props }
}

describe('map annotations', () => {
  let container: HTMLElement

  const q = (selector: string) => container.querySelector(selector)!
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const texts = () => all('.bc-map__overlay .bc-annotation-text')
  const textContents = () => texts().map(text => text.textContent)
  const refs = () => all('circle.bc-map__annotation-ref')
  const refNumbers = () => all('.bc-map__annotation-refs text').map(text => text.textContent)
  const listItems = () => all('ol.bc-map__annotation-list > li').map(item => item.textContent)
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''

  function numbersIn(value: string | null): number[] {
    return value!.match(/-?[\d.]+/g)!.map(Number)
  }

  function positionOf(element: Element, [x, y] = ['x', 'y']): Point {
    return [Number(element.getAttribute(x)), Number(element.getAttribute(y))]
  }

  function positionOfRef(ref: Element): Point {
    const [x, y] = numbersIn(ref.parentElement!.getAttribute('transform'))
    return [x, y]
  }

  function expectNear([x, y]: Point, [expectedX, expectedY]: Point): void {
    expect(x).toBeCloseTo(expectedX, 3)
    expect(y).toBeCloseTo(expectedY, 3)
  }

  /** Of a text on one line. */
  function boxOf(text: Element, heightAbove: number) {
    const [x, y] = positionOf(text)
    const width = measureTextWidth(text.textContent!, TEXT_PX)
    const shift = { start: 0, middle: width / 2, end: width }[text.getAttribute('text-anchor')!]!
    const top = y - heightAbove
    return { left: x - shift, right: x - shift + width, top, bottom: top + TEXT_PX }
  }

  function draw(annotations: AnnotationConfig[], options: ChartOptions = {}, transition = false): void {
    render(container, NO_DATA, { basemap: 'world-countries', annotations, ...options }, transition)
  }

  /** Coordinates of a pixel of the last map. */
  function lonLatAt(point: Point): string {
    return lastContext.projection.invert!(point)!.join(',')
  }

  function resizeTo(width: number): void {
    container.dataset.bcContentWidth = String(width)
    container.dataset.bcContentHeight = '400'
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    registerMapLayer('test-context', (ctx) => {
      lastContext = ctx
    }, 90, true)
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  it('anchors to a coordinate target', () => {
    draw([annotation('2.35,48.85', { showCircle: true, anchorDirection: CompassDirection.E })])
    const anchor = annotationAnchor(lastContext, '2.35,48.85')!
    expect(anchor).toEqual(lastContext.project(PARIS))
    // The plugin stands 2 px off the anchor.
    expectNear(positionOf(q('.bc-annotation-circle'), ['cx', 'cy']), [anchor[0] + 2, anchor[1]])
  })

  it('anchors to a region by code or name, at its visual centre', () => {
    draw([])
    const anchor = annotationAnchor(lastContext, 'FRA')!
    expect(annotationAnchor(lastContext, 'France')).toEqual(anchor)
    const [lon, lat] = lastContext.projection.invert!(anchor)!
    // Mainland France, not the middle of France and Guiana.
    expect(lon).toBeGreaterThan(0)
    expect(lon).toBeLessThan(5)
    expect(lat).toBeGreaterThan(44)
    expect(lat).toBeLessThan(49)
  })

  it('draws the text, line and arrow with the existing options', () => {
    draw([annotation('FRA', {
      text: 'Highest rate',
      anchorDirection: CompassDirection.E,
      showArrow: true,
      lineStyle: AnnotationLineStyle.CurveLeft,
      textOffsetX: 50,
      textOffsetY: 30,
    })])
    const [x, y] = annotationAnchor(lastContext, 'FRA')!
    const [text] = texts()
    expect(text.textContent).toBe('Highest rate')
    expect(text.getAttribute('text-anchor')).toBe('start')
    expectNear(positionOf(text), [x + 2 + 50, y + 30 - 4])
    const line = q('.bc-annotation-line')
    expect(line.getAttribute('data-line-style')).toBe(AnnotationLineStyle.CurveLeft)
    expect(line.getAttribute('marker-end')).toMatch(/^url/)
    expectNear(positionOf(line, ['data-line-to-x', 'data-line-to-y']), [x + 2, y])
  })

  it.each<[string, Partial<PointAnnotationConfig>, Point]>([
    ['at its usual place', {}, [-42, -42]],
    ['where the author put it', { textOffsetX: 50, textOffsetY: 30 }, [50, 30]],
  ])('links the text to its place with a line, %s', (_, props, [offsetX, offsetY]) => {
    draw([annotation('COD', props)])
    const [x, y] = annotationAnchor(lastContext, 'COD')!
    expectNear(positionOf(texts()[0]), [x + offsetX, y - 2 + offsetY - 4])
    const line = q('.bc-annotation-line')
    expectNear(positionOf(line, ['data-line-to-x', 'data-line-to-y']), [x, y - 2])
    expect(line.hasAttribute('marker-end')).toBe(false)
  })

  it('draws no line when it is turned off', () => {
    draw([annotation('FRA', { showLine: false })])
    expect(texts()).toHaveLength(1)
    expect(all('.bc-annotation-line')).toHaveLength(0)
  })

  it.each([
    ['', 0],
    ['showLine = true', 1],
    ['showArrow = true', 1],
  ])('draws no line from a text on its place, unless asked to (%j)', (property, count) => {
    const source = `chart map { annotation "FRA" { text = "On France" textOffsetX = 0 textOffsetY = 0 ${property} } }`
    renderChart(container, astToDefinition(parse(source)))
    expect(textContents()).toEqual(['On France'])
    expect(all('.bc-annotation-line')).toHaveLength(count)
  })

  describe('on a tile grid', () => {
    const TILE_CODE_SELECTOR = '.bc-map__tile-label[data-emphasis-id="FRA"]'
    /** Half of the outline, around the line and its end. */
    const OUTLINE_REACH = 2.5

    function drawTiles(props: Partial<PointAnnotationConfig>): void {
      draw([annotation('FRA', props)], { basemap: 'world-countries-tiles' })
    }

    beforeEach(async () => {
      await loadBasemap('world-countries-tiles')
    })

    it.each<[string, Partial<PointAnnotationConfig>]>([
      ['from its usual place', {}],
      ['from the side', { textOffsetX: 80, textOffsetY: 0 }],
      ['from below, with an arrow', { textOffsetX: 0, textOffsetY: 60, showArrow: true }],
    ])('stops the line before the code of the tile, %s', (_, props) => {
      drawTiles(props)
      const code = q(TILE_CODE_SELECTOR)
      const [x, y] = positionOf(code)
      const fontSize = parseFloat(code.getAttribute('font-size')!)
      const halfWidth = measureTextWidth(code.textContent!, fontSize) / 2
      const halfHeight = fontSize * 0.75 / 2
      const [toX, toY] = positionOf(q('.bc-annotation-line'), ['data-line-to-x', 'data-line-to-y'])
      const gap = Math.max(Math.abs(toX - x) - halfWidth, Math.abs(toY - y) - halfHeight)
      expect(gap).toBeGreaterThanOrEqual(OUTLINE_REACH)
      expect(gap).toBeLessThan(6)
    })

    it('draws no line from a text next to the code', () => {
      drawTiles({ textOffsetX: 1, textOffsetY: 1 })
      expect(texts()).toHaveLength(1)
      expect(all('.bc-annotation-line')).toHaveLength(0)
    })
  })

  describe('on a place with a symbol', () => {
    const RADIUS = 30
    const SQUARE_HALF_SIDE = RADIUS * Math.sqrt(Math.PI) / 2
    /** Half of the outline of the line, which would cut the edge of the symbol. */
    const OUTLINE_REACH = 2.5
    const MAX_GAP = 6
    const FROM_THE_SIDE = { textOffsetX: 120, textOffsetY: 0 }

    function drawSymbols(props: Partial<PointAnnotationConfig>, layerProps: Record<string, string> = {}, target = 'FRA', zoom = '5'): void {
      const data = { labels: ['FRA', 'BEL'], values: [100, 1] }
      const layers = [{ kind: 'symbols', props: { maxSize: String(RADIUS), ...layerProps } }]
      render(container, data, { basemap: 'world-countries', ...FRANCE_VIEW, zoom, layers, annotations: [annotation(target, props)] })
    }

    function lineEnd(): Point {
      return positionOf(q('.bc-annotation-line'), ['data-line-to-x', 'data-line-to-y'])
    }

    /** From the middle of the only symbol. */
    function distanceToSymbol(): number {
      expect(all('g.bc-map__symbol')).toHaveLength(1)
      const [x, y] = numbersIn(q('g.bc-map__symbol').getAttribute('transform'))
      const [toX, toY] = lineEnd()
      return Math.hypot(toX - x, toY - y)
    }

    function offsetOfLineEnd(target: string): Point {
      const [x, y] = annotationAnchor(lastContext, target)!
      const [toX, toY] = lineEnd()
      return [toX - x, toY - y]
    }

    function expectAtEdge(gap: number): void {
      expect(gap).toBeGreaterThanOrEqual(OUTLINE_REACH)
      expect(gap).toBeLessThan(MAX_GAP)
    }

    it.each<[string, Partial<PointAnnotationConfig>]>([
      ['from the side', FROM_THE_SIDE],
      ['from above, with an arrow', { textOffsetX: -60, textOffsetY: -60, showArrow: true }],
      ['with a circle smaller than the symbol', { ...FROM_THE_SIDE, showCircle: true }],
    ])('stops the line at the edge of the symbol, %s', (_, props) => {
      drawSymbols(props)
      const [dx, dy] = offsetOfLineEnd('FRA')
      expectAtEdge(Math.hypot(dx, dy) - RADIUS)
    })

    it('stops the line at the edge of a square', () => {
      drawSymbols(FROM_THE_SIDE, { shape: 'square' })
      const [dx] = offsetOfLineEnd('FRA')
      expectAtEdge(dx - SQUARE_HALF_SIDE)
    })

    it('stops the line at the edge of a cluster that holds the place', () => {
      drawSymbols({ textOffsetX: 150, textOffsetY: 0 }, { cluster: '50' }, 'BEL', '2')
      expectAtEdge(distanceToSymbol() - RADIUS)
    })

    it('stops the line at the edge of a symbol beside the middle of the region', () => {
      const series = [{ name: 'lon', values: [-3.7] }, { name: 'lat', values: [40.4] }, { name: 'size', values: [3] }]
      const data = { labels: ['Madrid'], values: [-3.7], series }
      const layers = [{ kind: 'symbols', props: { at: 'lonlat', lon: 'lon', lat: 'lat', size: 'size', maxSize: String(RADIUS) } }]
      const annotations = [annotation('ESP', FROM_THE_SIDE)]
      render(container, data, { basemap: 'world-countries', center: '-3,40', zoom: '4', layers, annotations })
      expectAtEdge(distanceToSymbol() - RADIUS)
    })

    it.each(['BEL', '4.6,50.6'])('goes on to a place that is only covered by the symbol of another (%s)', (target) => {
      const data = { labels: ['FRA'], values: [100] }
      const layers = [{ kind: 'symbols', props: { maxSize: '50' } }]
      render(container, data, { basemap: 'world-countries', ...FRANCE_VIEW, zoom: '3', layers, annotations: [annotation(target)] })
      expect(distanceToSymbol()).toBeLessThan(50)
      expectNear(offsetOfLineEnd(target), [0, -2])
    })

    it('draws no line from a text on the symbol', () => {
      drawSymbols({ textOffsetX: 10, textOffsetY: 10 })
      expect(texts()).toHaveLength(1)
      expect(all('.bc-annotation-line')).toHaveLength(0)
    })
  })

  it('draws no line from an annotation without a text', () => {
    draw([annotation('FRA', { text: '', showCircle: true })])
    expect(all('.bc-annotation-circle')).toHaveLength(1)
    expect(all('.bc-annotation-line')).toHaveLength(0)
  })

  it('outlines the line, arrow and circle, which cross regions of any color', () => {
    draw([annotation('FRA', { showArrow: true, showCircle: true })])
    const halo = texts()[0].getAttribute('stroke')
    for (const name of ['line', 'circle']) {
      const mark = q(`.bc-annotation-${name}`)
      const outline = q(`.bc-annotation-${name}-halo`)
      expect(mark.getAttribute('stroke')).toBe('currentColor')
      expect(outline.getAttribute('stroke')).toBe(halo)
      expect(Number(outline.getAttribute('stroke-width'))).toBeGreaterThan(Number(mark.getAttribute('stroke-width')))
      expect(outline.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    const arrowStrokes = ['line-halo', 'line'].map((name) => {
      const id = q(`.bc-annotation-${name}`).getAttribute('marker-end')!.slice('url('.length, -1)
      return q(`${id} path`).getAttribute('stroke')
    })
    expect(arrowStrokes).toEqual([halo, 'currentColor'])
  })

  it('keeps the authored color of a line', () => {
    draw([annotation('FRA', { showArrow: true, circleColor: '#c00' })])
    expect(q('.bc-annotation-line').getAttribute('stroke')).toBe('#c00')
  })

  it('does not share its arrows with another map, whose theme may differ', () => {
    const arrow = () => q('.bc-annotation-line').getAttribute('marker-end')
    draw([annotation('FRA', { showArrow: true })])
    const first = arrow()
    draw([annotation('FRA', { showArrow: true })])
    expect(arrow()).toBe(first)
    container = document.createElement('div')
    document.body.append(container)
    draw([annotation('FRA', { showArrow: true })])
    expect(arrow()).not.toBe(first)
  })

  it.each([
    ['moves', 'a'],
    ['enters', 'b'],
  ])('the outline of a line follows it when it %s between scenes', (_, key) => {
    const props = { showArrow: true, showCircle: true }
    draw([annotation('FRA', { ...props, key: 'a' })])
    draw([annotation('FRA', { ...props, key })], FRANCE_VIEW, true)
    const group = q(`[data-annotation-id="${key}"]`)
    const line = group.querySelector('.bc-annotation-line')!
    const lineOutline = group.querySelector('.bc-annotation-line-halo')!
    const [toX, toY] = positionOf(line, ['data-line-to-x', 'data-line-to-y'])
    expect(line.getAttribute('d')).not.toContain(`L ${toX} ${toY}`)
    expect(lineOutline.getAttribute('d')).toBe(line.getAttribute('d'))
    const circle = group.querySelector<SVGElement>('.bc-annotation-circle')!
    const circleOutline = group.querySelector<SVGElement>('.bc-annotation-circle-halo')!
    expect(circleOutline.getAttribute('transform')).toBe(circle.getAttribute('transform'))
    expect(circleOutline.style.transition).toBe(circle.style.transition)
  })

  it('adds nothing to a map without annotations', () => {
    draw([])
    expect(all('.bc-annotations, marker, ol')).toHaveLength(0)
  })

  it('outlines the text with the background of a dark export, which has no stylesheet', () => {
    container.style.backgroundColor = '#1c1c1c'
    draw([annotation('FRA')])
    expect(texts()[0].getAttribute('stroke')).toBe('var(--bc-map-halo, rgb(28, 28, 28))')
  })

  describe('over a ground of another color than the page', () => {
    const PAGE_HALO = 'var(--bc-map-halo, #fff)'
    const SAHEL_VIEW: ChartOptions = { center: '9,17', zoom: '4', layers: [{ kind: 'regions', props: {} }] }
    const SAHEL: ChartData = { labels: ['NER', 'TCD'], values: [1, 9] }
    const ON_TARGET = { textOffsetX: 0, textOffsetY: 0, showLine: true, showArrow: true, showCircle: true }

    const strokeOf = (name: string) => q(`.bc-annotation-${name}`).getAttribute('stroke')
    const fillOf = (id: string) => q(`path.bc-map__region[data-region-id="${id}"]`).getAttribute('fill')!
    const arrowOf = (name: string) => q(`.bc-annotation-${name}`).getAttribute('marker-end')!.slice('url('.length, -1)
    const arrowColorOf = (name: string) => q(`${arrowOf(name)} path`).getAttribute('stroke')
    const gradientOf = (name: string) => strokeOf(name)!.slice('url('.length, -1)

    /** The colors of a line, from its text to its target. */
    function colorsAlong(name: string): string[] {
      const stroke = strokeOf(name)!
      if (!stroke.startsWith('url(')) {
        return [stroke]
      }
      const colors = all(`${gradientOf(name)} stop`).map(stop => stop.getAttribute('stop-color')!)
      return colors.filter((color, index) => color !== colors[index - 1])
    }

    function drawSahel(props: Partial<PointAnnotationConfig>, target = 'NER', options: ChartOptions = {}, transition = false): void {
      render(container, SAHEL, { basemap: 'world-countries', ...SAHEL_VIEW, annotations: [annotation(target, props)], ...options }, transition)
    }

    it.each(['NER', 'TCD'])('outlines the text and the line with the color of the region under the text (%s)', (id) => {
      drawSahel(ON_TARGET, id)
      const fill = fillOf(id)
      const color = contrastTextColor(fill)
      expect(texts()[0].getAttribute('fill')).toBe(color)
      expect(['text', 'line-halo', 'circle-halo'].map(strokeOf)).toEqual([fill, fill, fill])
      expect(['line', 'circle'].map(strokeOf)).toEqual([color, color])
      expect(q(`${arrowOf('line')} path`).getAttribute('stroke')).toBe(color)
      expect(q(`${arrowOf('line-halo')} path`).getAttribute('stroke')).toBe(fill)
    })

    it('goes by the place of the text, not of the target', () => {
      const overTheSea = { textOffsetX: -50, textOffsetY: 185 }
      drawSahel({ ...ON_TARGET, ...overTheSea })
      expect(strokeOf('text')).toBe(PAGE_HALO)
      expect(colorsAlong('line-halo')[0]).toBe(PAGE_HALO)
      expect(colorsAlong('line')[0]).toBe('currentColor')
    })

    describe('when a line crosses regions', () => {
      const FROM_NIGER = { ...ON_TARGET, textOffsetX: -110 }

      it.each(Object.values(AnnotationLineStyle))('takes the colors of each region in turn (%s)', (lineStyle) => {
        drawSahel({ ...FROM_NIGER, lineStyle }, 'TCD')
        const fills = [fillOf('NER'), fillOf('TCD')]
        expect(colorsAlong('line-halo')).toEqual(fills)
        expect(colorsAlong('line')).toEqual(fills.map(contrastTextColor))
      })

      it('changes color at the border', () => {
        drawSahel(FROM_NIGER, 'TCD')
        const gradient = q(gradientOf('line-halo'))
        const [x1, x2] = ['x1', 'x2'].map(name => Number(gradient.getAttribute(name)))
        const offsets = [...gradient.querySelectorAll('stop')].map(stop => Number(stop.getAttribute('offset')))
        expect(offsets[1]).toBe(offsets[2])
        const [lon] = lonLatAt([x1 + (x2 - x1) * offsets[1], lastContext.height / 2]).split(',').map(Number)
        expect(lon).toBeGreaterThan(13)
        expect(lon).toBeLessThan(16)
      })

      it('gives its arrow and circle the colors of the region they are on', () => {
        drawSahel(FROM_NIGER, 'TCD')
        const fill = fillOf('TCD')
        const color = contrastTextColor(fill)
        expect(['circle', 'circle-halo'].map(strokeOf)).toEqual([color, fill])
        expect(['line', 'line-halo'].map(arrowColorOf)).toEqual([color, fill])
      })

      it('keeps the color the author gave to the line', () => {
        drawSahel({ ...FROM_NIGER, circleColor: '#c00' }, 'TCD')
        expect(['line', 'circle'].map(strokeOf)).toEqual(['#c00', '#c00'])
        expect(colorsAlong('line-halo')).toEqual([fillOf('NER'), fillOf('TCD')])
      })

      it('keeps the colors of a line and its arrow while it leaves', () => {
        drawSahel({ ...FROM_NIGER, key: 'a' }, 'TCD')
        const colors = ['line', 'line-halo'].map(name => [colorsAlong(name), arrowColorOf(name)])
        drawSahel({}, 'NER', { annotations: [] }, true)
        expect(['line', 'line-halo'].map(name => [colorsAlong(name), arrowColorOf(name)])).toEqual(colors)
      })
    })

    it('outlines a text with a color of its own with the color of the region under it', () => {
      drawSahel({ ...ON_TARGET, textColor: '#7b1fa2' })
      expect(texts()[0].getAttribute('fill')).toBe('#7b1fa2')
      expect(strokeOf('text')).toBe(fillOf('NER'))
    })

    it.each([
      ['purple on a dark region', 'TCD', '#7b1fa2', '#fff'],
      ['white on a pale region', 'NER', '#ffffff', '#333'],
      ['white on a region without data', 'NGA', '#ffffff', '#333'],
    ])('sets a text apart from a region of a close color (%s)', (_, target, textColor, outline) => {
      drawSahel({ ...ON_TARGET, textColor }, target)
      expect(texts()[0].getAttribute('fill')).toBe(textColor)
      expect(strokeOf('text')).toBe(outline)
    })

    it('goes by the theme for a text on a region without data', () => {
      container.style.setProperty('--bc-map-no-data', '#5a5a5a')
      drawSahel({ ...ON_TARGET, textColor: '#7b1fa2' }, 'NGA')
      expect(strokeOf('text')).toBe('#fff')
      drawSahel({ ...ON_TARGET, textColor: '#ffffff' }, 'NGA')
      expect(strokeOf('text')).toBe(fillOf('NGA'))
    })

    it('keeps the thin outline of a text whose color cannot be read', () => {
      drawSahel({ ...ON_TARGET, textColor: 'notacolor' })
      expect(strokeOf('text')).toBe(fillOf('NER'))
    })

    it('adds no outline to a text that has none', () => {
      drawSahel({ ...ON_TARGET, textColor: '#7b1fa2', textOutline: false })
      expect(strokeOf('text')).toBeNull()
    })

    it('outlines a line with a color of its own with the color of the region under it', () => {
      drawSahel({ ...ON_TARGET, circleColor: '#c00' })
      const fill = fillOf('NER')
      expect(['line', 'circle', 'line-halo', 'circle-halo'].map(strokeOf)).toEqual(['#c00', '#c00', fill, fill])
      expect(['line', 'line-halo'].map(arrowColorOf)).toEqual(['#c00', fill])
    })

    it('outlines the text and the line with the color of a region without data, which follows the theme', () => {
      drawSahel(ON_TARGET, 'NGA')
      const fill = fillOf('NGA')
      const color = 'var(--bc-map-tile-label, #333)'
      expect(fill).toContain('--bc-map-no-data')
      expect(texts()[0].getAttribute('fill')).toBe(color)
      expect(['text', 'line-halo', 'circle-halo'].map(strokeOf)).toEqual([fill, fill, fill])
      expect(['line', 'circle'].map(strokeOf)).toEqual([color, color])
      expect(q(`${arrowOf('line-halo')} path`).getAttribute('stroke')).toBe(fill)
    })

    it('matches a line to the region under its own start when the text spills over another', () => {
      const text = 'A long text that starts on Niger and spills over Chad'
      drawSahel({ ...ON_TARGET, text, maxWidth: 400, textOffsetX: 20 })
      const fill = fillOf('NER')
      expect(strokeOf('text')).toBe(fillOf('TCD'))
      expect(['line-halo', 'circle-halo'].map(strokeOf)).toEqual([fill, fill])
      expect(strokeOf('line')).toBe(contrastTextColor(fill))
    })

    it('ignores the color of a region faded by a highlight', () => {
      const highlights = [{ target: 'Niger' }]
      drawSahel(ON_TARGET, 'TCD', { highlights })
      expect(['text', 'line-halo'].map(strokeOf)).toEqual([PAGE_HALO, PAGE_HALO])
      drawSahel(ON_TARGET, 'NER', { highlights })
      expect(['text', 'line-halo'].map(strokeOf)).toEqual([fillOf('NER'), fillOf('NER')])
    })

    it('works on a planar basemap', async () => {
      await loadBasemap('us-states-hex')
      const data = { labels: ['CO', 'KS'], values: [1, 9] }
      const layers = [{ kind: 'regions', props: {} }]
      render(container, data, { basemap: 'us-states-hex', layers, annotations: [annotation('CO', { ...ON_TARGET, text: 'A' })] })
      expect(strokeOf('text')).toBe(fillOf('08'))
    })

    it('also suits a free note', () => {
      drawSahel({}, 'NER', { annotations: [{ kind: AnnotationKind.Free, text: 'A note', x: '50%', y: '50%' }] })
      expect(strokeOf('text')).toBe(fillOf('NER'))
    })

    it('takes the colors of the tiles', async () => {
      stubTileServer()
      onTestFinished(() => {
        vi.unstubAllGlobals()
      })
      draw([annotation('FRA', ON_TARGET)], { ...FRANCE_VIEW, tiles: 'dark' })
      await settleMap(container)
      const { labelColor, background } = TILE_STYLES.dark
      expect(texts()[0].getAttribute('fill')).toBe(labelColor)
      expect(['text', 'line', 'line-halo'].map(strokeOf)).toEqual([background, labelColor, background])
    })

    it('a line keeps its arrow while it leaves', () => {
      drawSahel({ ...ON_TARGET, key: 'a' })
      drawSahel({}, 'NER', { annotations: [] }, true)
      expect(q(arrowOf('line'))).not.toBeNull()
      expect(q(arrowOf('line-halo'))).not.toBeNull()
    })
  })

  it('reads the annotations of the DSL', () => {
    const source = 'chart map { annotation "FRA" { text = "Highest rate" anchorDirection = "NE" showArrow = true } }'
    renderChart(container, astToDefinition(parse(source)))
    expect(textContents()).toEqual(['Highest rate'])
    expect(all('.bc-annotation-line[marker-end]')).toHaveLength(1)
  })

  it('free notes keep working on maps', () => {
    draw([{ kind: AnnotationKind.Free, text: 'A note', x: '50%', y: '25%' }])
    expect(textContents()).toEqual(['A note'])
    expectNear(positionOf(texts()[0]), [lastContext.width / 2, lastContext.height / 4])
  })

  it('an annotation whose target cannot be resolved is skipped with a notice', () => {
    draw([annotation('Atlantis'), annotation('FRA')])
    expect(textContents()).toEqual(['About FRA'])
    expect(notice()).toBe('Annotation target "Atlantis" not found')
  })

  it('an annotation with coordinates is skipped with a notice on a planar basemap', async () => {
    await loadBasemap('us-states-hex')
    draw([annotation('2.35,48.85'), annotation('CA')], { basemap: 'us-states-hex' })
    expect(textContents()).toEqual(['About CA'])
    expect(notice()).toBe('Annotations placed by coordinates need a geographic basemap')
  })

  it.each<[string, ChartOptions, string]>([
    ['far away', FRANCE_VIEW, 'JPN'],
    ['behind the globe', { projection: 'orthographic', center: '0,0' }, '180,0'],
    ['out of the clip region', { clip: 'FRA' }, 'DEU'],
  ])('an annotation anchored outside the current view is hidden, not drawn at the edge (%s)', (_, view, target) => {
    draw([annotation(target)], view)
    expect(texts()).toHaveLength(0)
    expect(notice()).toBe('')
  })

  it('an annotation anchored just off the edge is hidden', () => {
    draw([], FRANCE_VIEW)
    const [beyond, within] = [-10, 10].map(x => lonLatAt([x, 200]))
    draw([annotation(beyond, { text: 'Beyond' }), annotation(within, { text: 'Within' })], FRANCE_VIEW)
    expect(textContents()).toEqual(['Within'])
  })

  it('annotations follow the view between scenes', async () => {
    onTestFinished(() => {
      vi.restoreAllMocks()
    })
    const advance = controlClock()
    const scenes = 'scene "Zoom" { center = "10,45" zoom = 4 } scene "Away" { center = "140,35" zoom = 5 }'
    const source = `chart map { annotation "FRA" { text = "Rate" repeat = true } ${scenes} }`
    const definition = astToDefinition(parse(source))
    renderChart(container, definition)
    const before = positionOf(texts()[0])
    renderChart(container, definition, { sceneIndex: 0, transition: true })
    await advance(sceneChangeMs(container) + 100)
    const [x, y] = annotationAnchor(lastContext, 'FRA')!
    expect(texts()).toHaveLength(1)
    expect(positionOf(texts()[0])).not.toEqual(before)
    expectNear(positionOf(texts()[0]), [x - 42, y - 48])
    renderChart(container, definition, { sceneIndex: 1, transition: true })
    await advance(sceneChangeMs(container) + 100)
    expect(texts()).toHaveLength(0)
  })

  it('annotations follow the tilt', () => {
    draw([])
    const tilted: MapContext = { ...lastContext, project: ([lon, lat]) => [lon + 100, lat / 2] }
    expect(annotationAnchor(tilted, '2.35,48.85')).toEqual([102.35, 24.425])
  })

  it('labels of other layers avoid annotation text', () => {
    const layers = [{ kind: 'marker', target: 'Paris', props: { at: '2.35,48.85' } }]
    draw([], { layers })
    expect(q('.bc-map__marker-labels text').getAttribute('text-anchor')).toBe('start')
    // Covers the preferred side of the marker.
    draw([annotation('2.35,48.85', { text: 'Covering', textOffsetX: 8, textOffsetY: 8 })], { layers })
    const label = boxOf(q('.bc-map__marker-labels text'), TEXT_PX / 2)
    const text = boxOf(texts()[0], TEXT_PX)
    const isAcross = label.left < text.right && text.left < label.right
    const isDown = label.top < text.bottom && text.top < label.bottom
    expect(isAcross && isDown).toBe(false)
    expect(all('.bc-annotation-text')).toHaveLength(1)
  })

  it('neither shows nor makes room for what a zoomed map draws out of sight', () => {
    const proto = SVGElement.prototype as unknown as { getBBox?: () => object }
    // As a browser measures it: clipped shapes count.
    proto.getBBox = () => ({ x: -50, y: -50, width: 1000, height: 1000 })
    try {
      draw([annotation('FRA')], FRANCE_VIEW)
      const svg = q('svg.bc-map') as SVGSVGElement
      expect(texts()).toHaveLength(1)
      expect(svg.style.overflow).toBe('')
      expect(svg.hasAttribute('viewBox')).toBe(false)
    }
    finally {
      delete proto.getBBox
    }
  })

  it('keeps the whole text in the plot when its anchor is close to the edge', () => {
    draw([], FRANCE_VIEW)
    const target = lonLatAt([20, 20])
    draw([annotation(target, { text: 'Highest rate in the EU' })], FRANCE_VIEW)
    const box = boxOf(texts()[0], TEXT_PX)
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.top).toBeGreaterThanOrEqual(0)
  })

  describe('on a container narrower than 480 px', () => {
    beforeEach(() => resizeTo(360))

    it('annotations become a numbered list below the map with numbered dots at their anchors', () => {
      draw([annotation('FRA', { text: 'Highest rate' }), annotation('BRA', { text: 'Lowest rate' })])
      expect(texts()).toHaveLength(0)
      expect(refs()).toHaveLength(2)
      expect(refNumbers()).toEqual(['1', '2'])
      expectNear(positionOfRef(refs()[1]), annotationAnchor(lastContext, 'BRA')!)
      expect(listItems()).toEqual(['Highest rate', 'Lowest rate'])
      const order = q('svg.bc-map').compareDocumentPosition(q('ol.bc-map__annotation-list'))
      expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    describe('on a small region', () => {
      const RADIUS = 9
      const MAX_LINE = 20
      const REGIONS: LayerConfig = { kind: 'regions', props: {} }

      const lines = () => all('.bc-map__annotation-ref-line').filter(line => line.hasAttribute('d'))
      const distance = ([x1, y1]: Point, [x2, y2]: Point) => Math.hypot(x1 - x2, y1 - y2)

      function outlineOf(id: string): Point[] {
        const region = q(`path.bc-map__region[data-region-id="${id}"]`)
        const numbers = numbersIn(region.getAttribute('d'))
        return numbers.flatMap((x, index): Point[] => index % 2 === 0 ? [[x, numbers[index + 1]]] : [])
      }

      function endOfLine(): Point {
        const [x, y] = positionOfRef(refs()[0])
        const [dx, dy] = numbersIn(lines()[0].getAttribute('d')).slice(-2)
        return [x + dx, y + dy]
      }

      function drawAfrica(targets: string[], layer = REGIONS): void {
        const data = { labels: ['NGA', 'BRA'], values: [54, 76] }
        const annotations = targets.map(target => annotation(target))
        render(container, data, { basemap: 'world-countries', annotations, layers: [layer] })
      }

      it('puts the dot beside the region, with a short line to it', () => {
        drawAfrica(['NGA'])
        const dot = positionOfRef(refs()[0])
        const gaps = outlineOf('NGA').map(point => distance(point, dot))
        expect(Math.min(...gaps)).toBeGreaterThan(RADIUS)
        expect(lines()).toHaveLength(1)
        const length = distance(endOfLine(), dot) - RADIUS
        expect(length).toBeGreaterThan(0)
        expect(length).toBeLessThan(MAX_LINE)
        const anchor = annotationAnchor(lastContext, 'NGA')!
        expect(distance(endOfLine(), anchor)).toBeLessThan(RADIUS)
      })

      it('leaves the dot on a large region, without a line', () => {
        drawAfrica(['BRA'])
        expectNear(positionOfRef(refs()[0]), annotationAnchor(lastContext, 'BRA')!)
        expect(lines()).toHaveLength(0)
      })

      it('keeps the dots of neighbors apart and off the place of each other', () => {
        const targets = ['NGA', 'CMR', 'GHA']
        drawAfrica(targets)
        const dots = refs().map(positionOfRef)
        const anchors = targets.map(target => annotationAnchor(lastContext, target)!)
        expect(dots).toHaveLength(3)
        for (const dot of dots) {
          const others = dots.filter(other => other !== dot)
          const toOthers = others.map(other => distance(dot, other))
          const toAnchors = anchors.map(anchor => distance(dot, anchor))
          expect(Math.min(...toOthers)).toBeGreaterThanOrEqual(2 * RADIUS)
          expect(Math.min(...toAnchors)).toBeGreaterThan(RADIUS)
        }
      })

      it('puts the dot beside the symbol of the region too', () => {
        drawAfrica(['NGA'], { kind: 'symbols', props: { maxSize: '16' } })
        const symbol = q('g.bc-map__symbol[data-emphasis-id="NGA"]')
        const [x, y] = numbersIn(symbol.getAttribute('transform'))
        const [radius] = numbersIn(symbol.querySelector('path')!.getAttribute('d'))
        expect(radius).toBeGreaterThan(RADIUS)
        expect(distance(positionOfRef(refs()[0]), [x, y])).toBeGreaterThan(RADIUS + radius)
        expect(distance(endOfLine(), [x, y])).toBeGreaterThan(radius)
      })

      it('keeps the dot off the symbol of another place', () => {
        drawAfrica(['NGA'])
        const usual = positionOfRef(refs()[0])
        const [lon, lat] = lonLatAt(usual).split(',').map(Number)
        const series = [{ name: 'lon', values: [lon] }, { name: 'lat', values: [lat] }, { name: 'size', values: [3] }]
        const data = { labels: ['Elsewhere'], values: [lon], series }
        const layers = [{ kind: 'symbols', props: { at: 'lonlat', lon: 'lon', lat: 'lat', size: 'size', maxSize: '8' } }]
        render(container, data, { basemap: 'world-countries', crop: 'basemap', annotations: [annotation('NGA')], layers })
        const symbol = q('g.bc-map__symbol')
        const [x, y] = numbersIn(symbol.getAttribute('transform'))
        const [radius] = numbersIn(symbol.querySelector('path')!.getAttribute('d'))
        expect(lines()).toHaveLength(1)
        expect(distance(positionOfRef(refs()[0]), [x, y])).toBeGreaterThan(RADIUS + radius)
      })

      it('hides no other region entirely under the dot', () => {
        drawAfrica(['FRA'])
        const dot = positionOfRef(refs()[0])
        const ids = all('path.bc-map__region[d]').map(region => region.getAttribute('data-region-id')!)
        const hidden = ids.filter(id => outlineOf(id).every(point => distance(point, dot) <= RADIUS))
        expect(ids.length).toBeGreaterThan(100)
        expect(hidden).toEqual([])
        expect(lines()).toHaveLength(1)
      })

      it('keeps the line of the dot without the lines of the texts', () => {
        draw([annotation('NGA', { showLine: false })])
        expect(lines()).toHaveLength(1)
      })

      it('keeps the dot on its tile, off the codes of the other tiles', async () => {
        await loadBasemap('world-countries-tiles')
        const targets = ['FRA', 'DEU', 'NGA']
        const annotations = targets.map(target => annotation(target))
        draw(annotations, { basemap: 'world-countries-tiles' })
        const dots = refs().map(positionOfRef)
        expect(dots).toHaveLength(3)
        targets.forEach((target, index) => {
          const otherCodes = all(`.bc-map__tile-label:not([data-emphasis-id="${target}"])`)
          const gaps = otherCodes.map(code => distance(positionOf(code), dots[index]))
          expect(Math.min(...gaps)).toBeGreaterThan(RADIUS)
          expectNear(dots[index], annotationAnchor(lastContext, target)!)
        })
        expect(lines()).toHaveLength(0)
      })

      it('puts the dot back on the region once it is large enough', () => {
        const annotations = [annotation('NGA', { key: 'a' })]
        draw(annotations)
        expect(lines()).toHaveLength(1)
        draw(annotations, { center: '8,9', zoom: '5' }, true)
        expectNear(positionOfRef(refs()[0]), annotationAnchor(lastContext, 'NGA')!)
        expect(lines()).toHaveLength(0)
      })
    })

    it('keeps the annotations on the map from 480 px', () => {
      resizeTo(480)
      draw([annotation('FRA')])
      expect(texts()).toHaveLength(1)
      expect(refs()).toHaveLength(0)
      expect(all('ol')).toHaveLength(0)
    })

    it('numbers only what is shown', () => {
      draw([annotation('JPN'), annotation('Atlantis'), annotation('FRA')], FRANCE_VIEW)
      expect(refNumbers()).toEqual(['1'])
      expect(listItems()).toEqual(['About FRA'])
    })

    it('moves the inset away from a numbered dot, which stays in the list', () => {
      const options = { ...FRANCE_VIEW, layers: [{ kind: 'inset', props: { size: 40 } }] }
      const insetX = () => Number(q('.bc-map__inset__frame').getAttribute('x'))
      draw([], options)
      const { width, height } = lastContext
      expect(insetX()).toBeGreaterThan(width / 2)
      const target = lonLatAt([width - 40, height - 40])
      draw([annotation(target)], options)
      expect(insetX()).toBeLessThan(width / 2)
      expect(refNumbers()).toEqual(['1'])
      expect(listItems()).toEqual([`About ${target}`])
    })

    it('leaves what the inset covers out of the list too', () => {
      const options = { ...FRANCE_VIEW, layers: [{ kind: 'inset', props: { size: 40 } }] }
      draw([], options)
      const { width, height } = lastContext
      const corners: Point[] = [[width - 40, height - 40], [40, 40], [width - 40, 40], [40, height - 40]]
      const targets = corners.map(lonLatAt)
      draw(targets.map(target => annotation(target)), options)
      expect(refNumbers()).toEqual(['1', '2', '3'])
      expect(listItems()).toEqual(targets.slice(1).map(target => `About ${target}`))
    })

    it('hides the list when nothing is shown', () => {
      draw([annotation('Atlantis')])
      const list = q('ol.bc-map__annotation-list') as HTMLElement
      expect(list.style.display).toBe('none')
    })

    it('hides the list when the basemap cannot be loaded', async () => {
      clearAssets()
      setAssetLoader(() => Promise.reject(new Error('offline')))
      draw([annotation('FRA')])
      const list = q('ol.bc-map__annotation-list') as HTMLElement
      expect(list.style.display).toBe('none')
      await vi.waitFor(() => expect(notice()).not.toBe('Loading map…'))
      expect(list.style.display).toBe('none')
      expect(listItems()).toEqual([])
    })

    it('shows the list once the basemap has loaded', async () => {
      clearAssets()
      setAssetLoader(loadGeoAsset)
      draw([annotation('FRA'), annotation('Atlantis')])
      expect(listItems()).toEqual([])
      await vi.waitFor(() => expect(listItems()).toEqual(['About FRA']))
      const list = q('ol.bc-map__annotation-list') as HTMLElement
      expect(list.style.display).toBe('')
      expect(refNumbers()).toEqual(['1'])
    })

    it('keeps a whole dot on the map when its place is at the edge', () => {
      draw([], FRANCE_VIEW)
      const { width, height } = lastContext
      const corners: Point[] = [[2, 2], [width - 2, height - 2]]
      const targets = corners.map(lonLatAt)
      draw(targets.map(target => annotation(target)), FRANCE_VIEW)
      const [first, last] = refs()
      const radius = Number(first.getAttribute('r'))
      expectNear(positionOfRef(first), [radius, radius])
      expectNear(positionOfRef(last), [width - radius, height - radius])
    })

    it('leaves the free notes on the map', () => {
      draw([{ kind: AnnotationKind.Free, text: 'A note', x: '50%', y: '25%' }, annotation('FRA')])
      expect(textContents()).toEqual(['A note'])
      expect(listItems()).toEqual(['About FRA'])
    })

    it('keeps the texts on a map without a frame, which has no place for a list', () => {
      draw([annotation('FRA')], { frame: null })
      expect(texts()).toHaveLength(1)
      expect(refs()).toHaveLength(0)
    })

    it('moves the dots between scenes', () => {
      const annotations = [annotation('FRA', { key: 'a' })]
      draw(annotations)
      const [dot] = refs()
      draw(annotations, FRANCE_VIEW, true)
      expect(refs()).toEqual([dot])
      expectNear(positionOfRef(dot), annotationAnchor(lastContext, 'FRA')!)
      expect(all('ol')).toHaveLength(1)
    })

    describe('when the height is fixed', () => {
      const LINE_PX = 60
      const proto = HTMLElement.prototype
      const original = Object.getOwnPropertyDescriptor(proto, 'offsetHeight')!
      const outOfView = [annotation('JPN'), annotation('BRA')]
      let fullHeight: number

      beforeEach(() => {
        container.style.display = 'flex'
        container.style.flexDirection = 'column'
        Object.defineProperty(proto, 'offsetHeight', {
          configurable: true,
          get(this: HTMLElement) {
            return this.matches('.bc-map__annotation-list') ? this.children.length * LINE_PX : 0
          },
        })
        draw([], FRANCE_VIEW)
        fullHeight = lastContext.height
      })

      afterEach(() => {
        Object.defineProperty(proto, 'offsetHeight', original)
      })

      it('leaves room for the list', () => {
        draw([annotation('FRA')], FRANCE_VIEW)
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
      })

      it('keeps no room for the texts out of view', () => {
        draw([...outOfView, annotation('FRA')], FRANCE_VIEW)
        expect(listItems()).toEqual(['About FRA'])
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
        draw(outOfView, FRANCE_VIEW)
        expect(lastContext.height).toBe(fullHeight)
      })

      it('keeps room for the texts in view once the basemap has loaded', async () => {
        clearAssets()
        setAssetLoader(loadGeoAsset)
        draw([...outOfView, annotation('FRA')], FRANCE_VIEW)
        await vi.waitFor(() => expect(listItems()).toEqual(['About FRA']))
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
      })

      it.each([
        { zoom: '2', kept: ['FRA', 'DEU', 'ITA', 'POL', 'ESP'] },
        // The shortest map shows neither Italy nor Spain.
        { zoom: '3', kept: ['FRA', 'DEU', 'POL', 'GBR', 'CHE'] },
      ])('leaves out the last texts of a list too long for the chart at zoom $zoom', ({ zoom, kept }) => {
        const countries = ['FRA', 'DEU', 'ITA', 'POL', 'ESP', 'GBR', 'CHE', 'AUT', 'CZE', 'BEL', 'NLD', 'DNK']
        const annotations = countries.map(country => annotation(country))
        draw(annotations, { projection: 'mercator', center: '10,50', zoom })
        const items = listItems()
        const keptTexts = kept.map(country => `About ${country}`)
        expect(items.length * LINE_PX + lastContext.height).toBeLessThanOrEqual(fullHeight)
        expect(lastContext.height).toBeGreaterThanOrEqual(fullHeight / 4)
        expect(items).toHaveLength(Math.floor(fullHeight * 3 / 4 / LINE_PX))
        expect(items).toEqual(keptTexts)
        expect(refs()).toHaveLength(items.length)
      })

      it('keeps a text that comes back into view once the last ones are left out', () => {
        const linesOf: Record<string, number> = { low: 1, first: 8, last: 8 }
        const linePx = fullHeight / 20
        Object.defineProperty(proto, 'offsetHeight', {
          configurable: true,
          get(this: HTMLElement) {
            const lines = [...this.children].map(item => linesOf[item.textContent!] ?? 0)
            return lines.reduce((total, count) => total + count, 0) * linePx
          },
        })
        const belowMiddle = lonLatAt([lastContext.width / 2, fullHeight * 0.7])
        const annotations = [
          annotation(belowMiddle, { text: 'low' }),
          annotation(FRANCE_VIEW.center, { text: 'first' }),
          annotation(FRANCE_VIEW.center, { text: 'last' }),
        ]
        draw(annotations, FRANCE_VIEW)
        expect(listItems()).toEqual(['low', 'first'])
        expect(lastContext.height).toBe(fullHeight - 9 * linePx)
      })

      it('leaves out a single text too long for the chart', () => {
        Object.defineProperty(proto, 'offsetHeight', {
          configurable: true,
          get(this: HTMLElement) {
            return this.children.length > 0 ? fullHeight : 0
          },
        })
        draw([annotation('FRA')], FRANCE_VIEW)
        expect(listItems()).toEqual([])
        expect(refs()).toHaveLength(0)
      })

      it('scrolls a list too long for a chart that the reader can move', () => {
        const annotations = Array.from({ length: 20 }, (_, index) => annotation(FRANCE_VIEW.center, { key: `note-${index}` }))
        draw(annotations, { ...FRANCE_VIEW, interactive: true })
        const list = q('ol.bc-map__annotation-list') as HTMLElement
        expect(listItems()).toHaveLength(20)
        expect(lastContext.height).toBe(fullHeight / 4)
        expect(list.style.maxHeight).toBe(`${fullHeight * 3 / 4}px`)
        expect(list.style.overflowY).toBe('auto')
      })

      it.each([1, 20])('sets the zoom buttons of a phone between the map and a list of %i texts', (count) => {
        const phone = new DOMRect(0, 0, 343, 400)
        const measure = vi.spyOn(proto, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
          return this.matches('.bc-frame-body') ? phone : new DOMRect()
        })
        onTestFinished(() => measure.mockRestore())
        const annotations = Array.from({ length: count }, (_, index) => annotation(FRANCE_VIEW.center, { key: `note-${index}` }))
        draw(annotations, { ...FRANCE_VIEW, interactive: true })
        const list = q('ol.bc-map__annotation-list') as HTMLElement
        const maxHeight = parseFloat(list.style.maxHeight) || Infinity
        const listTop = phone.height - Math.min(count * LINE_PX, maxHeight)
        const [, buttonsTop] = q('.bc-map__controls').getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
        expect(listItems()).toHaveLength(count)
        expect(buttonsTop).toBeGreaterThanOrEqual(lastContext.height)
        expect(buttonsTop + 32).toBeLessThanOrEqual(listTop)
        expect(lastContext.height).toBeGreaterThanOrEqual(phone.height / 4)
      })

      it('keeps the same room while the reader moves the map', async () => {
        draw([annotation('FRA'), annotation('JPN')], { ...FRANCE_VIEW, interactive: true })
        const { height } = lastContext
        expect(listItems()).toEqual(['About FRA'])
        setReaderView(container, { center: [138, 37], zoom: 5 })
        await vi.waitFor(() => expect(listItems()).toEqual(['About JPN']))
        expect(lastContext.height).toBe(height)
        setReaderView(container, { center: [70, 45], zoom: 0 })
        await vi.waitFor(() => expect(listItems()).toEqual(['About FRA', 'About JPN']))
        expect(lastContext.height).toBe(height)
        expect(height).toBe(fullHeight - 2 * LINE_PX)
      })

      it('keeps no room for a text that the list itself pushes out of view', () => {
        const nearBottom = lonLatAt([lastContext.width / 2, fullHeight - 5])
        draw([annotation(nearBottom), annotation('FRA')], FRANCE_VIEW)
        expect(listItems()).toEqual(['About FRA'])
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
      })

      it('leaves out a text that has no place without its room, nor with it', () => {
        const nearBottom = lonLatAt([lastContext.width / 2, fullHeight - 5])
        draw([annotation(nearBottom)], FRANCE_VIEW)
        expect(listItems()).toEqual([])
        expect(refs()).toHaveLength(0)
        expect(lastContext.height).toBe(fullHeight)
      })

      it('matches its room to the texts listed when the others push their own targets out of view', () => {
        const middle = lastContext.width / 2
        const low = lonLatAt([middle, fullHeight - 1.2 * LINE_PX])
        const lower = lonLatAt([middle, fullHeight - 0.8 * LINE_PX])
        draw([annotation(lower), annotation('FRA')], FRANCE_VIEW)
        expect(listItems()).toEqual(['About FRA'])
        expect(refNumbers()).toEqual(['1'])
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
        draw([annotation(low), annotation('FRA'), annotation(lower)], FRANCE_VIEW)
        expect(listItems()).toEqual([`About ${low}`, 'About FRA'])
        expect(lastContext.height).toBe(fullHeight - 2 * LINE_PX)
      })

      it('keeps no room on an interactive map for a target that does not exist', () => {
        draw([annotation('FRA'), annotation('Atlantis')], { ...FRANCE_VIEW, interactive: true })
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
      })

      it('keeps no room on an interactive map for a region it is not clipped to', () => {
        draw([annotation('FRA'), annotation('JPN')], { ...FRANCE_VIEW, clip: 'FRA', interactive: true })
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
      })

      it('keeps the room of the authored view while only the author can move the map', async () => {
        container.dataset.bcAuthoring = ''
        draw([...outOfView, annotation('FRA')], { ...FRANCE_VIEW, interactive: true })
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
        setReaderView(container, { center: [138, 37], zoom: 5 })
        await vi.waitFor(() => expect(listItems()).toEqual(['About JPN']))
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
        setReaderView(container, { center: [70, 45], zoom: 0 })
        await vi.waitFor(() => expect(listItems()).toHaveLength(3))
        expect(lastContext.height).toBe(fullHeight - LINE_PX)
      })

      it('keeps the list off the map while the author moves it', async () => {
        const list = () => q('ol.bc-map__annotation-list') as HTMLElement
        container.dataset.bcAuthoring = ''
        draw([...outOfView, annotation('FRA')], { ...FRANCE_VIEW, interactive: true })
        expect(list().style.maxHeight).toBe('')
        setReaderView(container, { center: [70, 45], zoom: 0 })
        await vi.waitFor(() => expect(listItems()).toHaveLength(3))
        expect(list().style.maxHeight).toBe(`${LINE_PX}px`)
        expect(list().style.overflowY).toBe('auto')
        setReaderView(container, undefined)
        await vi.waitFor(() => expect(listItems()).toEqual(['About FRA']))
        expect(list().style.maxHeight).toBe('')
      })
    })
  })
})
