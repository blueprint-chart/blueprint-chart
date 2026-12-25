import { mount } from '@vue/test-utils'
import MapMatchUnmatchedItem from './MapMatchUnmatchedItem.vue'

const FRANCE = { id: 'FRA', name: 'France', value: 'FRA' }

describe('MapMatchUnmatchedItem', () => {
  it('names the row and the region on each button for screen readers', () => {
    const wrapper = mount(MapMatchUnmatchedItem, { props: { label: 'FRX', suggestions: [FRANCE] } })
    const button = wrapper.find('button')
    expect(button.text()).toBe('France (FRA)')
    expect(button.attributes('aria-label')).toBe('Rename FRX to France (FRA)')
  })

  it('emits the value to write', async () => {
    const wrapper = mount(MapMatchUnmatchedItem, { props: { label: 'FRX', suggestions: [FRANCE] } })
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('pick')).toEqual([['FRA']])
  })

  it('points at the data step when there is nothing to suggest', () => {
    const wrapper = mount(MapMatchUnmatchedItem, { props: { label: '', suggestions: [] } })
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.text()).toContain('Empty label')
    expect(wrapper.text()).toContain('Change this row in the data step.')
  })
})
