import { ChartType } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useScenes } from '@/stores/scenes'
import { useChartEditSections } from './useChartEditSections'

function openSections() {
  const { chartType } = useChartConfig()
  const { sections } = useChartEditSections()
  const keys = computed(() => sections.value.map(section => section.key))
  return { chartType, keys }
}

describe('useChartEditSections', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('hides the axes and series sections for a map', () => {
    const { chartType, keys } = openSections()
    chartType.value = ChartType.LineMulti
    expect(keys.value).toEqual(expect.arrayContaining(['axes', 'series']))
    chartType.value = ChartType.Map
    expect(keys.value).not.toContain('axes')
    expect(keys.value).not.toContain('series')
    expect(keys.value).toContain('style')
  })

  it('has a layers section for a map only', () => {
    const { chartType, keys } = openSections()
    expect(keys.value).not.toContain('layers')
    chartType.value = ChartType.Map
    expect(keys.value).toContain('layers')
  })

  it('has no layers section when only a scene is a map', () => {
    const { chartType, keys } = openSections()
    const { add, setActive } = useScenes()
    add()
    setActive(0)
    chartType.value = ChartType.Map
    expect(keys.value).not.toContain('layers')
  })
})
