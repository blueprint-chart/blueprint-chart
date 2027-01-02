import { ChartType, DEFAULT_BASEMAP, findBasemapEntry, readMapConfig } from '@blueprint-chart/lib'
import { useChartTypeOptions, type ChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { hasAreas } from '@/utils/map/geometryFile'
import { uniqueName } from '@/utils/map/layers'

const US_PROJECTION = 'albers-usa'
const MERCATOR_PROJECTION = 'mercator'
export const NO_BASEMAP = 'none'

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

export function useMapBasemap() {
  const { currentOptions, setOption, store: baseOptions } = useChartTypeOptions()
  const { layers, getLayer, addLayer, removeLayer } = useMapLayers()
  const { scenes, update: updateScene } = useScenes()

  const basemap = computed(() => currentOptions.value.basemap || DEFAULT_BASEMAP)
  const projection = computed(() => currentOptions.value.projection ?? '')
  const hasProjection = computed(() => !findBasemapEntry(basemap.value)?.planar)
  const hasRegions = computed(() => basemap.value !== NO_BASEMAP)
  const drawnProjection = computed(() => readMapConfig({ basemap: basemap.value, projection: projection.value }).projection)
  const reliefProjection = computed(() => readMapConfig({ basemap: basemap.value, projection: projection.value, relief: true }).projection)
  /** Turning the relief on can change the automatic projection. */
  const canShowRelief = computed(() => hasProjection.value && reliefProjection.value === MERCATOR_PROJECTION)
  /** The other maps always show their whole area, whatever their center and zoom. */
  const hasMovableView = computed(() => hasProjection.value && drawnProjection.value !== US_PROJECTION)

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

  /** Whether an area or a line has this geometry. */
  function isGeometryDrawn(name: string): boolean {
    return layers.value.some(({ props }) => String(props.geometry ?? '') === name)
  }

  function isBasemapOfAnyScene(id: string): boolean {
    const sceneOptions = scenes.value.map(({ chartTypeOptions }) => chartTypeOptions)
    const allOptions = [baseOptions[ChartType.Map], ...sceneOptions]
    return allOptions.some(options => options?.basemap === id)
  }

  /**
   * An uploaded file can be large, so it leaves the chart along with the last thing that shows it.
   * One with areas stays, since the basemap browser offers it and can remove it.
   */
  function dropUnusedGeometry(name: string) {
    const id = geometryBasemap(name)
    const topojson = String(getLayer('geometry', name)?.props.topojson)
    if (!isGeometryDrawn(name) && !isBasemapOfAnyScene(id) && !hasAreas(topojson)) {
      removeLayer('geometry', name)
    }
  }

  return {
    basemap,
    projection,
    hasProjection,
    hasRegions,
    canShowRelief,
    hasMovableView,
    selectBasemap,
    setProjection,
    storeGeometry,
    addGeometry,
    removeGeometry,
    isGeometryDrawn,
    dropUnusedGeometry,
  }
}
