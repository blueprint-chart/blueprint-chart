import { mount } from '@vue/test-utils'
import type { PlaceResult } from '@/composables/usePlaceSearch'
import { findButton } from '@/utils/map/testMap'
import MapPlaceSearch from './MapPlaceSearch.vue'

const search = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))

vi.mock('@/composables/usePlaceSearch', () => ({
  usePlaceSearch: () => search.current,
}))

function open(status: string, results: PlaceResult[] = [], canPlace = true) {
  search.current = { query: ref('Paris'), results: ref(results), status: ref(status) }
  return mount(MapPlaceSearch, { props: { canPlace } })
}

describe('MapPlaceSearch', () => {
  it('lists the places and emits the one picked', async () => {
    const paris: PlaceResult = { label: 'Paris', detail: 'France', lonLat: [2.35, 48.85] }
    const texas: PlaceResult = { label: 'Paris', detail: 'Texas, United States', lonLat: [-95.5, 33.6] }
    const wrapper = open('ready', [paris, texas])
    const places = wrapper.findAll('.map-place-search__results__item__place')
    expect(places.map(place => place.text())).toEqual(['Paris France', 'Paris Texas, United States'])
    await places[1].trigger('click')
    expect(wrapper.emitted('pick')).toEqual([[texas]])
  })

  it.each([
    ['error', 'Place search is unavailable. Click the map or type coordinates instead.'],
    ['empty', 'No place matches "Paris".'],
    ['invalid', 'These coordinates are not valid. Type the latitude first, as in 48.85, 2.35.'],
    ['loading', 'Searching…'],
    ['idle', ''],
  ])('status %s says "%s"', (status, message) => {
    const wrapper = open(status)
    expect(wrapper.find('[role="status"]').text()).toBe(message)
  })

  it('offers to place the marker on the map', async () => {
    const wrapper = open('error')
    await findButton(wrapper, 'Place on map').trigger('click')
    expect(wrapper.emitted('place')).toHaveLength(1)
  })

  it('says why there is no map to click', () => {
    const wrapper = open('idle', [], false)
    expect(findButton(wrapper, 'Place on map').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('The map is empty. Search a place or type coordinates instead.')
  })

  it('only searches for a marker that is already on the map', () => {
    search.current = { query: ref('Paris'), results: ref([]), status: ref('error') }
    const wrapper = mount(MapPlaceSearch, { props: { searchOnly: true } })
    expect(wrapper.find('.map-place-search__place').exists()).toBe(false)
    expect(wrapper.find('.map-place-search__hint').exists()).toBe(false)
    expect(wrapper.find('[role="status"]').text()).toBe('Place search is unavailable. Type coordinates instead.')
  })
})
