import { ChartType } from '@blueprint-chart/lib'
import { mount } from '@vue/test-utils'
import { findCheckbox, openMap, optionTexts } from '@/utils/map/testMap'
import MapLocatorSection from './MapLocatorSection.vue'

const REASON = 'Needs a background map style'
const ZOOM_HINT = 'Shows from a zoom of 3.'

describe('MapLocatorSection', () => {
  it('locator section: basemap style (None, Light, Dark, Minimal, Terrain), relief, buildings, scale bar; relief and buildings are disabled with a reason when tiles are off', async () => {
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
    expect(currentOptions.value).toMatchObject({ tiles: 'light', relief: true, buildings: true, scaleBar: true })
  })

  it.each([
    ['Relief shading', 'relief'],
    ['Buildings', 'buildings'],
  ] as const)('%s can be turned off without a background map style', async (name, key) => {
    const { currentOptions, setOption } = openMap().options
    setOption('tiles', 'light')
    setOption(key, true)
    const wrapper = mount(MapLocatorSection)
    await wrapper.find('#map-locator-tiles').setValue('none')
    expect(findCheckbox(wrapper, name).element.matches(':disabled')).toBe(false)

    await findCheckbox(wrapper, name).setValue(false)
    expect(currentOptions.value[key]).toBe(false)
    expect(findCheckbox(wrapper, name).element.matches(':disabled')).toBe(true)
  })

  it('relief can be turned on without a style when there is no basemap, but buildings cannot', async () => {
    const { currentOptions, setOption } = openMap().options
    setOption('basemap', 'none')
    const wrapper = mount(MapLocatorSection)
    const relief = findCheckbox(wrapper, 'Relief shading')
    for (const isOn of [true, false, true]) {
      expect(relief.element.matches(':disabled')).toBe(false)
      await relief.setValue(isOn)
      expect(currentOptions.value.relief).toBe(isOn)
    }
    expect(findCheckbox(wrapper, 'Buildings').element.matches(':disabled')).toBe(true)
    expect(wrapper.text().split(REASON)).toHaveLength(2)
  })

  it.each([
    ['set to mercator', { basemap: 'world-countries', projection: 'mercator' }],
    ['in mercator by default', { basemap: 'geometry:communes' }],
    ['in mercator once the relief is on', { basemap: 'gb:CAN-ADM1' }],
    ['in mercator by default, with an unknown projection', { basemap: 'geometry:communes', projection: 'foo' }],
  ])('relief can be turned on without a style on a basemap %s', async (_, mapOptions) => {
    const { currentOptions, store } = openMap().options
    store[ChartType.Map] = mapOptions
    const wrapper = mount(MapLocatorSection)
    const relief = findCheckbox(wrapper, 'Relief shading')
    expect(relief.element.matches(':disabled')).toBe(false)
    await relief.setValue(true)
    expect(currentOptions.value.relief).toBe(true)
    // Only the buildings still need a style.
    expect(wrapper.text().split(REASON)).toHaveLength(2)
  })
})
