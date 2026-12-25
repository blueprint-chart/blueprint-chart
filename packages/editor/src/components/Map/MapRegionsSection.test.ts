import { mount } from '@vue/test-utils'
import { ChartType } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useMapLayers } from '@/stores/mapLayers'
import MapRegionsSection from './MapRegionsSection.vue'

const optionValues = (wrapper: ReturnType<typeof mount>, selector: string) =>
  wrapper.findAll<HTMLOptionElement>(`${selector} option`).map(option => option.element.value)

describe('MapRegionsSection', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    const config = useChartConfig()
    useMapLayers()
    config.data.value = 'series = "Region","Rate","Total"\n"France" = "Europe",82.5,3\n"Japan" = "Asia",84.8,4'
    config.chartType.value = ChartType.Map
  })

  it('lists numeric and text columns for the value select and writes the choice to the store', async () => {
    const wrapper = mount(MapRegionsSection)
    const values = optionValues(wrapper, '#map-regions-value')
    expect(values).toEqual(expect.arrayContaining(['Rate', 'Total', 'Region']))
    expect(wrapper.find<HTMLSelectElement>('#map-regions-value').element.value).toBe('Rate')

    await wrapper.find('#map-regions-value').setValue('Region')
    expect(useMapLayers().getLayer('regions')?.props.value).toBe('Region')
  })

  it('shows the steps, classes and palette controls, and hides classes for continuous steps', async () => {
    const wrapper = mount(MapRegionsSection)
    expect(wrapper.find('#map-regions-steps').exists()).toBe(true)
    expect(wrapper.find('#map-regions-classes').exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'FormControlPalette' }).exists()).toBe(true)

    await wrapper.find('#map-regions-steps').setValue('continuous')
    expect(wrapper.find('#map-regions-classes').exists()).toBe(false)
    expect(wrapper.find('#map-regions-breaks').exists()).toBe(false)
  })

  it('asks for the breaks of custom steps only', async () => {
    const wrapper = mount(MapRegionsSection)
    expect(wrapper.find('#map-regions-breaks').exists()).toBe(false)
    await wrapper.find('#map-regions-steps').setValue('custom')
    expect(wrapper.find('#map-regions-classes').exists()).toBe(false)
    await wrapper.find('#map-regions-breaks').setValue('10,20')
    expect(useMapLayers().getLayer('regions')?.props).toMatchObject({ steps: 'custom', breaks: '10,20' })
  })

  it('hides the steps of a categorical scale', async () => {
    const wrapper = mount(MapRegionsSection)
    await wrapper.find('#map-regions-scale').setValue('categorical')
    expect(wrapper.find('#map-regions-steps').exists()).toBe(false)
    expect(wrapper.find('#map-regions-classes').exists()).toBe(false)
  })

  it('removes a prop set back to auto', async () => {
    const wrapper = mount(MapRegionsSection)
    await wrapper.find('#map-regions-scale').setValue('diverging')
    expect(useMapLayers().getLayer('regions')?.props.scale).toBe('diverging')
    await wrapper.find('#map-regions-scale').setValue('')
    expect(useMapLayers().getLayer('regions')?.props).not.toHaveProperty('scale')
  })

  it('writes the outline, the labels and the pattern column', async () => {
    const wrapper = mount(MapRegionsSection)
    await wrapper.find('#map-regions-labels').setValue('both')
    await wrapper.find('#map-regions-pattern').setValue('Total')
    await wrapper.find('#map-regions-stroke').setValue('#ff0000')
    await wrapper.find('#map-regions-stroke-width').setValue('2')
    expect(useMapLayers().getLayer('regions')?.props).toMatchObject({ labels: 'both', pattern: 'Total', stroke: '#ff0000', strokeWidth: 2 })
  })

  it.each([['noDataColor', '#map-regions-no-data-color'], ['stroke', '#map-regions-stroke']])('goes back to the default %s when its field is emptied', async (key, field) => {
    const wrapper = mount(MapRegionsSection)
    const input = wrapper.find<HTMLInputElement>(field)
    await input.setValue('#ff0000')
    expect(useMapLayers().getLayer('regions')?.props).toHaveProperty(key)
    input.element.value = ''
    await input.trigger('change')
    expect(useMapLayers().getLayer('regions')?.props).not.toHaveProperty(key)
  })

  it('leaves "Match by" to the matching panel', () => {
    const wrapper = mount(MapRegionsSection)
    expect(wrapper.text()).not.toContain('Match by')
  })
})
