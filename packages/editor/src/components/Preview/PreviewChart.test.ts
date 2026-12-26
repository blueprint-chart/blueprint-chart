import { flushPromises, mount } from '@vue/test-utils'
import { ChartType } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useScenes } from '@/stores/scenes'
import PreviewChart from './PreviewChart.vue'

const { renderChart } = vi.hoisted(() => ({ renderChart: vi.fn() }))

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...actual, renderChart }
})

describe('PreviewChart', () => {
  it('does not draw a chart without a map again when the scenes start or stop playing', async () => {
    setActivePinia(createPinia())
    const config = useChartConfig()
    config.data.value = 'series = "A","B"\n"France" = 1,2'
    config.chartType.value = ChartType.ColumnStacked
    const { add, playing } = useScenes()
    add()
    const wrapper = mount(PreviewChart)
    await flushPromises()
    expect(renderChart).toHaveBeenCalled()
    renderChart.mockClear()

    playing.value = true
    await flushPromises()
    playing.value = false
    await flushPromises()
    expect(renderChart).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
