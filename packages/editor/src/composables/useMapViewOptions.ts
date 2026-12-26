import { ChartType } from '@blueprint-chart/lib'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useScenes } from '@/stores/scenes'

/** The center and zoom saved in the active scene, or in the chart when no scene is active. Empty when the map fits by itself. */
export function useMapViewOptions() {
  const { currentOptions, setOption, store } = useChartTypeOptions()
  const { scenes, activeIndex } = useScenes()

  const center = computed(() => currentOptions.value.center ?? '')
  const zoom = computed(() => currentOptions.value.zoom ?? '')

  /** An empty text overrides a view the scene inherits. Without one, the inherited value, even missing, removes the scene's own. */
  function emptyValue(key: 'center' | 'zoom'): string {
    if (activeIndex.value < 0) {
      return ''
    }
    const earlier = scenes.value.slice(0, activeIndex.value).map(({ chartTypeOptions }) => chartTypeOptions)
    const nearestFirst = [store[ChartType.Map], ...earlier].reverse()
    const inherited = nearestFirst.find(options => options?.[key] !== undefined)?.[key]
    return inherited ? '' : inherited!
  }

  function setCenter(value: string) {
    setOption('center', value || emptyValue('center'))
  }

  function setZoom(value: string) {
    setOption('zoom', value || emptyValue('zoom'))
  }

  return { center, zoom, setCenter, setZoom }
}
