import { mount } from '@vue/test-utils'
import { findButton } from '@/utils/map/testMap'
import MapMarkerRow from './MapMarkerRow.vue'

describe('MapMarkerRow', () => {
  it('selects, hides and removes a marker by its name', async () => {
    const wrapper = mount(MapMarkerRow, { props: { name: 'Paris', styleName: 'pin', visible: true, active: true } })
    const select = findButton(wrapper, 'Paris')
    expect(select.attributes('aria-pressed')).toBe('true')
    await select.trigger('click')
    await findButton(wrapper, 'Hide Paris').trigger('click')
    await findButton(wrapper, 'Remove Paris').trigger('click')
    expect(wrapper.emitted('select')).toHaveLength(1)
    expect(wrapper.emitted('update:visible')).toEqual([[false]])
    expect(wrapper.emitted('remove')).toHaveLength(1)
  })

  it('shows the style of the marker', async () => {
    const wrapper = mount(MapMarkerRow, { props: { name: 'Paris', styleName: 'pin', visible: true } })
    const icon = () => wrapper.find('.map-layer-row__select svg').html()
    const pin = icon()
    await wrapper.setProps({ styleName: 'text' })
    expect(icon()).not.toBe(pin)
  })
})
