import { mount } from '@vue/test-utils'
import { findCheckbox, openMap, optionTexts } from '@/utils/map/testMap'
import MapLocatorSection from './MapLocatorSection.vue'

const REASON = 'Needs a background map style'
const ZOOM_HINT = 'Shows from a zoom of 3.'

describe('MapLocatorSection', () => {
  it('locator section: basemap style (None, Light, Dark, Minimal, Terrain), relief, buildings, scale bar, tilt slider 0-60; relief and buildings are disabled with a reason when tiles are off', async () => {
    const { currentOptions } = openMap().options
    const wrapper = mount(MapLocatorSection)
    expect(optionTexts(wrapper, '#map-locator-tiles')).toEqual(['None', 'Light', 'Dark', 'Minimal', 'Terrain'])
    for (const name of ['Relief shading', 'Buildings']) {
      expect(findCheckbox(wrapper, name).element.matches(':disabled')).toBe(true)
    }
    expect(wrapper.text()).toContain(REASON)
    expect(wrapper.text()).not.toContain(ZOOM_HINT)

    await wrapper.find('#map-locator-tiles').setValue('light')
    expect(wrapper.text()).toContain(ZOOM_HINT)
    expect(wrapper.text()).not.toContain(REASON)
    await findCheckbox(wrapper, 'Relief shading').setValue(true)
    await findCheckbox(wrapper, 'Buildings').setValue(true)
    await findCheckbox(wrapper, 'Scale bar').setValue(true)
    const tilt = wrapper.find('#map-locator-tilt')
    expect(tilt.attributes()).toMatchObject({ min: '0', max: '60' })
    await tilt.setValue('45')
    expect(currentOptions.value).toMatchObject({ tiles: 'light', relief: true, buildings: true, scaleBar: true, tilt: '45' })

    const tiltBox = wrapper.find('input[aria-label="Tilt"]')
    await tiltBox.setValue('abc')
    expect(currentOptions.value.tilt).toBe('45')
    await tiltBox.setValue('90')
    expect(currentOptions.value.tilt).toBe('60')
  })
})
