import { ChartType, parseData } from '@blueprint-chart/lib'
import type { LayerConfig } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptionsStore } from '@/stores/chartTypeOptions'
import { useScenes, type SceneOverride } from '@/stores/scenes'
import { defaultColumn, followData, type DataFrame } from '@/utils/map/followData'
import { toSymbolsProps, withProp, type LayerProps } from '@/utils/map/layers'
import { joinOverrides, splitOverrides } from '@/utils/map/sceneLayers'

function createLayer(kind: string, target?: string, props: LayerProps = {}): LayerConfig {
  return target === undefined ? { kind, props } : { kind, target, props }
}

function defaultRegions(data: string): LayerConfig {
  const chartData = parseData(data)
  const column = defaultColumn(chartData)
  const props = withProp({}, 'value', column)
  return createLayer('regions', undefined, props)
}

interface KeptLayers {
  /** What the layers were made for. */
  data: string
  layers: LayerConfig[]
  /** By id, since the scenes can move while the chart is not a map. */
  scenes: Map<string, SceneOverride>
}

export const useMapLayersStore = defineStore('mapLayers', () => {
  const layers = shallowRef<LayerConfig[]>([])
  /** The layer picked in the panel, which may be hidden from it since. */
  const pickedIndex = shallowRef<number>()
  /** The layers of the map this chart was before it took another type. */
  let kept: KeptLayers | undefined
  const { chartType, data } = useChartConfig()._base
  const { store: typeOptions } = useChartTypeOptionsStore()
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

  function showSymbols() {
    const index = indexOfLayer('symbols')
    setLayerPropAt(index, 'visible', undefined)
    selectLayer(index)
  }

  /** A map that already has symbols keeps them as they are, without its regions. */
  function turnRegionsIntoSymbols(at?: string) {
    const index = indexOfLayer('regions')
    if (getLayer('symbols')) {
      removeLayerAt(index)
      showSymbols()
      return
    }
    const toSymbols = (layer: LayerConfig) => ({ ...layer, kind: 'symbols', props: toSymbolsProps(layer.props) })
    const convert = (list: LayerConfig[]) => list.map((layer, i) => i === index ? toSymbols(layer) : layer)
    editOverrides(convert, layers.value.length)
    layers.value = convert(layers.value)
    setLayerPropAt(index, 'at', at)
    selectLayer(index)
  }

  function reset(next: LayerConfig[] = []) {
    const picked = pickedIndex.value ?? -1
    // Editing the BPC loads the same layers again, so their settings stay open.
    if (layers.value[picked]?.kind !== next[picked]?.kind) {
      pickedIndex.value = undefined
    }
    layers.value = next
  }

  function snapshotLayers(chartData = data.value): KeptLayers {
    const entries = scenes.value.map(scene => [scene.id, scene] as const)
    return { data: chartData, layers: layers.value, scenes: new Map(entries) }
  }

  function withDataLayer(list: LayerConfig[]): LayerConfig[] {
    const hasDataLayer = list.some(({ kind }) => kind === 'regions' || kind === 'symbols')
    const hasBasemap = typeOptions[ChartType.Map]?.basemap !== 'none'
    return hasDataLayer || !hasBasemap ? list : [defaultRegions(data.value), ...list]
  }

  function resetSceneLayers(sceneLayers: (LayerConfig[] | undefined)[] = []) {
    scenes.value.forEach(({ layers: own }, index) => {
      const next = sceneLayers[index]
      if (own || next) {
        updateScene(index, { layers: next })
      }
    })
  }

  /** Brings back the layers, on the columns of the data there is now. */
  function restoreLayers(previous: KeptLayers) {
    const chartFrame: DataFrame = { layers: previous.layers, previousData: previous.data, data: data.value }
    const sceneFrames = scenes.value.map(({ id, data: sceneData }): DataFrame => {
      const scene = previous.scenes.get(id)
      return { layers: scene?.layers, previousData: scene?.data, data: sceneData }
    })
    const [chartLayers, ...sceneLayers] = followData([chartFrame, ...sceneFrames])
    reset(chartLayers)
    resetSceneLayers(sceneLayers)
  }

  function replaceSceneData(index: number, sceneData: string) {
    const previous = snapshotLayers()
    updateScene(index, { data: sceneData })
    if (chartType.value === ChartType.Map) {
      restoreLayers(previous)
    }
  }

  /** Another chart must not get the layers of this one. */
  function forgetKeptLayers() {
    kept = undefined
  }

  // Sync, so that loading a chart can set its own layers right after its type.
  watch(chartType, (type, previousType) => {
    if (previousType === ChartType.Map) {
      kept = snapshotLayers()
    }
    if (type !== ChartType.Map) {
      reset()
      resetSceneLayers()
      return
    }
    if (!kept) {
      reset([defaultRegions(data.value)])
      resetSceneLayers()
      return
    }
    restoreLayers(kept)
    if (data.value && data.value !== kept.data) {
      layers.value = withDataLayer(layers.value)
    }
  }, { flush: 'sync' })

  // Sync, so that the code and undo, which write the data first, then set the layers as they are written.
  watch(data, (_, previousData) => {
    if (chartType.value === ChartType.Map) {
      const previous = snapshotLayers(previousData)
      restoreLayers(previous)
    }
  }, { flush: 'sync' })

  return { layers, pickedIndex, getLayer, selectLayer, setLayerProp, setLayerPropAt, updateLayerAt, addLayer, removeLayer, removeLayerAt, turnRegionsIntoSymbols, reset, replaceSceneData, forgetKeptLayers }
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
    turnRegionsIntoSymbols: store.turnRegionsIntoSymbols,
    reset: store.reset,
    replaceSceneData: store.replaceSceneData,
    forgetKeptLayers: store.forgetKeptLayers,
  }
}
