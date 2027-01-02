import { mount } from '@vue/test-utils'
import { findButton, openLayer } from '@/utils/map/testMap'
import MapMarkerForm from './MapMarkerForm.vue'
import MapPlaceSearch from './MapPlaceSearch.vue'

const PARIS = { label: 'Paris', detail: 'France', lonLat: [2.3514992, 48.8566101] }

describe('MapMarkerPosition', () => {
  function open() {
    const map = openLayer('marker', { at: '-8,12.65', color: 'red' }, 'Bamako')
    const wrapper = mount(MapMarkerForm, { attachTo: document.body })
    const position = wrapper.find<HTMLInputElement>('#map-marker-position')
    return { ...map, wrapper, position }
  }

  it('shows the position latitude first, and takes new coordinates', async () => {
    const { wrapper, layer, position } = open()
    expect(wrapper.find('label[for="map-marker-position"]').text()).toBe('Position (latitude, longitude)')
    expect(position.element.value).toBe('12.65, -8')
    await position.setValue('48.85, 2.35')
    expect(layer.value).toEqual({ kind: 'marker', target: 'Bamako', props: { at: '2.35,48.85', color: 'red' } })
    wrapper.unmount()
  })

  it.each(['', '95, 10', 'Paris'])('refuses "%s" and keeps the marker in place', async (text) => {
    const { wrapper, layer, position } = open()
    await position.setValue(text)
    expect(wrapper.text()).toContain('Enter a latitude and a longitude, such as 48.85, 2.35.')
    expect(layer.value.props.at).toBe('-8,12.65')
    wrapper.unmount()
  })

  it('follows a marker that is dragged', async () => {
    const { wrapper, setLayerPropAt, pickedIndex, position } = open()
    await position.setValue('Paris')
    setLayerPropAt(pickedIndex.value!, 'at', '-7,13')
    await nextTick()
    expect(position.element.value).toBe('13, -7')
    wrapper.unmount()
  })

  it('moves the marker to a searched place, and keeps its name', async () => {
    const { wrapper, layer } = open()
    expect(wrapper.findComponent(MapPlaceSearch).exists()).toBe(false)
    await findButton(wrapper, 'Search a new place').trigger('click')
    expect(() => findButton(wrapper, 'Place on map')).toThrow()
    wrapper.findComponent(MapPlaceSearch).vm.$emit('pick', PARIS)
    await nextTick()
    await nextTick()
    expect(layer.value).toEqual({ kind: 'marker', target: 'Bamako', props: { at: '2.3515,48.85661', color: 'red' } })
    expect(wrapper.findComponent(MapPlaceSearch).exists()).toBe(false)
    expect(document.activeElement).toBe(findButton(wrapper, 'Search a new place').element)
    wrapper.unmount()
  })
})
