import { flushPromises, mount } from '@vue/test-utils'
import { useChartConfig } from '@/stores/chartConfig'
import { storageKey, useChartSession } from '@/stores/chartSession'
import RenderPage from './RenderPage.vue'

const query = vi.hoisted((): { bpc64?: string } => ({}))
const resizeCallbacks = vi.hoisted(() => [] as ((entries: { target: Element }[]) => void)[])

vi.mock('@vueuse/core', async importOriginal => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  useResizeObserver: (_target: unknown, callback: (entries: { target: Element }[]) => void) => {
    resizeCallbacks.push(callback)
  },
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({ query }),
  RouterLink: { template: '<a><slot /></a>' },
}))

describe('RenderPage', () => {
  beforeEach(() => {
    resizeCallbacks.length = 0
    delete query.bpc64
    vi.restoreAllMocks()
  })

  it('posts its card height to the parent page', () => {
    const postMessage = vi.spyOn(window.parent, 'postMessage')
    const wrapper = mount(RenderPage, { global: { plugins: [createPinia()] } })
    const card = wrapper.find('.render-page__card').element
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({ height: 312.4 } as DOMRect)

    resizeCallbacks.forEach(callback => callback([{ target: card }]))

    expect(postMessage).toHaveBeenCalledWith({ type: 'blueprint-chart-resize', height: 313 }, '*')
  })

  it('does not post a zero height while the card is still empty', () => {
    const postMessage = vi.spyOn(window.parent, 'postMessage')
    const wrapper = mount(RenderPage, { global: { plugins: [createPinia()] } })
    const card = wrapper.find('.render-page__card').element
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({ height: 0 } as DOMRect)

    resizeCallbacks.forEach(callback => callback([{ target: card }]))

    expect(postMessage).not.toHaveBeenCalled()
  })

  it('leaves the open saved chart as it was, also after coming back', async () => {
    localStorage.clear()
    const pinia = createPinia()
    setActivePinia(pinia)
    const session = useChartSession()
    const mine = session.createFromDsl('chart bar-vertical { title = "Mine" data { "A" = 1 } }')!
    const saved = localStorage.getItem(storageKey(mine))

    query.bpc64 = btoa('chart donut { title = "Theirs" data { "B" = 2 } }')
    const wrapper = mount(RenderPage, { global: { plugins: [pinia] } })
    await flushPromises()
    expect(useChartConfig().title.value).toBe('Theirs')
    expect(localStorage.getItem(storageKey(mine))).toBe(saved)
    expect(session.sessionId.value).toBe('')
    wrapper.unmount()

    session.load(mine)
    session.startAutoSave()
    await flushPromises()
    expect(useChartConfig().title.value).toBe('Mine')
    expect(localStorage.getItem(storageKey(mine))).toBe(saved)
  })

  it.each([
    ['the first frame', 'chart map { basemap = "none" scene "Lyon" { marker "Lyon" { at = "4.84,45.76" } } }'],
    ['a scene', 'chart map { basemap = "none" annotation "FRA" { text = "France" } scene "Next" { } }'],
  ])('keeps the scene buttons in the card when %s has nothing to draw', async (_, source) => {
    query.bpc64 = btoa(source)
    const wrapper = mount(RenderPage, { attachTo: document.body, global: { plugins: [createPinia()] } })
    const card = wrapper.find('.render-page__card').element
    const counter = () => card.querySelector('.bc-scene-player__counter')?.textContent
    const click = async (label: string) => {
      const button = card.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)
      button?.click()
      await flushPromises()
    }

    await flushPromises()
    expect(counter()).toBe('1 / 2')
    await click('Next scene')
    expect(counter()).toBe('2 / 2')
    await click('Previous scene')
    expect(counter()).toBe('1 / 2')
    wrapper.unmount()
  })

  it.each([
    ['every scene has a chart', 'chart map { basemap = "none" marker "Lyon" { at = "4.84,45.76" } scene "Far" { zoom = 2 } scene "Close" { zoom = 6 } }'],
    ['a scene has nothing to draw', 'chart map { basemap = "none" annotation "FRA" { text = "France" } scene "Far" { } scene "Close" { } }'],
  ])('keeps the focus on the scene buttons when %s', async (_, source) => {
    query.bpc64 = btoa(source)
    const wrapper = mount(RenderPage, { attachTo: document.body, global: { plugins: [createPinia()] } })
    const card = wrapper.find('.render-page__card').element
    const counter = () => card.querySelector('.bc-scene-player__counter')?.textContent
    const pressFocused = async () => {
      const focused = document.activeElement as HTMLElement
      focused.click()
      await flushPromises()
    }

    await flushPromises()
    const next = card.querySelector<HTMLButtonElement>('[data-action="next"]')!
    next.focus()
    await pressFocused()
    expect(counter()).toBe('2 / 3')
    expect(document.activeElement).toBe(next)
    await pressFocused()
    expect(counter()).toBe('3 / 3')
    expect(document.activeElement).toBe(card.querySelector('[data-action="previous"]'))
    wrapper.unmount()
  })

  it('keeps the focus on the scene buttons when a scene with nothing to draw changes size', async () => {
    query.bpc64 = btoa('chart bar-vertical { title = "Sales" data { "A" = 10 "B" = 20 } scene "No rows" { data { } } scene "Rows" { data { "A" = 5 } } }')
    const wrapper = mount(RenderPage, { attachTo: document.body, global: { plugins: [createPinia()] } })
    const card = wrapper.find('.render-page__card').element
    await flushPromises()
    const next = card.querySelector<HTMLButtonElement>('[data-action="next"]')!
    next.focus()
    next.click()
    await flushPromises()
    await new Promise(resolve => requestAnimationFrame(resolve))
    const placeholder = card.querySelector('.chart-placeholder')
    expect(placeholder).not.toBeNull()

    resizeCallbacks.forEach(callback => callback([{ target: card }]))
    await flushPromises()
    expect(card.querySelector('.chart-placeholder')).not.toBe(placeholder)
    expect(document.activeElement).toBe(next)
    wrapper.unmount()
  })
})
