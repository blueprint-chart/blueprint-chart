import { ChartType, importGeometry, loadCatalog } from '@blueprint-chart/lib'
import type { CatalogEntry } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useMapLayers } from '@/stores/mapLayers'
import { useBasemapCatalog } from './useBasemapCatalog'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, loadCatalog: vi.fn() }
})

function hosted(country: string, iso3: string, level: CatalogEntry['level']): CatalogEntry {
  return { id: `gb:${iso3}-ADM${level}`, label: `${country}, level ${level} (ADM${level})`, country, iso3, level }
}

const CATALOG = [
  hosted('Kenya', 'KEN', 0),
  hosted('Kenya', 'KEN', 1),
  hosted('Kenya', 'KEN', 2),
  hosted('Côte d\'Ivoire', 'CIV', 1),
]

const SQUARE = { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]] }
const DIAGONAL = { type: 'LineString', coordinates: [[0, 0], [10, 10]] }
const AREA = importGeometry(JSON.stringify(SQUARE)).topojson
const LINE = importGeometry(JSON.stringify(DIAGONAL)).topojson

describe('useBasemapCatalog', () => {
  let scope: ReturnType<typeof effectScope>

  const open = () => scope.run(() => useBasemapCatalog())!
  const titlesOf = ({ groups }: ReturnType<typeof useBasemapCatalog>) => groups.value.map(group => group.title)
  const idsOf = ({ groups }: ReturnType<typeof useBasemapCatalog>, title: string) => {
    const group = groups.value.find(candidate => candidate.title === title)
    return group?.items.map(item => item.id)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    vi.mocked(loadCatalog).mockReset().mockResolvedValue(CATALOG)
    scope = effectScope()
  })

  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
  })

  it('lists core basemaps and cartograms without any network call', async () => {
    const catalog = open()
    await vi.advanceTimersByTimeAsync(1000)
    expect(titlesOf(catalog)).toEqual(['Core', 'Cartograms'])
    expect(idsOf(catalog, 'Core')).toEqual(expect.arrayContaining(['world-countries', 'us-states', 'nuts-2']))
    expect(idsOf(catalog, 'Cartograms')).toEqual(['us-states-hex', 'eu-countries-tiles', 'world-countries-tiles'])
    expect(catalog.status.value).toBe('idle')
    expect(loadCatalog).not.toHaveBeenCalled()
  })

  it('offers no basemap at all', () => {
    const [core] = open().groups.value
    expect(core.items[0]).toMatchObject({ id: 'none', label: 'None' })
  })

  it('searching "kenya" shows the hosted ADM0, ADM1 and ADM2 entries', async () => {
    const catalog = open()
    catalog.query.value = 'kenya'
    await vi.advanceTimersByTimeAsync(200)
    expect(catalog.status.value).toBe('ready')
    expect(titlesOf(catalog)).toEqual(['Countries and regions'])
    expect(idsOf(catalog, 'Countries and regions')).toEqual(['gb:KEN-ADM0', 'gb:KEN-ADM1', 'gb:KEN-ADM2'])
  })

  it('search is debounced by 200 ms and accent-insensitive', async () => {
    const catalog = open()
    catalog.query.value = 'cote d ivoire'
    await vi.advanceTimersByTimeAsync(199)
    expect(loadCatalog).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(idsOf(catalog, 'Countries and regions')).toEqual(['gb:CIV-ADM1'])
  })

  it('narrows the core basemaps to the search', async () => {
    const catalog = open()
    catalog.query.value = 'us states'
    await vi.advanceTimersByTimeAsync(200)
    expect(idsOf(catalog, 'Core')).toEqual(['us-states'])
    expect(idsOf(catalog, 'Cartograms')).toEqual(['us-states-hex'])
  })

  it('a failed catalog load reports an error and keeps the core list', async () => {
    vi.mocked(loadCatalog).mockRejectedValue(new Error('offline'))
    const catalog = open()
    catalog.query.value = 'kenya'
    await vi.advanceTimersByTimeAsync(200)
    expect(catalog.status.value).toBe('error')
    expect(titlesOf(catalog)).toEqual(['Core', 'Cartograms'])
  })

  it('lists the geometries uploaded with the chart first', () => {
    useChartConfig().chartType.value = ChartType.Map
    useMapLayers().addLayer('geometry', 'communes', { topojson: AREA })
    const catalog = open()
    expect(titlesOf(catalog)[0]).toBe('In this chart')
    expect(catalog.groups.value[0].items).toEqual([{ id: 'geometry:communes', label: 'communes' }])
  })

  it('leaves out the geometries without areas, and those that a layer draws', () => {
    useChartConfig().chartType.value = ChartType.Map
    const { addLayer } = useMapLayers()
    addLayer('geometry', 'river', { topojson: LINE })
    addLayer('geometry', 'broken', { topojson: 'nope' })
    addLayer('geometry', 'zone', { topojson: AREA })
    addLayer('area', undefined, { geometry: 'zone' })
    expect(titlesOf(open())).toEqual(['Core', 'Cartograms'])
  })
})
