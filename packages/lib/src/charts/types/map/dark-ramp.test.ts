import chroma from 'chroma-js'
import { beforeEach, describe, expect, it } from 'vitest'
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

const GROUND = '#1c1c1c'
const DARK: RenderOptions = { theme: 'dark' }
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
    draw(mapOf('regions { classes = 5 steps = "quantize" }', [-5, -2, 0, 2, 5]))
    const [low, , middle, , high] = fills().map(contrast)
    expect(middle).toBeLessThan(low)
    expect(middle).toBeLessThan(high)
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

  it('keeps regions without data below the middle of the ramp and apart from every class', () => {
    draw(mapOf('regions { }'))
    const noData = themeColor('--bc-map-no-data', 'dark')!
    expect(contrast(noData)).toBeLessThan(contrast(fill('ESP')))
    const distances = fills().map(color => chroma.deltaE(color, noData))
    expect(Math.min(...distances)).toBeGreaterThan(5)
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
