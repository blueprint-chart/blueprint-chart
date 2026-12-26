import { mount } from '@vue/test-utils'
import { listMarkerIcons, MARKER_ICONS } from '@blueprint-chart/lib'
import { findButton } from '@/utils/map/testMap'
import MapIconPicker from './MapIconPicker.vue'

describe('MapIconPicker', () => {
  it('offers every marker icon by name and picks one', async () => {
    const wrapper = mount(MapIconPicker, { props: { modelValue: 'train' } })
    expect(wrapper.findAll('button')).toHaveLength(listMarkerIcons().length)
    const cap = findButton(wrapper, 'Graduation cap')
    expect(cap.find('path').attributes('d')).toBe(MARKER_ICONS['graduation-cap'])
    expect(cap.attributes('aria-pressed')).toBe('false')
    expect(findButton(wrapper, 'Train').attributes('aria-pressed')).toBe('true')
    await cap.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['graduation-cap']])
  })
})
