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
import { stubTileServer } from './test-helpers'

const GROUND = '#1c1c1c'
const DARK: RenderOptions = { theme: 'dark' }
/** Share of a hatched region that its lines cover. */
const HATCH_SHARE = 1 / 6
const IDS = ['FRA', 'DEU', 'ESP', 'BRA', 'USA']

const mapOf = (body: string, values = [1, 2, 3, 4, 5]) => {
  const rows = IDS.map((id, index) => `"${id}" = ${values[index]}`)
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
    draw(mapOf('regions { }'), {})
    expect(isRising(fills())).toBe(true)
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

    it.each(['light', 'dark'])('goes by the tiles, not by the %s page', (theme) => {
      draw(source, { theme })
      expect(isRising(fills())).toBe(isDark)
      expect(isRising(fills().reverse())).toBe(!isDark)
      expect(swatches().slice(0, IDS.length)).toEqual(fills())
    })

    it('suits the color of missing data to the tiles', () => {
      draw(source, { theme: isDark ? 'light' : 'dark' })
      const noData = fill('ITA')
      const expected = isDark ? themeColor('--bc-map-no-data', 'dark') : '#bdbdb9'
      expect(noData).toBe(expected)
      expect(swatches().at(-1)).toBe(noData)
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
