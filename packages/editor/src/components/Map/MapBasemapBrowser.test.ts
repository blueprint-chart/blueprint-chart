import { mount } from '@vue/test-utils'
import { ChartType, loadCatalog } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'
import MapBasemapBrowser from './MapBasemapBrowser.vue'
import MapBasemapUpload from './MapBasemapUpload.vue'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, loadCatalog: vi.fn() }
})

const modalStub = {
  props: ['modelValue'],
  template: '<div v-if="modelValue"><slot /></div>',
}

describe('MapBasemapBrowser', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    vi.mocked(loadCatalog).mockReset().mockResolvedValue([])
    useMapLayers()
    useChartTypeOptions()
    useChartConfig().chartType.value = ChartType.Map
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const open = () => mount(MapBasemapBrowser, { props: { open: true }, global: { stubs: { BModal: modalStub } } })
  type Wrapper = ReturnType<typeof open>
  const cardOf = (wrapper: Wrapper, label: string) => wrapper.findAllComponents({ name: 'MapBasemapCard' }).find(card => card.props('label') === label)!

  async function search(wrapper: Wrapper, query: string) {
    await wrapper.find('input[type="search"]').setValue(query)
    await vi.advanceTimersByTimeAsync(200)
  }

  it('groups the cards and marks the current basemap', () => {
    const wrapper = open()
    expect(wrapper.findAll('h3').map(title => title.text())).toEqual(['Core', 'Cartograms'])
    expect(cardOf(wrapper, 'World countries').props('selected')).toBe(true)
    expect(cardOf(wrapper, 'US states').props('selected')).toBe(false)
  })

  it('says on the NUTS cards that they are for non-commercial use, before and after a search', async () => {
    const wrapper = open()
    const nutsLabel = 'Europe, regions (NUTS 2)'
    expect(cardOf(wrapper, nutsLabel).text()).toContain('Non-commercial use only')
    expect(cardOf(wrapper, 'World countries').text()).toBe('World countries')
    await search(wrapper, 'nuts')
    expect(cardOf(wrapper, nutsLabel).text()).toContain('Non-commercial use only')
  })

  it('picking a basemap sets the chart option and closes the browser', async () => {
    const wrapper = open()
    await cardOf(wrapper, 'US states').find('button').trigger('click')
    expect(useChartTypeOptions().currentOptions.value.basemap).toBe('us-states')
    expect(wrapper.emitted('update:open')).toEqual([[false]])
  })

  it('picking "None" removes the basemap', async () => {
    const wrapper = open()
    await cardOf(wrapper, 'None').find('button').trigger('click')
    expect(useChartTypeOptions().currentOptions.value.basemap).toBe('none')
  })

  it('a failed catalog load shows a message and keeps the core list', async () => {
    vi.mocked(loadCatalog).mockRejectedValue(new Error('offline'))
    const wrapper = open()
    await search(wrapper, 'kenya')
    expect(wrapper.text()).toContain('The online catalog is unavailable. Core maps and uploads still work.')
    expect(cardOf(wrapper, 'World countries').exists()).toBe(true)
  })

  it('says when nothing matches the search', async () => {
    const wrapper = open()
    await search(wrapper, 'atlantis')
    expect(wrapper.text()).toContain('No map matches "atlantis".')
  })

  it('starts a new search each time it opens', async () => {
    const wrapper = open()
    await search(wrapper, 'atlantis')
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    expect(wrapper.find<HTMLInputElement>('input[type="search"]').element.value).toBe('')
  })

  it('an uploaded geometry becomes a layer and the basemap, and the browser stays open', async () => {
    const wrapper = open()
    wrapper.findComponent(MapBasemapUpload).vm.$emit('imported', { name: 'communes', topojson: '{}' })
    await nextTick()
    expect(useMapLayers().getLayer('geometry', 'communes')?.props).toEqual({ topojson: '{}' })
    expect(useChartTypeOptions().currentOptions.value.basemap).toBe('geometry:communes')
    expect(cardOf(wrapper, 'communes').props()).toMatchObject({ selected: true, removable: true })
    expect(wrapper.emitted('update:open')).toBeUndefined()
  })

  it('keeps the current basemap while a layer draws it', async () => {
    const wrapper = open()
    wrapper.findComponent(MapBasemapUpload).vm.$emit('imported', { name: 'communes', topojson: '{}' })
    useMapLayers().addLayer('area', undefined, { geometry: 'communes' })
    await nextTick()
    expect(cardOf(wrapper, 'communes').props()).toMatchObject({ selected: true, removable: false })
  })

  it('removes an uploaded geometry from its card', async () => {
    const wrapper = open()
    wrapper.findComponent(MapBasemapUpload).vm.$emit('imported', { name: 'communes', topojson: '{}' })
    await nextTick()
    await wrapper.find('[aria-label="Remove communes"]').trigger('click')
    expect(useMapLayers().getLayer('geometry', 'communes')).toBeUndefined()
    expect(useChartTypeOptions().currentOptions.value.basemap).toBe('world-countries')
  })
})
