import { mount } from '@vue/test-utils'
import { findButton, findCheckbox, openLayer } from '@/utils/map/testMap'
import MapSymbolsSection from './MapSymbolsSection.vue'

describe('MapSymbolsSection', () => {
  it('symbols: shape picker, max size, opacity, clustering tolerance, labels and callouts write their keys', async () => {
    const { layer } = openLayer('symbols')
    const wrapper = mount(MapSymbolsSection)
    await wrapper.find('#map-symbols-size').setValue('Total')
    await findButton(wrapper, 'Square').trigger('click')
    await wrapper.find('#map-symbols-max-size').setValue('40')
    await wrapper.find('#map-symbols-opacity').setValue('0.5')
    await wrapper.find('#map-symbols-cluster').setValue('25')
    await findCheckbox(wrapper, 'Labels').setValue(true)
    await findCheckbox(wrapper, 'Callout lines').setValue(true)
    expect(layer.value.props).toEqual({ size: 'Total', shape: 'square', maxSize: 40, opacity: 0.5, cluster: 25, labels: 'name', callouts: 'true' })

    await findCheckbox(wrapper, 'Labels').setValue(false)
    await findCheckbox(wrapper, 'Callout lines').setValue(false)
    expect(layer.value.props).not.toHaveProperty('labels')
    expect(layer.value.props).not.toHaveProperty('callouts')
  })

  it('refuses text in a number box, and keeps a number within its slider', async () => {
    const { layer } = openLayer('symbols')
    const wrapper = mount(MapSymbolsSection)
    const box = (name: string) => wrapper.find(`input[aria-label="${name}"]`)
    await box('Largest symbol').setValue('12')
    await box('Largest symbol').setValue('1')
    await box('Largest symbol').setValue('1,')
    await box('Largest symbol').setValue('abc')
    expect(layer.value.props).toEqual({ maxSize: 12 })
    await box('Largest symbol').setValue('500')
    await box('Opacity').setValue('0.')
    expect(layer.value.props).toEqual({ maxSize: 100, opacity: 0 })
    await box('Opacity').setValue('5')
    await box('Largest symbol').setValue('')
    expect(layer.value.props).toEqual({ opacity: 1 })
  })

  it('says how large a symbol can be drawn', () => {
    openLayer('symbols')
    const wrapper = mount(MapSymbolsSection)
    expect(wrapper.text()).toContain('A symbol takes at most a quarter of the shortest side of the chart.')
  })

  it('symbols: the angle column select appears only for arrows', async () => {
    const { layer } = openLayer('symbols')
    const wrapper = mount(MapSymbolsSection)
    expect(wrapper.find('#map-symbols-angle').exists()).toBe(false)
    await findButton(wrapper, 'Arrow').trigger('click')
    await wrapper.find('#map-symbols-angle').setValue('Rate')
    expect(layer.value.props).toMatchObject({ shape: 'arrow', angle: 'Rate' })
  })

  it('asks for a color scale once a color column is chosen', async () => {
    const { layer } = openLayer('symbols')
    const wrapper = mount(MapSymbolsSection)
    expect(wrapper.find('#map-symbols-scale').exists()).toBe(false)
    await wrapper.find('#map-symbols-color').setValue('Rate')
    await wrapper.find('#map-symbols-steps').setValue('natural')
    expect(layer.value.props).toMatchObject({ color: 'Rate', steps: 'natural' })
  })
})
