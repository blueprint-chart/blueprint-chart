import { ChartType, DEFAULT_BASEMAP, findBasemapEntry } from '@blueprint-chart/lib'
import { useChartTypeOptions, type ChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'

const US_PROJECTION = 'albers-usa'
const NO_BASEMAP = 'none'

export function geometryBasemap(name: string): string {
  return `geometry:${name}`
}

function projectionApplies(projection: string, basemap: string): boolean {
  const entry = findBasemapEntry(basemap)
  if (entry?.planar) {
    return false
  }
  return projection !== US_PROJECTION || entry?.defaultProjection === US_PROJECTION
}

function uniqueName(name: string, taken: (string | undefined)[]): string {
  let candidate = name
  for (let suffix = 2; taken.includes(candidate); suffix++) {
    candidate = `${name}-${suffix}`
  }
  return candidate
}

export function useMapBasemap() {
  const { currentOptions, setOption, store: baseOptions } = useChartTypeOptions()
  const { layers, addLayer, removeLayer } = useMapLayers()
  const { scenes, update: updateScene } = useScenes()

  const basemap = computed(() => currentOptions.value.basemap || DEFAULT_BASEMAP)
  const projection = computed(() => currentOptions.value.projection ?? '')
  const hasProjection = computed(() => !findBasemapEntry(basemap.value)?.planar)
  const hasRegions = computed(() => basemap.value !== NO_BASEMAP)

  function setProjection(name: string) {
    setOption('projection', name)
  }

  function selectBasemap(id: string) {
    setOption('basemap', id)
    if (projection.value && !projectionApplies(projection.value, id)) {
      setProjection('')
    }
  }

  /** Keeps the geometry in the chart and returns the name it got. */
  function storeGeometry(name: string, topojson: string): string {
    const geometries = layers.value.filter(layer => layer.kind === 'geometry')
    const taken = geometries.map(layer => layer.target)
    const target = uniqueName(name, taken)
    addLayer('geometry', target, { topojson })
    return target
  }

  function addGeometry(name: string, topojson: string) {
    const target = storeGeometry(name, topojson)
    const id = geometryBasemap(target)
    selectBasemap(id)
  }

  function withoutBasemap(options: Partial<ChartTypeOptions>, id: string): Partial<ChartTypeOptions> {
    if (options.basemap !== id) {
      return options
    }
    const isStale = options.projection && !projectionApplies(options.projection, DEFAULT_BASEMAP)
    return { ...options, basemap: DEFAULT_BASEMAP, ...(isStale && { projection: '' }) }
  }

  /** The geometry belongs to the whole chart, so every scene that shows it falls back too. */
  function removeGeometry(name: string) {
    const id = geometryBasemap(name)
    removeLayer('geometry', name)
    baseOptions[ChartType.Map] = withoutBasemap(baseOptions[ChartType.Map] ?? {}, id)
    scenes.value.forEach(({ chartTypeOptions }, index) => {
      if (chartTypeOptions?.basemap === id) {
        updateScene(index, { chartTypeOptions: withoutBasemap(chartTypeOptions, id) })
      }
    })
  }

  return { basemap, projection, hasProjection, hasRegions, selectBasemap, setProjection, storeGeometry, addGeometry, removeGeometry }
}
