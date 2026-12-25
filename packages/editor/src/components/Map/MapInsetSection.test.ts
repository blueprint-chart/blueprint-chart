import { mount } from '@vue/test-utils'
import { findButton, openLayer, optionTexts } from '@/utils/map/testMap'
import MapInsetSection from './MapInsetSection.vue'

describe('MapInsetSection', () => {
  it('inset: basemap, position (4-corner picker), size', async () => {
    const { layer } = openLayer('inset')
    const wrapper = mount(MapInsetSection)
    const corners = wrapper.findAll('.direction-picker-handle').map(handle => handle.attributes('title'))
    expect(corners).toEqual(['Top left', 'Top right', 'Bottom left', 'Bottom right'])

    await wrapper.find('#map-inset-basemap').setValue('us-states')
    await findButton(wrapper, 'Top left').trigger('click')
    await wrapper.find('#map-inset-size').setValue('40')
    await wrapper.find('#map-inset-projection').setValue('orthographic')
    await wrapper.find('#map-inset-fit').setValue('Japan')
    expect(layer.value.props).toEqual({ basemap: 'us-states', position: 'top-left', size: 40, projection: 'orthographic', fit: 'Japan' })
  })

  it('refuses a size below the start of the slider', async () => {
    const { layer } = openLayer('inset')
    const wrapper = mount(MapInsetSection)
    const box = wrapper.find('input[aria-label="Size"]')
    await box.setValue('5')
    expect(layer.value.props).toEqual({})
    await box.setValue('50')
    expect(layer.value.props).toEqual({ size: 50 })
  })

  it('leaves out the basemaps an inset cannot draw and keeps the one written by hand', () => {
    openLayer('inset', { basemap: 'gb:FRA:ADM1' })
    const wrapper = mount(MapInsetSection)
    expect(optionTexts(wrapper, '#map-inset-basemap')).not.toContain('Europe, tiles')
    expect(wrapper.find<HTMLSelectElement>('#map-inset-basemap').element.value).toBe('gb:FRA:ADM1')
  })
})
