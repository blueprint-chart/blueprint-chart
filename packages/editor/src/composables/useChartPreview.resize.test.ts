import { mount } from '@vue/test-utils'
import { ChartType } from '@blueprint-chart/lib'
import { useChartPreview } from './useChartPreview'
import { useChartConfig } from '@/stores/chartConfig'

const { renderedWidths, observed } = vi.hoisted(() => ({
  renderedWidths: [] as number[],
  observed: { notify: () => {} },
}))

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@blueprint-chart/lib')>()
  const renderChart = (container: HTMLElement) => renderedWidths.push(container.clientWidth)
  return { ...actual, renderChart }
})

vi.mock('@vueuse/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@vueuse/core')>()
  const useResizeObserver = (_target: unknown, callback: () => void) => {
    observed.notify = callback
  }
  return { ...actual, useResizeObserver }
})

describe('useChartPreview › resize', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const config = useChartConfig()
    config.reset()
    config._base.data.value = '"FRA" = 9\n"DEU" = 7'
    config._base.chartType.value = ChartType.Map
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('ends at the last width when it changes right after the first render', () => {
    let width = 628
    const container = document.createElement('div')
    vi.spyOn(container, 'clientWidth', 'get').mockImplementation(() => width)
    const Host = defineComponent(() => {
      useChartPreview(shallowRef(container))
      return () => h('div')
    })
    const wrapper = mount(Host)
    observed.notify()
    width = 384
    observed.notify()
    vi.runAllTimers()
    expect(renderedWidths.at(-1)).toBe(384)
    wrapper.unmount()
  })
})
