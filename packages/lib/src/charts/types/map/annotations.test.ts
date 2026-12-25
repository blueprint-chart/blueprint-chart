import { beforeEach, describe, expect, it } from 'vitest'
import { parse } from '../../../dsl/parser'
import { AnnotationKind, AnnotationLineStyle, CompassDirection } from '../../../enums'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { measureTextWidth } from '../../text-measure'
import type { AnnotationConfig, ChartData, ChartOptions, PointAnnotationConfig } from '../../types'
import { annotationAnchor } from './annotations'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { render } from './map'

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
  const notice = () => q('.bc-map__notice').textContent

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

  it('adds nothing to a map without annotations', () => {
    draw([])
    expect(all('.bc-annotations, marker, ol')).toHaveLength(0)
  })

  it('outlines the text with the background of a dark export, which has no stylesheet', () => {
    container.style.backgroundColor = '#1c1c1c'
    draw([annotation('FRA')])
    expect(texts()[0].getAttribute('stroke')).toBe('var(--bc-map-halo, rgb(28, 28, 28))')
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

  it('annotations follow the view between scenes', () => {
    const scenes = 'scene "Zoom" { center = "10,45" zoom = 4 } scene "Away" { center = "140,35" zoom = 5 }'
    const source = `chart map { annotation "FRA" { text = "Rate" repeat = true } ${scenes} }`
    const definition = astToDefinition(parse(source))
    renderChart(container, definition)
    const before = positionOf(texts()[0])
    renderChart(container, definition, { sceneIndex: 0, transition: true })
    const [x, y] = annotationAnchor(lastContext, 'FRA')!
    const [text] = texts()
    expect(texts()).toHaveLength(1)
    expectNear(positionOf(text), [x - 42, y - 48])
    // Starts from where it was in the previous scene.
    const [dx, dy] = numbersIn(text.getAttribute('transform'))
    expectNear([x - 42 + dx, y - 48 + dy], before)
    renderChart(container, definition, { sceneIndex: 1, transition: true })
    const leaving = all('.bc-annotations > g') as SVGElement[]
    expect(leaving).toHaveLength(1)
    expect(leaving[0].style.opacity).toBe('0')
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
      expectNear(positionOfRef(refs()[0]), annotationAnchor(lastContext, 'FRA')!)
      expect(listItems()).toEqual(['Highest rate', 'Lowest rate'])
      const order = q('svg.bc-map').compareDocumentPosition(q('ol.bc-map__annotation-list'))
      expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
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

    it('hides the list when nothing is shown', () => {
      draw([annotation('Atlantis')])
      const list = q('ol.bc-map__annotation-list') as HTMLElement
      expect(list.style.display).toBe('none')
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

    it('leaves room for the list when the height is fixed', () => {
      container.style.display = 'flex'
      container.style.flexDirection = 'column'
      const proto = HTMLElement.prototype
      const original = Object.getOwnPropertyDescriptor(proto, 'offsetHeight')!
      Object.defineProperty(proto, 'offsetHeight', {
        configurable: true,
        get(this: HTMLElement) {
          return this.matches('.bc-map__annotation-list') ? 60 : 0
        },
      })
      try {
        draw([])
        const { height } = lastContext
        draw([annotation('FRA')])
        expect(lastContext.height).toBe(height - 60)
      }
      finally {
        Object.defineProperty(proto, 'offsetHeight', original)
      }
    })
  })
})
