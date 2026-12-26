import type { DOMWrapper, VueWrapper } from '@vue/test-utils'
import { ChartType } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'

const PLACES = 'series = "City","Rate","Total","Lng","Latitude"\n"France" = "Paris",82.5,3,2.35,48.85\n"Japan" = "Tokyo",84.8,4,139.7,35.7'

/** A fresh map chart for tests, with text, numeric and coordinate columns. */
export function openMap() {
  setActivePinia(createPinia())
  const config = useChartConfig()
  const layers = useMapLayers()
  const options = useChartTypeOptions()
  config.data.value = PLACES
  config.chartType.value = ChartType.Map
  return { options, ...layers }
}

/** Adds a layer to the map and opens its settings. */
export function openLayer(kind: string, props: Record<string, string | number> = {}, target?: string) {
  const map = openMap()
  map.addLayer(kind, target, props)
  const index = map.layers.value.length - 1
  map.selectLayer(index)
  const layer = computed(() => map.layers.value[index])
  return { ...map, layer }
}

export function findButton(wrapper: VueWrapper, name: string): DOMWrapper<Element> {
  const button = wrapper.findAll('button').find((candidate) => {
    const { title, 'aria-label': label } = candidate.attributes()
    return [candidate.text(), title, label].includes(name)
  })
  if (!button) {
    throw new Error(`No button named "${name}"`)
  }
  return button
}

export function findCheckbox(wrapper: VueWrapper, name: string): DOMWrapper<HTMLInputElement> {
  const label = wrapper.findAll('label').find(candidate => candidate.text().startsWith(name))
  const id = label?.attributes('for')
  return wrapper.find<HTMLInputElement>(`[id="${id}"]`)
}

export function optionTexts(wrapper: VueWrapper, selector: string): string[] {
  return wrapper.findAll(`${selector} option`).map(option => option.text())
}
