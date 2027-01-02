import { mount } from '@vue/test-utils'
import MapMatchUnmatchedList from './MapMatchUnmatchedList.vue'

const FRANCE = { id: 'FRA', name: 'France', value: 'France' }
const ITEM = '.map-match-unmatched-item'

describe('MapMatchUnmatchedList', () => {
  it('lists a repeated label once', () => {
    const suggest = () => [FRANCE]
    const wrapper = mount(MapMatchUnmatchedList, { props: { labels: ['Frnc', 'Frnc', 'Atlantis'], suggest } })
    expect(wrapper.findAll(ITEM)).toHaveLength(2)
  })

  it('emits the label and the value to write', async () => {
    const suggest = () => [FRANCE]
    const wrapper = mount(MapMatchUnmatchedList, { props: { labels: ['Frnc'], suggest } })
    await wrapper.find(`${ITEM} button`).trigger('click')
    expect(wrapper.emitted('rename')).toEqual([['Frnc', 'France']])
  })

  it('emits the label to leave off the map', async () => {
    const suggest = () => []
    const wrapper = mount(MapMatchUnmatchedList, { props: { labels: ['Atlantis'], suggest } })
    await wrapper.find('.map-match-unmatched-item__leave-off').trigger('click')
    expect(wrapper.emitted('leaveOff')).toEqual([['Atlantis']])
  })

  it('looks for suggestions only for the rows on screen, until all are asked for', async () => {
    const suggest = vi.fn(() => [FRANCE])
    const labels = Array.from({ length: 25 }, (_, index) => `Row ${index}`)
    const wrapper = mount(MapMatchUnmatchedList, { props: { labels, suggest } })
    expect(wrapper.findAll(ITEM)).toHaveLength(10)
    expect(suggest).toHaveBeenCalledTimes(10)

    await wrapper.find('.map-match-list__more').trigger('click')
    expect(wrapper.findAll(ITEM)).toHaveLength(25)
    expect(wrapper.find('.map-match-list__more').exists()).toBe(false)
  })
})
