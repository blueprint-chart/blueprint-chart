import { mount } from '@vue/test-utils'
import PreviewPlacingHint from './PreviewPlacingHint.vue'

describe('PreviewPlacingHint', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    ['Tap', true],
    ['Click', false],
  ])('says "%s" when the screen is a touch screen: %s', (verb, isTouchScreen) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: isTouchScreen && query === '(pointer: coarse)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const wrapper = mount(PreviewPlacingHint)
    expect(wrapper.find('.preview-placing-hint__text').text()).toBe(`${verb} the map to place the marker`)
  })
})
