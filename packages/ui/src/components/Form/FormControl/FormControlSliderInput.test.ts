import { mount } from '@vue/test-utils'
import FormControlSliderInput from './FormControlSliderInput.vue'

describe('FormControlSliderInput', () => {
  it('shows its value again when a text its parent refused loses the focus', async () => {
    const wrapper = mount(FormControlSliderInput, {
      props: { 'modelValue': 30, 'id': 'size', 'label': 'Size', 'onUpdate:modelValue': () => {} },
    })
    const box = wrapper.find<HTMLInputElement>('.form-control-slider-input__row__number')
    await box.setValue('abc')
    expect(box.element.value).toBe('abc')
    await box.trigger('blur')
    expect(box.element.value).toBe('30')
  })

  it('stays empty while a new number is typed, even if its parent goes back to a default', async () => {
    const setDefault = (value: number | string) => wrapper.setProps({ modelValue: value === '' ? 30 : value })
    const wrapper = mount(FormControlSliderInput, {
      props: { 'modelValue': 40, 'id': 'size', 'label': 'Size', 'onUpdate:modelValue': setDefault },
    })
    const box = wrapper.find<HTMLInputElement>('.form-control-slider-input__row__number')
    await box.setValue('')
    expect(wrapper.props('modelValue')).toBe(30)
    expect(box.element.value).toBe('')
    await box.trigger('blur')
    expect(box.element.value).toBe('30')
  })
})
