import { mount } from '@vue/test-utils'
import { useDslSync } from '@/composables/useDslSync'
import PanelStepperFooter from './PanelStepperFooter.vue'

const push = vi.fn()

vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/edit/abc/visualize', params: { id: 'abc' } }),
  useRouter: () => ({ push }),
}))

describe('PanelStepperFooter', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    push.mockClear()
  })

  function mountButtons(source: string) {
    useDslSync().applyDsl(source)
    const wrapper = mount(PanelStepperFooter)
    const [previous, next] = wrapper.findAll('button')
    return { previous, next }
  }

  it('closes the button to Export for a map with nothing to draw', async () => {
    const { previous, next } = mountButtons('chart map { }')
    expect(next.text()).toBe('Export')
    expect(next.attributes('disabled')).toBeDefined()
    expect(previous.attributes('disabled')).toBeUndefined()

    await next.trigger('click')
    expect(push).not.toHaveBeenCalled()
  })

  it('opens Export for a map with something to draw', async () => {
    const { next } = mountButtons('chart map { data { "France" = 5 } }')
    expect(next.attributes('disabled')).toBeUndefined()

    await next.trigger('click')
    expect(push).toHaveBeenCalledWith('/edit/abc/export')
  })
})
