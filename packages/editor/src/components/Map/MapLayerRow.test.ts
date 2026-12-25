import { mount } from '@vue/test-utils'
import MapLayerRow from './MapLayerRow.vue'

describe('MapLayerRow', () => {
  it('selects, toggles and removes with buttons named after the layer', async () => {
    const wrapper = mount(MapLayerRow, { props: { label: 'Symbols', visible: false, active: true } })
    const select = wrapper.find('.map-layer-row__select')
    const toggle = wrapper.find('.map-layer-row__toggle')
    const remove = wrapper.find('.map-layer-row__remove')
    expect(select.attributes('aria-pressed')).toBe('true')
    expect(toggle.attributes('aria-label')).toBe('Show Symbols')
    expect(remove.attributes('aria-label')).toBe('Remove Symbols')

    await select.trigger('click')
    await toggle.trigger('click')
    await remove.trigger('click')
    expect(wrapper.emitted('select')).toHaveLength(1)
    expect(wrapper.emitted('update:visible')).toEqual([[true]])
    expect(wrapper.emitted('remove')).toHaveLength(1)
  })
})
