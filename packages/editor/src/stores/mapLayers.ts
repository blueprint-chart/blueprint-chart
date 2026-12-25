import { ChartType, numericColumns, parseData } from '@blueprint-chart/lib'
import type { LayerConfig } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { isEditable, withProp, type LayerProps } from '@/utils/map/layers'

function createLayer(kind: string, target?: string, props: LayerProps = {}): LayerConfig {
  return target === undefined ? { kind, props } : { kind, target, props }
}

function defaultRegions(bpcData: string): LayerConfig {
  const data = parseData(bpcData)
  // Two-column data loses its column name in BPC, and an unset value reads that only column.
  const [firstColumn] = data.series ? numericColumns(data) : []
  const props: LayerProps = firstColumn ? { value: firstColumn } : {}
  return createLayer('regions', undefined, props)
}

export const useMapLayersStore = defineStore('mapLayers', () => {
  const layers = shallowRef<LayerConfig[]>([])
  const pickedIndex = shallowRef<number>()
  const { chartType, data } = useChartConfig()._base

  /** The layer whose settings are open. -1 when there is none to edit. */
  const selectedIndex = computed(() => pickedIndex.value ?? layers.value.findIndex(isEditable))

  function indexOfLayer(kind: string, target?: string): number {
    return layers.value.findIndex(layer => layer.kind === kind && layer.target === target)
  }

  function getLayer(kind: string, target?: string): LayerConfig | undefined {
    const index = indexOfLayer(kind, target)
    return layers.value[index]
  }

  function selectLayer(index: number) {
    pickedIndex.value = index
  }

  function addLayer(kind: string, target?: string, props?: LayerProps) {
    const layer = createLayer(kind, target, props)
    layers.value = [...layers.value, layer]
  }

  /** By position, since several areas or lines may have no target to tell them apart. */
  function updateLayerAt(index: number, changes: Partial<LayerConfig>) {
    layers.value = layers.value.map((layer, i) => i === index ? { ...layer, ...changes } : layer)
  }

  function setLayerPropAt(index: number, key: string, value: string | number | undefined) {
    const props = withProp(layers.value[index].props, key, value)
    updateLayerAt(index, { props })
  }

  function setLayerProp(kind: string, target: string | undefined, key: string, value: string | number | undefined) {
    const index = indexOfLayer(kind, target)
    if (index !== -1) {
      setLayerPropAt(index, key, value)
    }
    else if (value !== undefined) {
      addLayer(kind, target, { [key]: value })
    }
  }

  function removeLayerAt(index: number) {
    if (index === pickedIndex.value) {
      pickedIndex.value = undefined
    }
    else if (pickedIndex.value !== undefined && index < pickedIndex.value) {
      pickedIndex.value -= 1
    }
    layers.value = layers.value.filter((_, i) => i !== index)
  }

  function removeLayer(kind: string, target?: string) {
    const index = indexOfLayer(kind, target)
    if (index !== -1) {
      removeLayerAt(index)
    }
  }

  function reset(next: LayerConfig[] = []) {
    const picked = pickedIndex.value ?? -1
    // Editing the BPC loads the same layers again, so their settings stay open.
    if (layers.value[picked]?.kind !== next[picked]?.kind) {
      pickedIndex.value = undefined
    }
    layers.value = next
  }

  // Sync, so that loading a chart can set its own layers right after its type.
  watch(chartType, (type) => {
    const isMap = type === ChartType.Map
    reset(isMap ? [defaultRegions(data.value)] : [])
  }, { flush: 'sync' })

  return { layers, selectedIndex, getLayer, selectLayer, setLayerProp, setLayerPropAt, updateLayerAt, addLayer, removeLayer, removeLayerAt, reset }
})

export function useMapLayers() {
  const store = useMapLayersStore()
  const { layers, selectedIndex } = storeToRefs(store)
  return {
    layers,
    selectedIndex,
    getLayer: store.getLayer,
    selectLayer: store.selectLayer,
    setLayerProp: store.setLayerProp,
    setLayerPropAt: store.setLayerPropAt,
    updateLayerAt: store.updateLayerAt,
    addLayer: store.addLayer,
    removeLayer: store.removeLayer,
    removeLayerAt: store.removeLayerAt,
    reset: store.reset,
  }
}
