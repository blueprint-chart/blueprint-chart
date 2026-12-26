import { mount } from '@vue/test-utils'
import FormControlNumberFormat from './FormControlNumberFormat.vue'

describe('FormControlNumberFormat', () => {
  it('names its button after the label and the format', () => {
    const wrapper = mount(FormControlNumberFormat, {
      props: { modelValue: '', label: 'Number format' },
    })
    expect(wrapper.find('.dropdown-toggle').text()).toMatch(/^Number format:\s*auto$/)
  })
})
