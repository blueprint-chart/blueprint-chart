import { mount } from '@vue/test-utils'
import { useDslOutput } from '@/composables/useDslOutput'
import { useDslSync } from '@/composables/useDslSync'
import { findButton, findCheckbox, openMap } from '@/utils/map/testMap'
import MapLegendSection from './MapLegendSection.vue'

describe('MapLegendSection', () => {
  it('legend section: show, position (8 choices), title per layer, size legend toggle and values', async () => {
    const { addLayer, getLayer, options } = openMap()
    addLayer('symbols')
    const wrapper = mount(MapLegendSection)
    expect(wrapper.findAll('.direction-picker-handle')).toHaveLength(8)
    await findButton(wrapper, 'Bottom right').trigger('click')
    expect(options.currentOptions.value.legendPosition).toBe('bottom-right')

    await wrapper.find('#map-legend-title-0').setValue('Rate per region')
    await wrapper.find('#map-legend-title-1').setValue('People')
    await wrapper.find('#map-legend-size-values-1').setValue('10, 50')
    expect(getLayer('regions')?.props.legendTitle).toBe('Rate per region')
    expect(getLayer('symbols')?.props).toEqual({ legendTitle: 'People', sizeLegendValues: '10, 50' })

    await findCheckbox(wrapper, 'Size legend').setValue(false)
    expect(getLayer('symbols')?.props.sizeLegend).toBe('false')
    expect(wrapper.find('#map-legend-size-values-1').exists()).toBe(false)
    await findCheckbox(wrapper, 'Size legend').setValue(true)
    expect(getLayer('symbols')?.props).not.toHaveProperty('sizeLegend')

    await findCheckbox(wrapper, 'Show legend').setValue(false)
    expect(options.currentOptions.value.legend).toBe(false)
    expect(wrapper.find('.direction-picker-handle').exists()).toBe(false)
  })

  it('shows the name of the column as the title of the regions, until it is cleared', async () => {
    const { getLayer } = openMap()
    const wrapper = mount(MapLegendSection)
    const title = wrapper.find<HTMLInputElement>('#map-legend-title-0')
    expect(title.element.value).toBe('Rate')
    await title.setValue('')
    expect(getLayer('regions')?.props.legendTitle).toBe('')
    expect(title.element.value).toBe('')
  })

  it('keeps the empty title of the regions in the code', async () => {
    const { getLayer } = openMap()
    const wrapper = mount(MapLegendSection)
    await wrapper.find('#map-legend-title-0').setValue('')
    const dsl = useDslOutput().generateDsl()
    expect(dsl).toContain('legendTitle = ""')
    expect(useDslSync().applyDsl(dsl).success).toBe(true)
    expect(getLayer('regions')?.props.legendTitle).toBe('')
  })

  it('says when the size values cannot be read', async () => {
    openMap().addLayer('symbols')
    const wrapper = mount(MapLegendSection)
    const message = 'Enter positive numbers separated by commas.'
    const values = wrapper.find('#map-legend-size-values-1')
    for (const wrong of ['abc', '10, -5', '0']) {
      await values.setValue(wrong)
      expect(wrapper.text()).toContain(message)
    }
    await values.setValue('10, 50')
    expect(wrapper.text()).not.toContain(message)
  })

  it('leaves out the regions of a map without a basemap', () => {
    const { addLayer, options } = openMap()
    addLayer('symbols')
    options.setOption('basemap', 'none')
    const wrapper = mount(MapLegendSection)
    expect(wrapper.text()).not.toContain('Regions title')
    expect(wrapper.text()).toContain('Symbols title')
  })

  it('aligns a legend along an edge, not in a corner', async () => {
    const { options } = openMap()
    const wrapper = mount(MapLegendSection)
    await findButton(wrapper, 'Middle').trigger('click')
    expect(options.currentOptions.value.legendAnchor).toBe('middle')
    await findButton(wrapper, 'Top left').trigger('click')
    expect(wrapper.text()).not.toContain('Middle')
  })
})
