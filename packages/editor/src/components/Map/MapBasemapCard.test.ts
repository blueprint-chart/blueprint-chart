import { mount } from '@vue/test-utils'
import MapBasemapCard from './MapBasemapCard.vue'

const SELECT = '.map-basemap-card__select'
const REMOVE = '[aria-label="Remove communes"]'

describe('MapBasemapCard', () => {
  it('shows the label and hint, and marks the current basemap', () => {
    const wrapper = mount(MapBasemapCard, { props: { label: 'Kenya', hint: 'Country outline', selected: true } })
    expect(wrapper.text()).toContain('Kenya')
    expect(wrapper.text()).toContain('Country outline')
    expect(wrapper.find(SELECT).attributes('aria-pressed')).toBe('true')
  })

  it('emits select, and has no remove button by default', async () => {
    const wrapper = mount(MapBasemapCard, { props: { label: 'communes' } })
    await wrapper.find(SELECT).trigger('click')
    expect(wrapper.emitted('select')).toHaveLength(1)
    expect(wrapper.find(REMOVE).exists()).toBe(false)
  })

  it('emits remove without selecting', async () => {
    const wrapper = mount(MapBasemapCard, { props: { label: 'communes', removable: true } })
    await wrapper.find(REMOVE).trigger('click')
    expect(wrapper.emitted('remove')).toHaveLength(1)
    expect(wrapper.emitted('select')).toBeUndefined()
  })
})
