import { mount } from '@vue/test-utils'
import { findButton, openLayer, optionTexts } from '@/utils/map/testMap'
import MapSymbolsPlacement from './MapSymbolsPlacement.vue'

describe('MapSymbolsPlacement', () => {
  it('symbols: placement switch shows region key, or lon/lat column selects, or the place column select', async () => {
    const { layer } = openLayer('symbols')
    const wrapper = mount(MapSymbolsPlacement)
    const selects = () => wrapper.findAll('select').map(select => select.attributes('id'))
    expect(selects()).toEqual(['map-symbols-key'])
    expect(optionTexts(wrapper, '#map-symbols-key')).toEqual(['Automatic', 'Name', 'ISO 2 code', 'ISO 3 code'])

    await findButton(wrapper, 'Coordinates').trigger('click')
    expect(layer.value.props.at).toBe('lonlat')
    expect(selects()).toEqual(['map-symbols-lon', 'map-symbols-lat'])

    await findButton(wrapper, 'Place name').trigger('click')
    expect(layer.value.props.at).toBe('place')
    expect(selects()).toEqual(['map-symbols-place'])
    await wrapper.find('#map-symbols-place').setValue('City')
    expect(layer.value.props.place).toBe('City')

    await findButton(wrapper, 'Region').trigger('click')
    expect(layer.value.props).not.toHaveProperty('at')
  })

  it('symbols: lon/lat selects pre-pick columns named lon/lng/longitude and lat/latitude', async () => {
    const { layer } = openLayer('symbols')
    const wrapper = mount(MapSymbolsPlacement)
    await findButton(wrapper, 'Coordinates').trigger('click')
    expect(layer.value.props).toMatchObject({ lon: 'Lng', lat: 'Latitude' })
    expect(wrapper.find<HTMLSelectElement>('#map-symbols-lon').element.value).toBe('Lng')
  })

  it('keeps the coordinate columns already chosen', async () => {
    const { layer } = openLayer('symbols', { lon: 'Rate' })
    const wrapper = mount(MapSymbolsPlacement)
    await findButton(wrapper, 'Coordinates').trigger('click')
    expect(layer.value.props).toMatchObject({ lon: 'Rate', lat: 'Latitude' })
  })

  it('shows a key the basemap does not offer', () => {
    const { options } = openLayer('symbols', { key: 'name' })
    options.setOption('basemap', 'none')
    const wrapper = mount(MapSymbolsPlacement)
    expect(optionTexts(wrapper, '#map-symbols-key')).toEqual(['Automatic', 'Name'])
    expect(wrapper.find<HTMLSelectElement>('#map-symbols-key').element.value).toBe('name')
  })

  it.each(['auto', 'banana'])('shows "Automatic" for the key "%s", as the map then picks one', (key) => {
    openLayer('symbols', { key })
    const wrapper = mount(MapSymbolsPlacement)
    const { selectedOptions } = wrapper.find<HTMLSelectElement>('#map-symbols-key').element
    expect(selectedOptions[0]?.text).toBe('Automatic')
  })
})
