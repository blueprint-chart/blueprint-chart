import { flushPromises, mount } from '@vue/test-utils'
import { ChartType, findBasemapEntry, loadBasemap, suggestBasemap } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useDataTable } from '@/stores/dataTable'
import { useMapLayers } from '@/stores/mapLayers'
import { WORLD } from '@/utils/map/testBasemap'
import MapMatchSection from './MapMatchSection.vue'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, loadBasemap: vi.fn(), suggestBasemap: vi.fn() }
})

const SUMMARY = '.map-match-summary'
const COUNT = '.map-match-section__count'
const KEY = '#map-match-key'
const UNMATCHED = '.map-match-unmatched-item'
const CHOICE = '.map-match-unmatched-item__choices__choice'
const LEAVE_OFF = '.map-match-unmatched-item__leave-off'
const FUZZY = '.map-match-fuzzy-list__item'

async function open(labels: string[], values = labels.map(() => '1.5')) {
  const table = useDataTable()
  table.loadParsed({ columns: ['Country', 'Amount'], rows: labels.map((label, row) => [label, values[row]]) })
  useChartConfig()._base.data.value = table.serialize()
  const wrapper = mount(MapMatchSection)
  await flushPromises()
  return wrapper
}

describe('MapMatchSection', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(loadBasemap).mockReset().mockResolvedValue(WORLD)
    vi.mocked(suggestBasemap).mockReset().mockResolvedValue(undefined)
    useMapLayers()
    useChartTypeOptions()
    useChartConfig().chartType.value = ChartType.Map
  })

  it('summarises the match', async () => {
    const wrapper = await open(['France', 'Japan', 'Atlantis'])
    expect(wrapper.find(SUMMARY).text()).toBe('2 of 3 rows matched by name')
  })

  it('lists unmatched rows with only the regions of a close name, and counts them in the header', async () => {
    const wrapper = await open(['Japan', 'Frnc', 'Atlantis'])
    const items = wrapper.findAll(UNMATCHED)
    expect(items.map(item => item.find('.map-match-unmatched-item__label').text())).toEqual(['Frnc', 'Atlantis'])
    expect(items.map(item => item.findAll(CHOICE).map(choice => choice.text()))).toEqual([['France'], []])
    expect(wrapper.find(COUNT).text()).toContain('2')
  })

  it('leaves a row off the map without changing the data', async () => {
    const wrapper = await open(['Japan', 'Atlantis', 'Portland, Oregon', 'Atlantis'])
    await wrapper.find(LEAVE_OFF).trigger('click')
    expect(wrapper.findAll(UNMATCHED)).toHaveLength(1)
    expect(wrapper.find(SUMMARY).text()).toBe('1 of 2 rows matched by name')

    await wrapper.find(LEAVE_OFF).trigger('click')
    expect(wrapper.find(UNMATCHED).exists()).toBe(false)
    expect(wrapper.find(COUNT).exists()).toBe(false)
    expect(wrapper.find('.map-match-summary--success').text()).toBe('1 row matched by name')
    expect(useChartTypeOptions().currentOptions.value.leaveOff).toBe('Atlantis,"Portland, Oregon"')
    expect(useDataTable().rows.value).toHaveLength(4)
  })

  it('picking a suggestion renames the row in the data and the row leaves the list', async () => {
    const wrapper = await open(['Japan', 'Frnc'])
    await wrapper.find(`${UNMATCHED} button`).trigger('click')
    expect(useDataTable().rows.value).toEqual([['Japan', '1.5'], ['France', '1.5']])
    expect(wrapper.find(UNMATCHED).exists()).toBe(false)
    expect(wrapper.find(COUNT).exists()).toBe(false)
    expect(wrapper.find(SUMMARY).text()).toBe('All 2 rows matched by name')
  })

  it('picking a suggestion writes the code when rows match by code', async () => {
    const wrapper = await open(['JPN', 'NGA', 'FRX'])
    const [suggestion] = wrapper.findAll(`${UNMATCHED} button`)
    expect(suggestion.text()).toBe('France (FRA)')
    await suggestion.trigger('click')
    expect(useDataTable().rows.value[2]).toEqual(['FRA', '1.5'])
    expect(wrapper.find(SUMMARY).text()).toBe('All 3 rows matched by ISO 3 code')
  })

  it('lists approximate matches for review, with an "Accept" that renames the row', async () => {
    const wrapper = await open(['Japan', 'Frnace'])
    const item = wrapper.find(FUZZY)
    expect(item.text()).toContain('Frnace → France')
    await item.find('button').trigger('click')
    expect(useDataTable().rows.value[1]).toEqual(['France', '1.5'])
    expect(wrapper.find(FUZZY).exists()).toBe(false)
  })

  it('lists duplicate rows that point at the same region', async () => {
    const wrapper = await open(['France', 'FRANCE', 'Japan'])
    expect(wrapper.find('.map-match-duplicate-list').text()).toContain('FRANCE')
  })

  it('the "Match by" select offers only the keys the basemap has, plus Automatic', async () => {
    const wrapper = await open(['France'])
    const options = wrapper.findAll(`${KEY} option`).map(option => option.text())
    expect(options).toEqual(['Automatic', 'Name', 'ISO 2 code', 'ISO 3 code'])
    await wrapper.find(KEY).setValue('iso3')
    expect(useMapLayers().getLayer('regions')?.props.key).toBe('iso3')
    await wrapper.find(KEY).setValue('')
    expect(useMapLayers().getLayer('regions')?.props).not.toHaveProperty('key')
  })

  it('everything matched shows a quiet success state, not an empty list', async () => {
    const wrapper = await open(['France', 'Japan'])
    expect(wrapper.find('.map-match-summary--success').text()).toBe('All 2 rows matched by name')
    expect(wrapper.find('ul').exists()).toBe(false)
    expect(wrapper.find(COUNT).exists()).toBe(false)
  })

  it('no rows matched explains the likely cause', async () => {
    const wrapper = await open(['Atlantis', 'Mordor'])
    expect(wrapper.find(SUMMARY).text()).toBe('No row matches this map. Check the basemap, or the "Match by" setting.')
  })

  it('offers the basemap that fits the rows', async () => {
    vi.mocked(suggestBasemap).mockResolvedValue({ entry: findBasemapEntry('us-states')!, matched: 2 })
    const wrapper = await open(['Texas', 'Ohio'])
    expect(wrapper.find('.map-basemap-suggestion button').text()).toBe('Use US states')
  })

  it('shows the raw-counts hint from validation with a link to the handbook page', async () => {
    const wrapper = await open(['France', 'Japan'], ['68000000', '124000000'])
    const hint = wrapper.find('.map-match-section__body__hint')
    expect(hint.text()).toContain('Normalize the values (per capita, per km², share) or use a symbols layer.')
    expect(hint.find('a').attributes('href')).toBe('https://docs.blueprintchart.com/handbook/maps')
  })

  it('has no raw-counts hint for normalized values', async () => {
    const wrapper = await open(['France', 'Japan'])
    expect(wrapper.find('.map-match-section__body__hint').exists()).toBe(false)
  })

  it('the summary is a live region so screen readers hear the count change', async () => {
    const wrapper = mount(MapMatchSection)
    const { element } = wrapper.find(SUMMARY)
    expect(element.getAttribute('aria-live')).toBe('polite')
    await flushPromises()
    expect(wrapper.find(SUMMARY).element).toBe(element)
  })
})
