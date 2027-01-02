import chroma from 'chroma-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { themeColor } from '../../../render/frame-svg'
import { render } from '../../../render/public-render'
import { renderChart } from '../../../render/render-chart'
import type { RenderOptions } from '../../../render/types'
import { contrastTextColor, wcagContrastRatio } from '../../contrast'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { goOffline, settleMap, stubTileServer } from './test-helpers'

const GROUND = '#1c1c1c'
const DARK_NO_DATA = '#111111'
const LIGHT_NO_DATA = '#bdbdb9'
const DARK: RenderOptions = { theme: 'dark' }
/** Share of a hatched region that its lines cover. */
const HATCH_SHARE = 1 / 6
const IDS = ['FRA', 'DEU', 'ESP', 'BRA', 'USA']
const STATES = ['06', '48', '36', '12', '53']
const VALUES = [1, 2, 3, 4, 5]

const mapOf = (body: string, values = VALUES, ids = IDS) => {
  const rows = ids.map((id, index) => `"${id}" = ${values[index]}`)
  return `chart map { ${body} data { series = "Rate" ${rows.join('\n')} } }`
}

describe('color ramps in dark mode', () => {
  let container: HTMLElement

  const contrast = (color: string) => wcagContrastRatio(color, GROUND)
  const fill = (id: string) => container.querySelector(`path.bc-map__region[data-region-id="${id}"]`)!.getAttribute('fill')!
  const fills = () => IDS.map(fill)
  const swatches = () => {
    const items = [...container.querySelectorAll('g.bc-map__legend__item')]
    return items.map(item => item.querySelector('[fill]')!.getAttribute('fill')!)
  }
  const isRising = (colors: string[]) => {
    const contrasts = colors.map(contrast)
    return contrasts.every((ratio, index) => index === 0 || ratio > contrasts[index - 1])
  }

  const hasTiles = () => container.querySelector('.bc-map__tiles') !== null

  /** From the lowest to the highest value, on the map and in its legend. */
  function expectRamp(ids: string[], isDark: boolean): void {
    const colors = ids.map(fill)
    expect(isRising(colors)).toBe(isDark)
    expect(isRising(colors.toReversed())).toBe(!isDark)
    expect(swatches().slice(0, ids.length)).toEqual(colors)
  }

  function draw(source: string, options: RenderOptions = DARK): void {
    renderChart(container, astToDefinition(parse(source)), options)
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

  it('makes low values recede and high values stand out', () => {
    draw(mapOf('regions { }'))
    expect(contrast(fill('FRA'))).toBeLessThan(contrast(fill('USA')))
    expect(isRising(fills())).toBe(true)
  })

  it('goes by the surface of the page when the chart has no theme', () => {
    container.style.backgroundColor = GROUND
    draw(mapOf('regions { labels = "name" }'), {})
    expect(isRising(fills())).toBe(true)
    expect(fill('ITA')).toBe(DARK_NO_DATA)
    expect(swatches().at(-1)).toBe(DARK_NO_DATA)
  })

  it.each(['#bbbbbb', '#999999'])('keeps the pale ramp on a mid-grey page (%s)', (surface) => {
    container.style.backgroundColor = surface
    draw(mapOf('regions { }'), {})
    expect(chroma(fill('FRA')).luminance()).toBeGreaterThan(0.8)
  })

  it('keeps the pale ramp in light mode', () => {
    draw(mapOf('regions { }'), {})
    expect(chroma(fill('FRA')).luminance()).toBeGreaterThan(0.8)
  })

  it('keeps the pale ramp of a light export made from a dark page', async () => {
    const style = document.createElement('style')
    style.textContent = `.bc-map { --bc-map-halo: ${GROUND} }`
    document.body.append(style)
    const handle = await render(mapOf('regions { }'), { theme: 'light' })
    container.innerHTML = await handle.toSvg()
    expect(chroma(fill('FRA')).luminance()).toBeGreaterThan(0.8)
  })

  it('keeps the pale ramp of a frameless map, which the theme does not paint', () => {
    draw(mapOf('regions { }'), { ...DARK, thumbnail: true })
    expect(chroma(fill('FRA')).luminance()).toBeGreaterThan(0.8)
  })

  it.each(['colors = "#C94044" regions { }', 'regions { palette = "Heep" }'])('ends on the color of the author (%s)', (body) => {
    draw(mapOf(body), {})
    const chosen = fill('USA')
    draw(mapOf(body))
    expect(fill('USA')).toBe(chosen)
    expect(isRising(fills())).toBe(true)
  })

  it('makes the middle of a diverging scale recede', () => {
    draw(mapOf('regions { steps = "continuous" }', [-5, -2, 0, 2, 5]))
    const [low, , middle, , high] = fills().map(contrast)
    expect(middle).toBeLessThan(low)
    expect(middle).toBeLessThan(high)
  })

  it('makes the classes of a diverging scale stand out more the further they are from its midpoint', () => {
    draw(mapOf('regions { classes = 4 steps = "quantize" }', [-4, -1, 1, 4, 4]))
    const [lowest, low, high, highest] = fills().map(contrast)
    expect(low).toBeLessThan(lowest)
    expect(high).toBeLessThan(highest)
  })

  it('keeps the colors of categories', () => {
    const source = mapOf('regions { scale = "categorical" }')
    draw(source, {})
    const light = fills()
    draw(source)
    expect(fills()).toEqual(light)
  })

  it('shows the same ramp in the legend', () => {
    draw(mapOf('regions { }'))
    const classes = swatches().slice(0, IDS.length)
    expect(isRising(classes)).toBe(true)
    expect(classes).toEqual(fills())
  })

  it('shows the same ramp in the gradient of a continuous legend', () => {
    draw(mapOf('regions { steps = "continuous" }'))
    const stops = [...container.querySelectorAll('linearGradient stop')].map(stop => stop.getAttribute('stop-color')!)
    expect(isRising(stops)).toBe(true)
  })

  it('writes the labels of low values in white', () => {
    draw(mapOf('center = "2,47" zoom = 5 regions { labels = "value" }'))
    const label = [...container.querySelectorAll('.bc-map__overlay text')].find(({ textContent }) => textContent === '1')!
    expect(label.getAttribute('fill')).toBe('#fff')
    expect(label.getAttribute('fill')).toBe(contrastTextColor(fill('FRA')))
  })

  it('keeps regions without data at or below the lowest class, and hatched to tell them apart', () => {
    draw(mapOf('regions { }'))
    const noData = themeColor('--bc-map-no-data', 'dark')!
    const hatch = container.querySelector('.bc-map__no-data-hatch')!
    const line = container.querySelector(`${hatch.getAttribute('fill')!.slice('url('.length, -1)} rect`)!.getAttribute('fill')!
    const lineColor = chroma.mix(noData, chroma(line).alpha(1), chroma(line).alpha(), 'rgb')
    const luminance = chroma(noData).luminance() * (1 - HATCH_SHARE) + lineColor.luminance() * HATCH_SHARE
    expect(luminance).toBeLessThanOrEqual(chroma(fill('FRA')).luminance())
    expect(chroma.contrast(lineColor, noData)).toBeGreaterThan(1.3)
    expect(container.querySelector('.bc-map__legend__no-data-hatch')).not.toBeNull()
  })

  it('tells the lowest class from missing data by its fill alone, which is all a small region shows', () => {
    draw(mapOf('regions { }'))
    expect(chroma.contrast(fill('FRA'), fill('ITA'))).toBeGreaterThan(1.4)
  })

  describe.each([
    ['light', false],
    ['minimal', false],
    ['terrain', false],
    ['dark', true],
  ])('over %s tiles', (tiles, isDark) => {
    const source = mapOf(`tiles = "${tiles}" center = "2,47" zoom = 4 regions { labels = "value" }`)

    beforeEach(() => {
      stubTileServer()
    })

    it.each(['light', 'dark'])('goes by the tiles, not by the %s page', async (theme) => {
      draw(source, { theme })
      await settleMap(container)
      expect(hasTiles()).toBe(true)
      expectRamp(IDS, isDark)
    })

    it('suits the color of missing data to the tiles', async () => {
      draw(source, { theme: isDark ? 'light' : 'dark' })
      await settleMap(container)
      const noData = fill('ITA')
      expect(noData).toBe(isDark ? DARK_NO_DATA : LIGHT_NO_DATA)
      expect(swatches().at(-1)).toBe(noData)
    })

    it('goes by the page until the tiles are loaded', async () => {
      draw(source, { theme: isDark ? 'light' : 'dark' })
      expectRamp(IDS, !isDark)
      await settleMap(container)
      expectRamp(IDS, isDark)
    })
  })

  describe.each([
    ['below the zoom they need', 'center = "2,47" zoom = 2', stubTileServer],
    ['offline', 'center = "2,47" zoom = 4', goOffline],
    ['with the albers-usa projection', 'basemap = "us-states" projection = "albers-usa"', stubTileServer],
    ['on a planar basemap', 'basemap = "us-states-hex"', stubTileServer],
  ])('with tiles that are not drawn %s', (_, view, stubServer) => {
    it.each([
      ['dark', 'light'],
      ['light', 'dark'],
    ])('goes by the %s page, not by the %s tiles', async (theme, tiles) => {
      const [ids, missing] = view.includes('us-states') ? [STATES, '32'] : [IDS, 'ITA']
      const isDark = theme === 'dark'
      stubServer()
      draw(mapOf(`tiles = "${tiles}" ${view} regions { }`, VALUES, ids), { theme })
      await settleMap(container)
      expect(hasTiles()).toBe(false)
      expectRamp(ids, isDark)
      expect(fill(missing)).toBe(isDark ? DARK_NO_DATA : `var(--bc-map-no-data, ${LIGHT_NO_DATA})`)
      expect(swatches().at(-1)).toBe(fill(missing))
    })
  })

  it('colors symbols with the same ramp', () => {
    draw(mapOf('symbols { color = "Rate" }'))
    const colorOf = (id: string) => {
      const shape = container.querySelector(`.bc-map__symbol[data-emphasis-id="${id}"] .bc-map__symbol__shape`)!
      return shape.getAttribute('fill')!
    }
    expect(contrast(colorOf('FRA'))).toBeLessThan(contrast(colorOf('USA')))
  })
})
