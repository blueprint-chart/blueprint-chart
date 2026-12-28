import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import EditorHighlightSection from './EditorHighlightSection.vue'

const chartTypeRef = ref('scatter')
const dataRef = ref([
  'series = "GDP per capita","Life expectancy","Population","Region"',
  '"France" = 53449, 82.8, 67.4, "Europe"',
  '"Nigeria" = 8362, 53.0, 209.5, "Africa"',
  '"Kenya" = 5172, 62.9, 51.2, "Africa"',
].join('\n'))
const highlightsRef = ref([{ target: 'Nigeria' }])
const sessionIdRef = ref('a-chart')
const optionsRef = ref<Record<string, unknown>>({})

vi.mock('@/stores/chartConfig', () => ({
  useChartConfig: () => ({
    chartType: chartTypeRef,
    data: dataRef,
    highlights: highlightsRef,
  }),
}))

vi.mock('@/stores/chartSession', () => ({
  useChartSession: () => ({ sessionId: sessionIdRef }),
}))

vi.mock('@/stores/chartTypeOptions', () => ({
  useChartTypeOptions: () => ({ currentOptions: optionsRef }),
}))

const ListSelectPanel = {
  name: 'ListSelectPanel',
  props: ['items', 'selected'],
  template: '<div class="stub-list" />',
}

const items = () => mount(EditorHighlightSection, { global: { stubs: { ListSelectPanel } } })
  .findComponent({ name: 'ListSelectPanel' })
  .props('items') as string[]

beforeEach(() => {
  setActivePinia(createPinia())
  highlightsRef.value = [{ target: 'Nigeria' }]
})

describe('EditorHighlightSection on a scatter chart', () => {
  it('offers every point and every group as a highlight target', () => {
    optionsRef.value = {}
    expect(items()).toEqual(['France', 'Nigeria', 'Kenya', 'Europe', 'Africa'])
  })

  it('offers no group when the group encoding is off', () => {
    optionsRef.value = { group: 'none' }
    expect(items()).toEqual(['France', 'Nigeria', 'Kenya'])
  })
})

describe('EditorHighlightSection on a dot plot', () => {
  it('offers the row labels, not the column names', () => {
    chartTypeRef.value = 'dot-plot'
    dataRef.value = 'series = "Poll","High","Low"\n"SPD" = 14,16,12'
    expect(items()).toEqual(['SPD'])
  })
})

describe('EditorHighlightSection while the panel is open', () => {
  function mountSection() {
    const wrapper = mount(EditorHighlightSection, { global: { stubs: { ListSelectPanel } } })
    const checkbox = wrapper.find<HTMLInputElement>('input[type="checkbox"]')
    const list = () => wrapper.findComponent({ name: 'ListSelectPanel' })
    return { checkbox, list }
  }

  it('turns on for a chart that has a highlight', async () => {
    highlightsRef.value = []
    const { checkbox, list } = mountSection()
    expect(checkbox.element.checked).toBe(false)
    highlightsRef.value = [{ target: 'Kenya' }]
    await nextTick()
    expect(checkbox.element.checked).toBe(true)
    expect(list().exists()).toBe(true)
  })

  it('turns off when the chart loses its highlights', async () => {
    const { checkbox } = mountSection()
    highlightsRef.value = []
    await nextTick()
    expect(checkbox.element.checked).toBe(false)
  })

  it('stays on before an item is picked and after the last one is removed', async () => {
    highlightsRef.value = []
    const { checkbox, list } = mountSection()
    await checkbox.setValue(true)
    expect(list().exists()).toBe(true)
    list().vm.$emit('update:selected', ['Kenya'])
    await nextTick()
    expect(highlightsRef.value).toEqual([{ target: 'Kenya' }])
    list().vm.$emit('update:selected', [])
    await nextTick()
    expect(highlightsRef.value).toEqual([])
    expect(list().exists()).toBe(true)
  })

  it('turns off for another chart that has no highlight', async () => {
    highlightsRef.value = []
    const { checkbox } = mountSection()
    await checkbox.setValue(true)
    sessionIdRef.value = 'another-chart'
    await nextTick()
    expect(checkbox.element.checked).toBe(false)
  })
})
