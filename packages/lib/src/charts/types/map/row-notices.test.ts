import { beforeEach, describe, expect, it } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { loadGazetteer } from './gazetteer'
import { render } from './map'
import { loadRowNotices } from './row-notices'

const COUNTRIES: ChartData = {
  labels: ['FRA', 'Atlantis'],
  values: [10, 20],
  series: [{ name: 'Rate', values: [10, 20] }],
}
const CITIES: ChartData = {
  labels: ['Paris', 'Xyzzyville'],
  values: [2.35, 0],
  series: [
    { name: 'Lon', values: [2.35, undefined] },
    { name: 'Lat', values: [48.85, undefined] },
  ],
}
const REGIONS: LayerConfig = { kind: 'regions', props: { value: 'Rate' } }
const BY_REGION: LayerConfig = { kind: 'symbols', props: { size: 'Rate' } }
const BY_LONLAT: LayerConfig = { kind: 'symbols', props: { at: 'lonlat', lon: 'Lon', lat: 'Lat', size: 'Lat' } }
const BY_NAME: LayerConfig = { kind: 'symbols', props: { at: 'place' } }

const CASES: [string, ChartData, ChartOptions, string[]][] = [
  ['colored regions', COUNTRIES, { layers: [REGIONS] }, ['1 row not matched: Atlantis']],
  ['symbols on regions', COUNTRIES, { layers: [BY_REGION] }, ['1 row not matched: Atlantis']],
  ['both, once', COUNTRIES, { layers: [REGIONS, BY_REGION] }, ['1 row not matched: Atlantis']],
  ['symbols on coordinates', CITIES, { layers: [BY_LONLAT] }, ['1 row could not be placed: Xyzzyville']],
  ['symbols on cities', CITIES, { layers: [BY_NAME] }, ['1 place not found: Xyzzyville']],
  ['a row left off the map', COUNTRIES, { layers: [REGIONS, BY_REGION], leaveOff: 'Atlantis' }, []],
  ['no layer that reads the rows', COUNTRIES, {}, []],
  ['a hidden layer', COUNTRIES, { layers: [{ kind: 'regions', props: { visible: 'false' } }] }, []],
]

describe('row notices', () => {
  let container: HTMLElement

  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''

  beforeEach(() => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  it.each(CASES)('are the ones the map shows with %s', async (_, data, options, expected) => {
    expect(await loadRowNotices(data, options)).toEqual(expected)
    await loadBasemap('world-countries')
    render(container, data, options)
    expect(notice()).toBe(expected.join(''))
  })

  it.each(CASES)('stay off the map with rowNotice = false, with %s', async (_, data, options, expected) => {
    const hidden = { ...options, rowNotice: false }
    expect(await loadRowNotices(data, hidden)).toEqual(expected)
    await loadBasemap('world-countries')
    render(container, data, hidden)
    expect(notice()).toBe('')
  })

  it.each([
    ['', '1 row not matched: Atlantis'],
    ['rowNotice = false', ''],
  ])('follow the chart file with "%s"', async (option, expected) => {
    await loadBasemap('world-countries')
    const source = `chart map { ${option} data { "FRA" = 10 "Atlantis" = 20 } regions { } }`
    const definition = astToDefinition(parse(source))
    renderChart(container, definition)
    expect(notice()).toBe(expected)
  })

  it('leave the other messages on the map', async () => {
    await Promise.all([loadBasemap('world-countries'), loadGazetteer()])
    render(container, COUNTRIES, { layers: [REGIONS], fit: 'Nowhere', rowNotice: false })
    expect(notice()).toBe('Region "Nowhere" not found')
  })

  it('are empty for a basemap that cannot be loaded', async () => {
    const options = { basemap: 'nowhere', layers: [REGIONS] }
    expect(await loadRowNotices(COUNTRIES, options)).toEqual([])
  })

  it('leave out the coordinates that a tile grid does not draw', async () => {
    const options = { basemap: 'us-states-hex', layers: [BY_LONLAT] }
    expect(await loadRowNotices(CITIES, options)).toEqual([])
  })
})
