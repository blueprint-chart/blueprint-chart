import { mount } from '@vue/test-utils'
import MapColorScaleFields from './MapColorScaleFields.vue'

type LayerProps = Record<string, string | number>

function open(modelValue: LayerProps, kind: 'regions' | 'symbols' = 'regions', isText = false) {
  const update = (next: LayerProps) => wrapper.setProps({ modelValue: next })
  const wrapper = mount(MapColorScaleFields, {
    props: { modelValue, kind, isText, 'onUpdate:modelValue': update },
  })
  return wrapper
}

describe('MapColorScaleFields', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('writes its keys next to the other props of the layer, and drops the ones set back to auto', async () => {
    const wrapper = open({ value: 'Rate' })
    await wrapper.find('#map-regions-scale').setValue('sequential')
    await wrapper.find('#map-regions-classes').setValue(7)
    expect(wrapper.props('modelValue')).toEqual({ value: 'Rate', scale: 'sequential', classes: 7 })
    await wrapper.find('#map-regions-scale').setValue('')
    expect(wrapper.props('modelValue')).toEqual({ value: 'Rate', classes: 7 })
  })

  it('asks for the midpoint of a diverging scale, for regions only', async () => {
    const wrapper = open({ scale: 'sequential' })
    expect(wrapper.find('#map-regions-midpoint').exists()).toBe(false)
    await wrapper.find('#map-regions-scale').setValue('diverging')
    await wrapper.find('#map-regions-midpoint').setValue('50')
    expect(wrapper.props('modelValue')).toEqual({ scale: 'diverging', midpoint: '50' })
    const symbols = open({ scale: 'diverging' }, 'symbols')
    expect(symbols.find('#map-symbols-midpoint').exists()).toBe(false)
  })

  it.each<[string, LayerProps, string, string, string]>([
    ['midpoint', { scale: 'diverging' }, 'abc', '-2.5', 'Enter a number.'],
    ['breaks', { steps: 'custom' }, '10, abc', '-10, 20,', 'Enter numbers separated by commas.'],
  ])('says when the %s cannot be read', async (field, props, wrong, right, message) => {
    const wrapper = open(props)
    const input = wrapper.find(`#map-regions-${field}`)
    expect(wrapper.text()).not.toContain(message)
    await input.setValue(wrong)
    expect(wrapper.text()).toContain(message)
    await input.setValue(right)
    expect(wrapper.text()).not.toContain(message)
  })

  it.each<LayerProps>([{}, { scale: 'diverging' }])('has only a palette for a column of text (%o)', (props) => {
    const wrapper = open(props, 'regions', true)
    for (const field of ['scale', 'midpoint', 'steps', 'classes']) {
      expect(wrapper.find(`#map-regions-${field}`).exists()).toBe(false)
    }
    expect(wrapper.text()).toContain('Palette')
  })
})
