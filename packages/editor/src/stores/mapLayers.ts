import { ChartType, numericColumns, parseData } from '@blueprint-chart/lib'
import type { LayerConfig } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useScenes } from '@/stores/scenes'
import { withProp, type LayerProps } from '@/utils/map/layers'
import { joinOverrides, splitOverrides } from '@/utils/map/sceneLayers'

function createLayer(kind: string, target?: string, props: LayerProps = {}): LayerConfig {
  return target === undefined ? { kind, props } : { kind, target, props }
}

function defaultRegions(bpcData: string): LayerConfig {
  const data = parseData(bpcData)
  // An unset value reads the only column, even after new data renames it.
  const hasSeveralColumns = (data.series?.length ?? 0) > 1
  const [firstColumn] = hasSeveralColumns ? numericColumns(data) : []
  const props: LayerProps = firstColumn ? { value: firstColumn } : {}
  return createLayer('regions', undefined, props)
}

interface KeptLayers {
  layers: LayerConfig[]
  /** By scene id, since the scenes can move while the chart is not a map. */
  sceneLayers: Map<string, LayerConfig[] | undefined>
}

export const useMapLayersStore = defineStore('mapLayers', () => {
  const layers = shallowRef<LayerConfig[]>([])
  /** The layer picked in the panel, which may be hidden from it since. */
  const pickedIndex = shallowRef<number>()
  /** The layers of the map this chart was before it took another type. */
  let kept: KeptLayers | undefined
  const { chartType, data } = useChartConfig()._base
  const { scenes, update: updateScene } = useScenes()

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

  /** The scenes find the layers they change by kind and target, so they must follow a layer that goes away or changes. */
  function editOverrides(edit: (overrides: LayerConfig[]) => LayerConfig[], layerCount: number) {
    scenes.value.forEach(({ layers: own }, index) => {
      if (own?.length) {
        const overrides = splitOverrides(layers.value, own)
        const edited = edit(overrides)
        updateScene(index, { layers: joinOverrides(edited, layerCount) })
      }
    })
  }

  /** By position, since several areas or lines may have no target to tell them apart. */
  function updateLayerAt(index: number, changes: Partial<LayerConfig>) {
    const { target } = { ...layers.value[index], ...changes }
    if (target !== layers.value[index].target) {
      const retarget = (overrides: LayerConfig[]) => overrides.map((layer, i) => i === index ? { ...layer, target } : layer)
      editOverrides(retarget, layers.value.length)
    }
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
    const withoutLayer = (list: LayerConfig[]) => list.filter((_, i) => i !== index)
    editOverrides(withoutLayer, layers.value.length - 1)
    layers.value = withoutLayer(layers.value)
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

  function keepLayers() {
    const entries = scenes.value.map(scene => [scene.id, scene.layers] as const)
    kept = { layers: layers.value, sceneLayers: new Map(entries) }
  }

  /** Another chart must not get the layers of this one. */
  function forgetKeptLayers() {
    kept = undefined
  }

  function resetSceneLayers(sceneLayers?: KeptLayers['sceneLayers']) {
    scenes.value.forEach(({ id, layers: own }, index) => {
      const next = sceneLayers?.get(id)
      if (own || next) {
        updateScene(index, { layers: next })
      }
    })
  }

  // Sync, so that loading a chart can set its own layers right after its type.
  watch(chartType, (type, previousType) => {
    if (previousType === ChartType.Map) {
      keepLayers()
    }
    if (type === ChartType.Map) {
      reset(kept?.layers ?? [defaultRegions(data.value)])
      resetSceneLayers(kept?.sceneLayers)
    }
    else {
      reset()
      resetSceneLayers()
    }
  }, { flush: 'sync' })

  return { layers, pickedIndex, getLayer, selectLayer, setLayerProp, setLayerPropAt, updateLayerAt, addLayer, removeLayer, removeLayerAt, reset, forgetKeptLayers }
})

export function useMapLayers() {
  const store = useMapLayersStore()
  const { layers, pickedIndex } = storeToRefs(store)
  return {
    layers,
    pickedIndex,
    getLayer: store.getLayer,
    selectLayer: store.selectLayer,
    setLayerProp: store.setLayerProp,
    setLayerPropAt: store.setLayerPropAt,
    updateLayerAt: store.updateLayerAt,
    addLayer: store.addLayer,
    removeLayer: store.removeLayer,
    removeLayerAt: store.removeLayerAt,
    reset: store.reset,
    forgetKeptLayers: store.forgetKeptLayers,
  }
}
