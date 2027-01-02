import { flushPromises, mount } from '@vue/test-utils'
import { ChartType, loadBasemap, loadCatalog, retryMap } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptions, type ChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'
import { usePreviewContainer } from '@/stores/previewContainer'
import { WORLD } from '@/utils/map/testBasemap'
import MapBasemapSection from './MapBasemapSection.vue'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, loadBasemap: vi.fn(), loadCatalog: vi.fn(), retryMap: vi.fn() }
})

const KENYA = { id: 'gb:KEN-ADM1', label: 'Kenya, level 1 (ADM1)', country: 'Kenya', iso3: 'KEN', level: 1 as const }
const NAME = '.map-basemap-section__current__name'
const PROJECTION = '#map-basemap-projection'
const FAILURE = '.map-basemap-failure'

describe('MapBasemapSection', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(loadCatalog).mockReset().mockResolvedValue([KENYA])
    vi.mocked(loadBasemap).mockReset().mockResolvedValue(WORLD)
    vi.mocked(retryMap).mockReset()
    useMapLayers()
    useChartTypeOptions()
    useChartConfig().chartType.value = ChartType.Map
  })

  const open = () => mount(MapBasemapSection, { global: { stubs: { MapBasemapBrowser: true } } })

  it('names the current basemap, core or uploaded, without any network call', async () => {
    const wrapper = open()
    expect(wrapper.find(NAME).text()).toBe('World countries')
    useChartTypeOptions().setOption('basemap', 'geometry:communes')
    await flushPromises()
    expect(wrapper.find(NAME).text()).toBe('communes')
    expect(loadCatalog).not.toHaveBeenCalled()
  })

  it('names the empty basemap "None"', () => {
    useChartTypeOptions().setOption('basemap', 'none')
    expect(open().find(NAME).text()).toBe('None')
  })

  it('names a hosted basemap from the catalog', async () => {
    useChartTypeOptions().setOption('basemap', KENYA.id)
    const wrapper = open()
    await flushPromises()
    expect(wrapper.find(NAME).text()).toBe(KENYA.label)
  })

  it('names a hosted basemap by its code when the catalog is unavailable', async () => {
    vi.mocked(loadCatalog).mockRejectedValue(new Error('offline'))
    useChartTypeOptions().setOption('basemap', KENYA.id)
    const wrapper = open()
    await flushPromises()
    expect(wrapper.find(NAME).text()).toBe('KEN ADM1')
  })

  it('says that a NUTS basemap is for non-commercial use, and nothing for an open one', async () => {
    const wrapper = open()
    expect(wrapper.text()).not.toContain('Non-commercial use only')
    useChartTypeOptions().setOption('basemap', 'nuts-2')
    await nextTick()
    expect(wrapper.text()).toContain('Non-commercial use only')
  })

  it('opens the browser', async () => {
    const wrapper = open()
    await wrapper.find('button').trigger('click')
    expect(wrapper.findComponent({ name: 'MapBasemapBrowser' }).props('open')).toBe(true)
  })

  describe('when the basemap fails to load', () => {
    async function openFailed() {
      vi.mocked(loadBasemap).mockRejectedValue(new Error('offline'))
      const wrapper = open()
      await flushPromises()
      return wrapper
    }

    const buttonOf = (wrapper: ReturnType<typeof open>, label: string) =>
      wrapper.findAll(`${FAILURE} button`).find(button => button.text() === label)

    it('says so, and asks the map to try again', async () => {
      const preview = document.createElement('div')
      usePreviewContainer().containerRef.value = preview
      const wrapper = await openFailed()
      expect(wrapper.find(FAILURE).text()).toContain('This basemap could not be loaded.')
      await buttonOf(wrapper, 'Try again')!.trigger('click')
      expect(retryMap).toHaveBeenCalledExactlyOnceWith(preview)
    })

    it('offers another basemap', async () => {
      const wrapper = await openFailed()
      await buttonOf(wrapper, 'Choose another basemap')!.trigger('click')
      expect(wrapper.findComponent({ name: 'MapBasemapBrowser' }).props('open')).toBe(true)
    })

    it('does not try again a basemap that does not exist', async () => {
      useChartTypeOptions().setOption('basemap', 'nope')
      const wrapper = await openFailed()
      expect(buttonOf(wrapper, 'Try again')).toBeUndefined()
      expect(buttonOf(wrapper, 'Choose another basemap')).toBeDefined()
    })

    it('does not try again a hosted basemap that the catalog does not list', async () => {
      useChartTypeOptions().setOption('basemap', 'gb:XXX-ADM1')
      const wrapper = await openFailed()
      expect(buttonOf(wrapper, 'Try again')).toBeUndefined()
      expect(buttonOf(wrapper, 'Choose another basemap')).toBeDefined()
    })

    it('tries again a hosted basemap when the catalog fails too', async () => {
      vi.mocked(loadCatalog).mockRejectedValue(new Error('offline'))
      useChartTypeOptions().setOption('basemap', KENYA.id)
      const wrapper = await openFailed()
      expect(buttonOf(wrapper, 'Try again')).toBeDefined()
    })

    it('says nothing once it is loaded', async () => {
      const wrapper = open()
      await flushPromises()
      expect(wrapper.find(FAILURE).exists()).toBe(false)
    })
  })

  it('offers the projections, "Automatic" first, and writes the choice', async () => {
    const wrapper = open()
    const options = wrapper.findAll(`${PROJECTION} option`).map(option => option.text())
    expect(options[0]).toBe('Automatic')
    expect(options).toContain('Mercator')
    await wrapper.find(PROJECTION).setValue('mercator')
    expect(useChartTypeOptions().currentOptions.value.projection).toBe('mercator')
  })

  describe('distortion warning', () => {
    const WARNING = '.map-basemap-section__distortion'
    const CANADA = 'gb:CAN-ADM1'

    beforeEach(() => {
      useChartConfig().data.value = 'series = "Rate"\n"France" = 1.5\n"Japan" = 2.5'
      useMapLayers().addLayer('regions', undefined, { value: 'Rate' })
    })

    function openWith(options: Partial<ChartTypeOptions>) {
      useChartTypeOptions().store[ChartType.Map] = options
      return open()
    }

    it('shows next to the projection as soon as mercator is picked, and leaves with it', async () => {
      const wrapper = open()
      expect(wrapper.find(WARNING).exists()).toBe(false)
      await wrapper.find(PROJECTION).setValue('mercator')
      expect(wrapper.find(WARNING).text()).toContain('Mercator inflates areas far from the equator.')
      expect(wrapper.find(`${WARNING} a`).attributes('href')).toBe('https://docs.blueprintchart.com/handbook/maps')
      await wrapper.find(PROJECTION).setValue('')
      expect(wrapper.find(WARNING).exists()).toBe(false)
    })

    it.each([
      ['in mercator', { basemap: CANADA, projection: 'mercator' }, 'conic-equal-area'],
      ['over street tiles', { basemap: CANADA, tiles: 'light' }, 'Street tiles set this projection'],
      ['over the relief', { basemap: CANADA, relief: true }, 'The relief sets this projection'],
    ])('shows for a large country %s', (_, options, advice) => {
      expect(openWith(options).find(WARNING).text()).toContain(advice)
    })

    it.each([
      ['a large country in its default projection', { basemap: CANADA }],
      ['a small country', { basemap: KENYA.id, projection: 'mercator' }],
      ['a map framed on a region', { projection: 'mercator', fit: 'FRA' }],
      ['a zoomed map', { projection: 'mercator', zoom: '5' }],
    ])('does not show for %s', (_, options) => {
      expect(openWith(options).find(WARNING).exists()).toBe(false)
    })

    it('does not show when the regions are hidden', () => {
      useMapLayers().setLayerProp('regions', undefined, 'visible', 'false')
      expect(openWith({ projection: 'mercator' }).find(WARNING).exists()).toBe(false)
    })
  })

  it('hides the projection for a cartogram, which has none', () => {
    useChartTypeOptions().setOption('basemap', 'us-states-hex')
    expect(open().find(PROJECTION).exists()).toBe(false)
  })
})
