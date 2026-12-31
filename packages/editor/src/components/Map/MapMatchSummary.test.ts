import { mount } from '@vue/test-utils'
import MapMatchSummary from './MapMatchSummary.vue'

const READY = { status: 'ready', matched: 38, total: 40, matchKey: 'name' } as const

describe('MapMatchSummary', () => {
  it.each([
    [{}, '38 of 40 rows matched by name'],
    [{ matchKey: 'fips' }, '38 of 40 rows matched by FIPS code'],
    [{ matched: 40 }, 'All 40 rows matched by name'],
    [{ matched: 1, total: 1 }, '1 row matched by name'],
    [{ matched: 0 }, 'No row matches this map. Check the basemap, or the "Match by" setting.'],
    [{ matched: 0, total: 0 }, 'No rows to match yet.'],
    [{ status: 'loading' }, 'Loading the basemap…'],
    [{ status: 'error' }, 'The basemap could not be loaded, so rows cannot be matched. Try again or choose another one under "Basemap".'],
  ] as const)('with %o says "%s"', (props, text) => {
    const wrapper = mount(MapMatchSummary, { props: { ...READY, ...props } })
    expect(wrapper.text()).toBe(text)
  })

  it('shows success only when there is nothing left to review', async () => {
    const wrapper = mount(MapMatchSummary, { props: { ...READY, matched: 40 } })
    expect(wrapper.find('.map-match-summary--success').exists()).toBe(false)
    await wrapper.setProps({ isClean: true })
    expect(wrapper.find('.map-match-summary--success').exists()).toBe(true)
  })
})
