import { mount } from '@vue/test-utils'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartHistory } from '@/stores/chartHistory'
import { useChartSession } from '@/stores/chartSession'
import { useEditorPanel } from '@/stores/editorPanel'
import { useMarkerPlacementStore } from '@/stores/markerPlacement'
import { usePanel } from '@/stores/panel'
import { findButton, openMap } from '@/utils/map/testMap'
import MapMarkersSection from './MapMarkersSection.vue'
import MapPlaceSearch from './MapPlaceSearch.vue'

const PARIS = { label: 'Paris', detail: 'France', lonLat: [2.3514992, 48.8566101] }

describe('MapMarkersSection', () => {
  let map: ReturnType<typeof openMap>

  const markers = () => map.layers.value.filter(({ kind }) => kind === 'marker')

  async function openSearch() {
    const wrapper = mount(MapMarkersSection, { attachTo: document.body })
    await findButton(wrapper, 'Add marker').trigger('click')
    return wrapper
  }

  beforeEach(() => {
    localStorage.clear()
    map = openMap()
  })

  it('picking a result adds a marker with at = "lon,lat" rounded to 5 decimals and selects it', async () => {
    const wrapper = await openSearch()
    wrapper.findComponent(MapPlaceSearch).vm.$emit('pick', PARIS)
    await nextTick()
    await nextTick()
    expect(markers()).toEqual([{ kind: 'marker', target: 'Paris', props: { at: '2.3515,48.85661' } }])
    expect(map.pickedIndex.value).toBe(1)
    expect(wrapper.findComponent(MapPlaceSearch).exists()).toBe(false)
    expect(document.activeElement).toBe(findButton(wrapper, 'Paris').element)

    await findButton(wrapper, 'Add marker').trigger('click')
    wrapper.findComponent(MapPlaceSearch).vm.$emit('pick', PARIS)
    expect(markers().map(({ target }) => target)).toEqual(['Paris', 'Paris 2'])
    wrapper.unmount()
  })

  describe('the first place found on a map without data', () => {
    async function pickParis() {
      const wrapper = await openSearch()
      wrapper.findComponent(MapPlaceSearch).vm.$emit('pick', PARIS)
      await nextTick()
      wrapper.unmount()
      return map.options.currentOptions.value
    }

    beforeEach(() => {
      useChartConfig().data.value = ''
      map.reset()
    })

    it('zooms the map to it, on its streets, as a single step to undo', async () => {
      const { undo } = useChartHistory()
      useChartSession().createSession()
      await nextTick()
      expect(await pickParis()).toMatchObject({ center: '2.3515,48.85661', zoom: '14', tiles: 'light' })
      undo()
      expect(markers()).toEqual([])
      expect(map.options.currentOptions.value.center).toBeFalsy()
    })

    it('keeps the background style already chosen', async () => {
      map.options.setOption('tiles', 'dark')
      expect(await pickParis()).toMatchObject({ zoom: '14', tiles: 'dark' })
    })

    it.each<[string, () => void]>([
      ['has a view', () => map.options.setOption('zoom', '4')],
      ['fits a region', () => map.options.setOption('fit', 'FRA')],
      ['has another marker', () => map.addLayer('marker', 'Rome', { at: '12,41' })],
      ['has a line', () => map.addLayer('path')],
      ['colors regions', () => map.addLayer('regions')],
      ['has a projection that ignores the view', () => map.options.setOption('basemap', 'us-states')],
    ])('leaves the view of a map that %s', async (_, change) => {
      change()
      const { center, tiles = 'none' } = await pickParis()
      expect(center).toBeFalsy()
      expect(tiles).toBe('none')
    })
  })

  it('"Place on map" waits for a click, out of the way of the map on a narrow screen', async () => {
    const { activeTab, selectTab } = useEditorPanel()
    const placement = useMarkerPlacementStore()
    selectTab('layers')
    const wrapper = await openSearch()
    await findButton(wrapper, 'Place on map').trigger('click')
    expect(placement.placing).toBe(true)
    expect(activeTab.value).toBe('layers')
    expect(document.activeElement).toBe(findButton(wrapper, 'Add marker').element)

    usePanel().openDrawer()
    await findButton(wrapper, 'Add marker').trigger('click')
    await findButton(wrapper, 'Place on map').trigger('click')
    expect(activeTab.value).toBe('')
    wrapper.unmount()
  })

  it('offers "Place on map" only while a map is drawn', async () => {
    useChartConfig().data.value = ''
    const wrapper = await openSearch()
    expect(findButton(wrapper, 'Place on map').attributes('disabled')).toBeDefined()
    map.addLayer('marker', 'Paris', { at: '2,48' })
    await nextTick()
    expect(findButton(wrapper, 'Place on map').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('deleting a marker asks nothing and is undoable', async () => {
    map.addLayer('marker', 'Paris', { at: '2,48' })
    map.addLayer('marker', 'Rome', { at: '12,41' })
    const { undo } = useChartHistory()
    useChartSession().createSession()
    await nextTick()
    const wrapper = mount(MapMarkersSection, { attachTo: document.body })
    await findButton(wrapper, 'Remove Paris').trigger('click')
    await nextTick()
    expect(markers().map(({ target }) => target)).toEqual(['Rome'])
    expect(document.activeElement).toBe(findButton(wrapper, 'Rome').element)
    undo()
    expect(markers()).toHaveLength(2)
    wrapper.unmount()
  })

  it('hides and shows a marker', async () => {
    map.addLayer('marker', 'Paris', { at: '2,48' })
    const wrapper = mount(MapMarkersSection)
    await findButton(wrapper, 'Hide Paris').trigger('click')
    expect(markers()[0].props.visible).toBe('false')
    await findButton(wrapper, 'Show Paris').trigger('click')
    expect(markers()[0].props).not.toHaveProperty('visible')
  })

  it('says why a map without coordinates takes no marker', () => {
    map.options.setOption('basemap', 'us-states-hex')
    const wrapper = mount(MapMarkersSection)
    expect(findButton(wrapper, 'Add marker').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Markers need a geographic basemap.')
  })
})
