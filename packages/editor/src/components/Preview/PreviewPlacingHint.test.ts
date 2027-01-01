import { mount } from '@vue/test-utils'
import PreviewPlacingHint from './PreviewPlacingHint.vue'

describe('PreviewPlacingHint', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    ['Tap the map to place the marker', true],
    ['Click the map to place the marker, or press Enter to place it at the center', false],
  ])('says "%s" when the screen is a touch screen: %s', (message, isTouchScreen) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: isTouchScreen && query === '(pointer: coarse)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const wrapper = mount(PreviewPlacingHint)
    expect(wrapper.find('.preview-placing-hint__text').text()).toBe(message)
  })
})
