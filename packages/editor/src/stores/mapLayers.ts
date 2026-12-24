import { ChartType, numericColumns, parseData } from '@blueprint-chart/lib'
import type { LayerConfig } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'

type LayerProps = LayerConfig['props']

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
  const { chartType, data } = useChartConfig()._base

  function indexOfLayer(kind: string, target?: string): number {
    return layers.value.findIndex(layer => layer.kind === kind && layer.target === target)
  }

  function getLayer(kind: string, target?: string): LayerConfig | undefined {
    const index = indexOfLayer(kind, target)
    return layers.value[index]
  }

  function addLayer(kind: string, target?: string, props?: LayerProps) {
    const layer = createLayer(kind, target, props)
    layers.value = [...layers.value, layer]
  }

  function setLayerProp(kind: string, target: string | undefined, key: string, value: string | number | undefined) {
    const index = indexOfLayer(kind, target)
    if (index === -1) {
      if (value !== undefined) {
        addLayer(kind, target, { [key]: value })
      }
      return
    }
    const props = { ...layers.value[index].props }
    if (value === undefined) {
      delete props[key]
    }
    else {
      props[key] = value
    }
    layers.value = layers.value.map((layer, i) => i === index ? { ...layer, props } : layer)
  }

  function removeLayer(kind: string, target?: string) {
    const index = indexOfLayer(kind, target)
    layers.value = layers.value.filter((_, i) => i !== index)
  }

  function reset(next: LayerConfig[] = []) {
    layers.value = next
  }

  // Sync, so that loading a chart can set its own layers right after its type.
  watch(chartType, (type) => {
    const isMap = type === ChartType.Map
    reset(isMap ? [defaultRegions(data.value)] : [])
  }, { flush: 'sync' })

  return { layers, getLayer, setLayerProp, addLayer, removeLayer, reset }
})

export function useMapLayers() {
  const store = useMapLayersStore()
  const { layers } = storeToRefs(store)
  return {
    layers,
    getLayer: store.getLayer,
    setLayerProp: store.setLayerProp,
    addLayer: store.addLayer,
    removeLayer: store.removeLayer,
    reset: store.reset,
  }
}
