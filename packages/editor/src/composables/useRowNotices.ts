import { ChartType, loadRowNotices } from '@blueprint-chart/lib'
import type { ChartDefinition, ChartOptions } from '@blueprint-chart/lib'
import { readBaseRenderSnapshot } from '@/composables/useChartPreview'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useScenes, type SceneOverride } from '@/stores/scenes'
import { buildChartRender } from '@/utils/chart/chartRender'

/** The maps readers go through: the base chart and every scene, whichever is on screen. */
function readMaps(): ChartDefinition[] {
  const snapshot = readBaseRenderSnapshot()
  const indexes = [-1, ...snapshot.scenes.keys()]
  const renders = indexes.map(activeIndex => buildChartRender({ ...snapshot, activeIndex }))
  const definitions = renders.flatMap(render => render.kind === 'chart' ? [render.definition] : [])
  return definitions.filter(({ chartType }) => chartType === ChartType.Map)
}

async function loadNotices(maps: ChartDefinition[]): Promise<string[]> {
  const loads = maps.map(({ data, options, layers }) => {
    const mapOptions = { ...options, layers } as ChartOptions
    return loadRowNotices(data, mapOptions)
  })
  const notices = await Promise.all(loads)
  return [...new Set(notices.flat())]
}

/** Scenes that may not inherit the choice made for the base chart. */
function hasOwnChoice({ chartType, chartTypeOptions }: SceneOverride): boolean {
  return chartType === ChartType.Map || chartTypeOptions?.rowNotice !== undefined
}

/** What the map says about the data rows it leaves out, and whether readers see it. */
export function useRowNotices() {
  const { store: baseOptions } = useChartTypeOptions()
  const { scenes, update: updateScene } = useScenes()
  const maps = computed(readMaps)
  const notices = shallowRef<string[]>([])

  watch(maps, async (shownMaps, _previous, onCleanup) => {
    let isStale = false
    onCleanup(() => {
      isStale = true
    })
    const loaded = await loadNotices(shownMaps)
    if (!isStale) {
      notices.value = loaded
    }
  }, { immediate: true })

  function setShown(rowNotice: boolean) {
    baseOptions[ChartType.Map] = { ...baseOptions[ChartType.Map], rowNotice }
    scenes.value.forEach((scene, index) => {
      if (hasOwnChoice(scene)) {
        updateScene(index, { chartTypeOptions: { ...scene.chartTypeOptions, rowNotice } })
      }
    })
  }

  const isShown = computed({
    get: () => maps.value.some(({ options }) => options?.rowNotice !== false),
    set: setShown,
  })

  return { notices: readonly(notices), isShown }
}
