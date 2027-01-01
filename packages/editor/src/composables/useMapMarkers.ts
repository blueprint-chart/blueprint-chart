import { ChartType } from '@blueprint-chart/lib'
import { readRenderSnapshot } from '@/composables/useChartPreview'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapViewOptions } from '@/composables/useMapViewOptions'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'
import { buildChartRender } from '@/utils/chart/chartRender'
import { uniqueName } from '@/utils/map/layers'

/** Close enough to read the names of the streets. */
const STREET_ZOOM = '14'
const STREET_TILES = 'light'
const CONTENT_LAYERS = ['regions', 'symbols', 'area', 'path', 'marker']

/** Adds and names the markers of a map, which tell them apart by name. */
export function useMapMarkers() {
  const { layers, addLayer, selectLayer, updateLayerAt } = useMapLayers()
  const { hasProjection, hasMovableView } = useMapBasemap()
  const { currentOptions, setOption } = useChartTypeOptions()
  const { setView } = useMapViewOptions()

  /** Whether the preview shows a map to click. */
  const canPlace = computed(() => {
    const snapshot = readRenderSnapshot()
    const preview = buildChartRender(snapshot)
    const isMap = preview.kind === 'chart' && preview.definition.chartType === ChartType.Map
    return isMap && hasProjection.value
  })

  function namesBut(index?: number): (string | undefined)[] {
    const others = layers.value.filter((layer, i) => layer.kind === 'marker' && i !== index)
    return others.map(({ target }) => target)
  }

  function addMarker(name: string, at: string) {
    const target = uniqueName(name, namesBut(), ' ')
    addLayer('marker', target, { at })
    selectLayer(layers.value.length - 1)
  }

  /** Whether the map shows nothing yet that a closer view would hide. */
  function isUnframed(): boolean {
    const { center, zoom, fit, clip } = currentOptions.value
    const hasView = [center, zoom, fit, clip].some(Boolean)
    const hasContent = layers.value.some(({ kind }) => CONTENT_LAYERS.includes(kind))
    return hasMovableView.value && !hasView && !hasContent
  }

  function showStreets(center: string) {
    setView({ center, zoom: STREET_ZOOM })
    const { tiles = 'none' } = currentOptions.value
    if (tiles === 'none') {
      setOption('tiles', STREET_TILES)
    }
  }

  /** Marks a place found by search. The first one also frames a map without data. */
  function addPlace(name: string, at: string) {
    const isFirst = isUnframed()
    addMarker(name, at)
    if (isFirst) {
      showStreets(at)
    }
  }

  function nameError(index: number, name: string): string | undefined {
    const trimmed = name.trim()
    if (!trimmed) {
      return 'Enter a name.'
    }
    return namesBut(index).includes(trimmed) ? 'Another marker has this name.' : undefined
  }

  function renameMarker(index: number, name: string) {
    updateLayerAt(index, { target: name.trim() })
  }

  return { canPlace, addMarker, addPlace, nameError, renameMarker }
}
