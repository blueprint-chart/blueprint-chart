import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { listCharts } from '../charts/registry'
import { setAssetLoader } from '../charts/types/map/asset-store'
import { loadBasemap } from '../charts/types/map/basemaps'
import { parse } from '../dsl/parser'
import { astToDefinition } from './ast-to-definition'
import { loadGeoAsset } from './backends/geo-loader'
import { renderChart } from './render-chart'

const TABLE = 'data { "France" = 10 "Japan" = 30 "Nigeria" = 20 }'
const PRIORS = {
  line: `chart line { ${TABLE} }`,
  map: `chart map { basemap = "world-countries" ${TABLE} }`,
}

describe('text drawn with a transition over another chart type', () => {
  let container: HTMLElement

  const texts = (selector: string) => {
    const elements = [...container.querySelectorAll(selector)]
    return elements.map(element => element.textContent)
  }

  const draw = (source: string, transition = false) => {
    const definition = astToDefinition(parse(source))
    renderChart(container, definition, { transition })
  }

  beforeAll(async () => {
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
  })

  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 640, height: 400, x: 0, y: 0, top: 0, left: 0, bottom: 400, right: 640, toJSON: () => ({}),
    })
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe.each(Object.entries(PRIORS))('after a %s', (_name, prior) => {
    it.each(['bar-vertical', 'bar-horizontal'])('writes the values of a %s chart', (type) => {
      draw(prior)
      draw(`chart ${type} { valueLabels = true ${TABLE} }`, true)
      expect(texts('.bc-frame .bc-value-label')).toEqual(['10', '30', '20'])
    })

    it.each(listCharts())('leaves no text empty in a %s chart', (type) => {
      const source = `chart ${type} { valueLabels = true ${TABLE} }`
      draw(source)
      const emptyWhenDrawnAlone = texts('.bc-frame text').filter(text => !text)
      draw(prior)
      draw(source, true)
      const empty = texts('.bc-frame text').filter(text => !text)
      expect(empty).toEqual(emptyWhenDrawnAlone)
    })
  })
})
