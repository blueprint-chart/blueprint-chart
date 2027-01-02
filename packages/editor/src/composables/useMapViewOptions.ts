import { ChartType } from '@blueprint-chart/lib'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useScenes } from '@/stores/scenes'

interface MapViewOptions {
  center?: string
  zoom?: string
  tilt?: string
  crop?: string
}

/** The view saved in the active scene, or in the chart when no scene is active. Its center and zoom are empty when the map fits by itself. */
export function useMapViewOptions() {
  const { currentOptions, setOption, store } = useChartTypeOptions()
  const { scenes, activeIndex, activeScene, update } = useScenes()

  const center = computed(() => currentOptions.value.center ?? '')
  const zoom = computed(() => currentOptions.value.zoom ?? '')
  const tilt = computed(() => currentOptions.value.tilt || '0')
  const isZoomedToData = computed(() => currentOptions.value.crop === 'data')

  /** A scene also keeps the values it inherits: `setOption` drops them, and the scene would then move with the earlier ones. */
  function setView(view: MapViewOptions) {
    if (activeScene.value) {
      const chartTypeOptions = { ...activeScene.value.chartTypeOptions, ...view }
      update(activeIndex.value, { chartTypeOptions })
      return
    }
    const entries = Object.entries(view) as [keyof MapViewOptions, string][]
    entries.forEach(([key, value]) => setOption(key, value))
  }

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

  function clearOption(key: 'center' | 'zoom') {
    const value = emptyValue(key)
    setOption(key, value)
  }

  function setCenter(value: string) {
    if (value) {
      setView({ center: value })
    }
    else {
      clearOption('center')
    }
  }

  function setZoom(value: string) {
    if (value) {
      setView({ zoom: value })
    }
    else {
      clearOption('zoom')
    }
  }

  return { center, zoom, tilt, isZoomedToData, setView, setCenter, setZoom }
}
