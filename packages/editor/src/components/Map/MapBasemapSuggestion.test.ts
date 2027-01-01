import { flushPromises, mount } from '@vue/test-utils'
import { ChartType, findBasemapEntry, loadBasemap, suggestBasemap } from '@blueprint-chart/lib'
import type { Basemap } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useDataTable } from '@/stores/dataTable'
import { useMapLayers } from '@/stores/mapLayers'
import { WORLD } from '@/utils/map/testBasemap'
import MapBasemapSuggestion from './MapBasemapSuggestion.vue'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, loadBasemap: vi.fn(), suggestBasemap: vi.fn() }
})

const STATES = ['California', 'Texas', 'Ohio']
const scrollIntoView = vi.fn()
const US_STATES: Basemap = {
  entry: findBasemapEntry('us-states')!,
  features: STATES.map(name => ({ ...WORLD.features[0], properties: { id: name, name } })),
}

function suggest(id: string, matched: number) {
  vi.mocked(suggestBasemap).mockResolvedValue({ entry: findBasemapEntry(id)!, matched })
}

async function open(labels: string[], props: { reveal?: boolean } = {}) {
  const table = useDataTable()
  table.loadParsed({ columns: ['Place', 'Rate'], rows: labels.map(label => [label, '1.5']) })
  useChartConfig()._base.data.value = table.serialize()
  const wrapper = mount(MapBasemapSuggestion, { props })
  await flushPromises()
  return wrapper
}

describe('MapBasemapSuggestion', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    scrollIntoView.mockReset()
    Element.prototype.scrollIntoView = scrollIntoView
    vi.mocked(loadBasemap).mockReset().mockResolvedValue(WORLD)
    vi.mocked(suggestBasemap).mockReset().mockResolvedValue(undefined)
    useMapLayers()
    useChartTypeOptions()
    useChartConfig().chartType.value = ChartType.Map
  })

  it('names the basemap that fits the data and opens it in one click', async () => {
    suggest('us-states', 3)
    const wrapper = await open(STATES)
    expect(wrapper.text()).toContain('3 of 3 rows match the basemap "US states".')
    const button = wrapper.find('button')
    expect(button.text()).toBe('Use US states')
    vi.mocked(loadBasemap).mockResolvedValue(US_STATES)
    await button.trigger('click')
    expect(useChartTypeOptions().currentOptions.value.basemap).toBe('us-states')
    await flushPromises()
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('does not count the rows left off the map', async () => {
    useChartTypeOptions().setOption('leaveOff', 'Atlantis')
    suggest('us-states', 3)
    const wrapper = await open([...STATES, 'Atlantis'])
    expect(suggestBasemap).toHaveBeenLastCalledWith(STATES)
    expect(wrapper.text()).toContain('3 of 3 rows match')
  })

  it('scrolls to the offer when it has to be revealed', async () => {
    suggest('us-states', 3)
    await open(STATES, { reveal: true })
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })
  })

  it('leaves the panel where it is otherwise', async () => {
    suggest('us-states', 3)
    await open(STATES)
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('keeps a long basemap name inside the box', async () => {
    suggest('nuts-1', 2)
    const wrapper = await open(['Bretagne', 'Corse'])
    expect(wrapper.find('button').classes()).toContain('button-icon--truncate')
  })

  it('never replaces the basemap by itself', async () => {
    useChartTypeOptions().setOption('basemap', 'continents')
    suggest('us-states', 3)
    await open(STATES)
    expect(useChartTypeOptions().currentOptions.value.basemap).toBe('continents')
  })

  it('shows the limit on the use of the boundaries before they are picked', async () => {
    suggest('nuts-1', 2)
    const wrapper = await open(['Bretagne', 'Corse'])
    expect(wrapper.text()).toContain('Non-commercial use only')
  })

  it('offers nothing that matches no more rows than the current basemap', async () => {
    suggest('nuts-0', 2)
    const wrapper = await open(['France', 'Greece', 'Atlantis'])
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('offers nothing for a map without regions', async () => {
    useChartTypeOptions().setOption('basemap', 'none')
    suggest('us-states', 3)
    const wrapper = await open(STATES)
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('does not offer the current basemap when only the "Match by" setting is wrong', async () => {
    useMapLayers().setLayerProp('regions', undefined, 'key', 'iso2')
    suggest('world-countries', 2)
    const wrapper = await open(['France', 'Japan'])
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it.each(['iso3', 'fips'])('matches rows automatically on the new basemap when they were matched by %s', async (key) => {
    useMapLayers().setLayerProp('regions', undefined, 'key', key)
    suggest('us-states', 3)
    const wrapper = await open(STATES)
    await wrapper.find('button').trigger('click')
    expect(useMapLayers().getLayer('regions')?.props).not.toHaveProperty('key')
  })
})
