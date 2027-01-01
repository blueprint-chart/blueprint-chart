import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { settleAssets } from '../../../render/assets'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { render as renderSource } from '../../../render/public-render'
import { renderChart } from '../../../render/render-chart'
import { CHART_CSS } from '../../../runtime/chart-css'
import { getSceneTransition } from '../../../transitions'
import { describeMap } from './a11y'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'

const CHART_SCSS = readFileSync(join(import.meta.dirname, '../../chart.scss'), 'utf8')
const DATA = 'data { series = "Rate","Estimated" "France" = 12.4,"yes" "Germany" = 20,"no" "Japan" = 84.8,"no" }'
const REGIONS = 'regions { value = "Rate" steps = "quantize" classes = 2 }'
const MARKERS = 'marker "South" { at = "0,-40" } marker "East" { at = "60,40" } marker "West" { at = "-60,40" }'

function mapSource(body: string): string {
  return `chart map { basemap = "world-countries" ${body} }`
}

describe('describeMap', () => {
  it('describes a choropleth with its range and extremes', () => {
    const regions = { column: 'Rate', count: 3, min: { name: 'Niger', value: 1.2 }, max: { name: 'Japan', value: 84.8 } }
    expect(describeMap({ basemapLabel: 'World countries', regions })).toBe('Map of World countries. 3 regions colored by Rate, from 1.2 (Niger) to 84.8 (Japan).')
  })

  it('says a single value once', () => {
    const france = { name: 'France', value: 1 }
    const regions = { column: '', count: 1, min: france, max: france }
    expect(describeMap({ basemapLabel: 'Europe', regions })).toBe('Map of Europe. 1 region colored: 1 (France).')
    const named = { ...regions, column: 'Rate' }
    expect(describeMap({ basemapLabel: 'Europe', regions: named })).toBe('Map of Europe. 1 region colored by Rate: 1 (France).')
  })

  it('says a value shared by every region once', () => {
    const france = { name: 'France', value: 1 }
    const regions = { column: 'Rate', count: 2, min: france, max: france }
    expect(describeMap({ basemapLabel: 'Europe', regions })).toBe('Map of Europe. 2 regions colored by Rate, all 1.')
  })

  it('counts the categories of a categorical map', () => {
    const regions = { column: 'Bloc', count: 1, categories: 2 }
    expect(describeMap({ basemapLabel: 'Continents', regions })).toBe('Map of Continents. 1 region colored by Bloc, in 2 categories.')
  })

  it('names the regions without data, or counts them when there are more than 5', () => {
    const regions = { column: 'Bloc', count: 1, categories: 2 }
    const describeMissing = (missing: string[]) => describeMap({ basemapLabel: 'Africa', regions: { ...regions, missing } })
    const colored = 'Map of Africa. 1 region colored by Bloc, in 2 categories.'
    expect(describeMissing([])).toBe(colored)
    expect(describeMissing(['Ghana'])).toBe(`${colored} 1 region without data: Ghana.`)
    expect(describeMissing(['Ghana', 'Togo'])).toBe(`${colored} 2 regions without data: Ghana, Togo.`)
    expect(describeMissing(['A', 'B', 'C', 'D', 'E', 'F'])).toBe(`${colored} 6 regions without data.`)
  })

  it('describes symbols and markers, lists at most 5 marker names then "and N more"', () => {
    const symbols = { column: 'Population', count: 12 }
    const named = describeMap({ basemapLabel: 'World countries', symbols, markers: ['Paris', 'Lyon', 'Marseille'] })
    expect(named).toBe('Map of World countries. 12 symbols sized by Population. 3 markers: Paris, Lyon, Marseille.')
    const many = describeMap({ basemapLabel: 'World countries', markers: ['A', 'B', 'C', 'D', 'E', 'F', 'G'] })
    expect(many).toBe('Map of World countries. 7 markers: A, B, C, D, E and 2 more.')
  })

  it('leaves out the name of an empty basemap', () => {
    expect(describeMap({ basemapLabel: '', symbols: { count: 1 } })).toBe('Map. 1 symbol.')
  })
})

describe('map accessibility', () => {
  let container: HTMLElement

  const svg = () => container.querySelector<SVGSVGElement>('svg.bc-map')!
  const desc = () => svg().querySelector('desc')!
  const region = (id: string) => container.querySelector<SVGPathElement>(`path.bc-map__region[data-region-id="${id}"]`)!
  const marks = () => [...container.querySelectorAll<SVGElement>('.bc-map__region[tabindex], .bc-map__symbol[tabindex], .bc-map__marker[tabindex]')]
  const labels = () => marks().map(mark => mark.getAttribute('aria-label'))
  const tabStops = () => marks().filter(mark => mark.getAttribute('tabindex') === '0')
  const focused = () => document.activeElement!.getAttribute('aria-label')
  const shownTooltip = () => [...document.querySelectorAll<HTMLElement>('.bc-tooltip')].find(({ style }) => style.display === 'block')

  function draw(body: string, transition = false): void {
    renderChart(container, astToDefinition(parse(mapSource(body))), { transition })
  }

  function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    document.activeElement!.dispatchEvent(event)
    return event
  }

  async function nextFrame(): Promise<void> {
    await new Promise(resolve => requestAnimationFrame(resolve))
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('description', () => {
    it('sums up what the map shows', () => {
      draw(`${DATA} ${REGIONS} marker "Paris" { at = "2.3,48.8" }`)
      expect(desc().textContent).toMatch(/^Map of World countries\. 3 regions colored by Rate, from 12\.4 \(France\) to 84\.8 \(Japan\)\. \d+ regions without data\. 1 marker: Paris\.$/)
      expect(desc().id).not.toBe('')
      expect(svg().getAttribute('aria-describedby')).toBe(desc().id)
    })

    it.each([
      ['a shared value', '"France" = 0.5 "Japan" = 0.5', '2 regions colored by Rate, all 50%.'],
      ['a range', '"France" = 0.25 "Japan" = 0.5', '2 regions colored by Rate, from 25% (France) to 50% (Japan).'],
      ['a single value', '"France" = 0.5', '1 region colored by Rate: 50% (France).'],
    ])('writes %s in the number format of the regions', (_, rows, expected) => {
      draw(`data { series = "Rate" ${rows} } regions { value = "Rate" numberFormat = ".0%" }`)
      expect(desc().textContent).toContain(`Map of World countries. ${expected}`)
    })

    it('leaves out the regions without data that a clip hides', () => {
      draw(`${DATA} ${REGIONS}`)
      expect(desc().textContent).toContain('regions without data.')
      draw(`clip = "France" ${DATA} ${REGIONS}`)
      expect(desc().textContent).not.toContain('without data')
    })

    it('counts the rows of a cluster', () => {
      draw(`${DATA} symbols { size = "Rate" cluster = 2000 }`)
      expect(desc().textContent).toContain('3 symbols sized by Rate.')
    })

    it.each([
      ['zoomed in', 'projection = "mercator" center = "140,38" zoom = 5'],
      ['on the far side of a globe', 'projection = "orthographic" center = "140,38"'],
    ])('counts regions, symbols and markers out of sight the same way: %s', (_, view) => {
      draw(`${view} ${DATA} ${REGIONS} symbols { size = "Rate" } marker "Lima" { at = "-77,-12" } marker "Tokyo" { at = "139.7,35.7" }`)
      expect(desc().textContent).toContain('3 regions colored')
      expect(desc().textContent).toContain('3 symbols sized by Rate.')
      expect(desc().textContent).toContain('2 markers: Lima, Tokyo.')
      expect(labels()).toContain('Tokyo, marker')
      expect(labels()).not.toContain('Lima, marker')
    })

    it('leaves out the markers that have no place on the map', () => {
      draw(`projection = "albers-usa" ${DATA} ${REGIONS} marker "Paris" { at = "2.3,48.8" } marker "Nowhere" { at = "?" } marker "Denver" { at = "-105,39.7" }`)
      expect(desc().textContent).toContain('1 marker: Denver.')
    })

    it('altText from the chart wins over the generated description', () => {
      draw(`altText = "Rates are highest in Japan." ${DATA} ${REGIONS}`)
      expect(desc().textContent).toBe('Rates are highest in Japan.')
      expect(labels()).toContain('Japan: 84.8')
    })

    it('is completed once the basemap has loaded', async () => {
      clearAssets()
      draw(`title = "Rates" description = "By country." ${DATA} ${REGIONS}`)
      await settleAssets(container)
      await nextFrame()
      expect(svg().getAttribute('aria-label')).toBe('Rates')
      expect(desc().textContent).toMatch(/^By country\. Map of World countries\. 3 regions/)
      expect(svg().getAttribute('aria-describedby')).toBe(desc().id)
      expect(tabStops()).toHaveLength(1)
    })
  })

  describe('marks', () => {
    it('interactive render: root is role="group", marks are labelled and only one is in the tab order', () => {
      draw(`${DATA} ${REGIONS} symbols { size = "Rate" } marker "Paris" { at = "2.3,48.8" }`)
      expect(svg().getAttribute('role')).toBe('group')
      expect(labels().sort()).toEqual([
        'France, Rate: 12.4', 'France: 12.4', 'Germany, Rate: 20', 'Germany: 20', 'Japan, Rate: 84.8', 'Japan: 84.8', 'Paris, marker',
      ])
      expect(marks().every(mark => mark.getAttribute('role') === 'img')).toBe(true)
      expect(tabStops()).toHaveLength(1)
    })

    it('regions without data are not focusable', () => {
      draw(`${DATA} ${REGIONS}`)
      expect(marks()).toHaveLength(3)
      expect(region('ESP').hasAttribute('tabindex')).toBe(false)
      expect(region('ESP').hasAttribute('aria-label')).toBe(false)
    })

    it('marks out of sight are not focusable', () => {
      draw(`projection = "mercator" center = "10,48" zoom = 4 ${DATA} ${REGIONS}`)
      expect(labels().sort()).toEqual(['France: 12.4', 'Germany: 20'])
    })

    it('color is never the only cue: a hatched or highlighted region says so in its label', () => {
      draw(`${DATA} regions { value = "Rate" pattern = "Estimated" } pattern "Germany" { type = "dots" } highlight "Japan"`)
      expect(labels().sort()).toEqual(['France: 12.4, estimated', 'Germany: 20, dotted', 'Japan: 84.8, highlighted'])
    })

    it('marks of the previous scene leave the tab order', () => {
      draw(`${DATA} ${REGIONS} ${MARKERS}`)
      draw('marker "East" { at = "60,40" }', true)
      expect(labels()).toEqual(['East, marker'])
      expect(region('FRA').hasAttribute('role')).toBe(false)
      getSceneTransition(container).interrupt()
    })
  })

  describe('keyboard', () => {
    it('arrow keys move focus in reading order and focus shows the tooltip', () => {
      draw(`tooltips = true ${MARKERS}`)
      tabStops()[0].focus()
      expect(focused()).toBe('West, marker')
      expect(shownTooltip()!.textContent).toBe('West')
      const visited = ['ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].map((key) => {
        press(key)
        expect(tabStops()).toEqual([document.activeElement])
        return focused()
      })
      expect(visited).toEqual(['East, marker', 'South, marker', 'South, marker', 'East, marker', 'West, marker'])
      expect(shownTooltip()!.textContent).toBe('West')
    })

    it('Enter and Space show the tooltip again', () => {
      draw(`tooltips = true ${DATA} ${REGIONS}`)
      region('JPN').focus()
      expect(shownTooltip()!.textContent).toBe('Japan: 84.8')
      for (const key of ['Enter', ' ']) {
        region('JPN').dispatchEvent(new MouseEvent('mouseleave'))
        expect(shownTooltip()).toBeUndefined()
        expect(press(key).defaultPrevented).toBe(true)
        expect(shownTooltip()!.textContent).toBe('Japan: 84.8')
      }
    })

    it('Escape returns focus to the map root; Tab leaves the map in one stop', () => {
      draw(`tooltips = true ${MARKERS}`)
      tabStops()[0].focus()
      press('ArrowRight')
      expect(press('Tab').defaultPrevented).toBe(false)
      expect(tabStops()).toHaveLength(1)
      press('Escape')
      expect(document.activeElement).toBe(svg())
      expect(shownTooltip()).toBeUndefined()
      expect(tabStops()[0].getAttribute('aria-label')).toBe('East, marker')
    })

    it('leaves the shortcuts of the browser alone', () => {
      draw(MARKERS)
      tabStops()[0].focus()
      expect(press('ArrowRight', { altKey: true }).defaultPrevented).toBe(false)
      expect(focused()).toBe('West, marker')
    })

    it('arrow keys on a mark do not pan the map, and zooming keeps the mark focused', async () => {
      draw(`interactive = true ${MARKERS}`)
      const transform = () => container.querySelector('.bc-map__marker[data-marker-id="West"]')!.getAttribute('transform')
      tabStops()[0].focus()
      const before = transform()
      press('ArrowRight')
      press('ArrowLeft')
      await nextFrame()
      expect(transform()).toBe(before)
      press('-')
      await nextFrame()
      expect(transform()).not.toBe(before)
      expect(focused()).toBe('West, marker')
    })

    it('focus moves to the map when the focused mark goes out of sight', async () => {
      draw(`interactive = true ${MARKERS}`)
      tabStops()[0].focus()
      for (let step = 0; step < 3; step += 1) {
        press('+')
      }
      await nextFrame()
      expect(labels()).not.toContain('West, marker')
      expect(document.activeElement).toBe(svg())
    })

    it.each([
      ['the map', 'svg.bc-map'],
      ['a control', '.bc-map__controls__zoom-in'],
      ['a region', '.bc-map__region[data-region-id="JPN"]'],
    ])('drawing the whole chart again keeps the focus on %s', (_, selector) => {
      const find = () => container.querySelector<SVGElement>(selector)!
      const body = `interactive = true ${DATA} ${REGIONS}`
      draw(body)
      const before = find()
      before.focus()
      draw(body)
      expect(find()).not.toBe(before)
      expect(document.activeElement).toBe(find())
    })

    it('drawing the whole chart again leaves the focus of the rest of the page alone', () => {
      const button = document.createElement('button')
      document.body.append(button)
      draw(`interactive = true ${MARKERS}`)
      tabStops()[0].focus()
      button.focus()
      draw(`interactive = true ${MARKERS}`)
      expect(document.activeElement).toBe(button)
    })

    it('focus has a visible ring that contrasts with any fill (double stroke)', () => {
      draw(`${DATA} ${REGIONS} symbols { size = "Rate" } marker "Text" { at = "0,-40" style = "text" }`)
      const rings = () => [...container.querySelectorAll('.bc-map__focus-ring path')]
      expect(marks()).toHaveLength(7)
      expect(rings()).toHaveLength(0)
      for (const mark of marks()) {
        mark.focus()
        const [outer, inner] = rings()
        expect(rings()).toHaveLength(2)
        expect(outer.getAttribute('d')).toMatch(/^M/)
        expect(outer.getAttribute('stroke')).not.toBe(inner.getAttribute('stroke'))
        expect(Number(outer.getAttribute('stroke-width'))).toBeGreaterThan(Number(inner.getAttribute('stroke-width')))
      }
      region('JPN').focus()
      expect(rings()[0].getAttribute('d')).toBe(region('JPN').getAttribute('d'))
      press('Escape')
      expect(rings()).toHaveLength(0)
      for (const css of [CHART_SCSS, CHART_CSS]) {
        expect(css).toMatch(/\.bc-map:not\(:has\(:focus-visible\)\) \.bc-map__focus-ring\s*\{[^}]*display: none/)
      }
    })
  })

  describe('pictures', () => {
    it('headless SVG keeps role="img" with title and desc and no tabindex', async () => {
      const handle = await renderSource(mapSource(`title = "Rates" ${DATA} ${REGIONS} ${MARKERS}`))
      const exported = await handle.toSvg()
      expect(exported).toContain('role="img"')
      expect(exported).not.toContain('role="group"')
      expect(exported).toContain('Rates</title>')
      expect(exported).toMatch(/<desc[^>]*>Map of World countries\. 3 regions colored by Rate/)
      expect(exported).not.toContain('tabindex')
      expect(await handle.toHtml()).not.toContain('tabindex')
    })

    it('a thumbnail stays an image', () => {
      renderChart(container, astToDefinition(parse(mapSource(`${DATA} ${REGIONS}`))), { thumbnail: true })
      expect(svg().getAttribute('role')).toBe('img')
      expect(container.querySelector('[tabindex]')).toBeNull()
    })
  })

  it('with reduced motion, map transitions (fill, size, view, tilt, dimming) have zero duration', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    const later = `projection = "mercator" center = "10,48" zoom = 3 tilt = 30 ${DATA} regions { value = "Rate" palette = "reds" } symbols { size = "Rate" maxSize = 12 } highlight "France"`
    const shapes = () => [...container.querySelectorAll('.bc-map__region, .bc-map__symbol, .bc-map__symbol__shape')].map(element =>
      ['data-region-id', 'd', 'fill', 'transform', 'opacity'].map(name => element.getAttribute(name))).sort()
    draw(later)
    const expected = shapes()
    draw(`${DATA} ${REGIONS} symbols { size = "Rate" }`)
    draw(later, true)
    expect(getSceneTransition(container).state).toBe('idle')
    expect(shapes()).toEqual(expected)
    for (const css of [CHART_SCSS, CHART_CSS]) {
      const rules = css.slice(css.indexOf('.bc-map--dimmed'))
      const [before] = rules.split('@media (prefers-reduced-motion: no-preference)')
      expect(before).not.toContain('transition')
    }
  })

  it('legend and control buttons are reachable and labelled', () => {
    draw(`interactive = true ${DATA} ${REGIONS}`)
    const controls = [...container.querySelectorAll('.bc-map__controls [role="button"]')]
    const items = [...container.querySelectorAll('.bc-map__legend__item')]
    expect(controls).toHaveLength(3)
    expect(items).toHaveLength(3)
    for (const element of [...controls, ...items]) {
      expect(element.getAttribute('tabindex')).toBe('0')
      expect(element.getAttribute('role')).not.toBeNull()
      expect(element.getAttribute('aria-label')).toBeTruthy()
    }
    expect(items.at(-1)!.getAttribute('aria-label')).toBe('No data')
  })
})
