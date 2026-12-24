import { ChartType } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartEditSections } from './useChartEditSections'

describe('useChartEditSections', () => {
  it('hides the axes and series sections for a map', () => {
    setActivePinia(createPinia())
    const { chartType } = useChartConfig()
    const { sections } = useChartEditSections()
    const keys = computed(() => sections.value.map(section => section.key))
    chartType.value = ChartType.LineMulti
    expect(keys.value).toEqual(expect.arrayContaining(['axes', 'series']))
    chartType.value = ChartType.Map
    expect(keys.value).not.toContain('axes')
    expect(keys.value).not.toContain('series')
    expect(keys.value).toContain('style')
  })
})
