import { useMapLayers } from '@/stores/mapLayers'
import { toNumberProp, type LayerProps } from '@/utils/map/layers'

/** Reads and writes the map layer whose settings are open. */
export function useSelectedMapLayer() {
  const { layers, selectedIndex, setLayerPropAt, updateLayerAt } = useMapLayers()

  const layer = computed(() => layers.value[selectedIndex.value])
  const props = computed<LayerProps>({
    get: () => layer.value?.props ?? {},
    set: next => updateLayerAt(selectedIndex.value, { props: next }),
  })

  function textProp(key: string): string {
    return String(props.value[key] ?? '')
  }

  function setProp(key: string, value: string | number | undefined) {
    setLayerPropAt(selectedIndex.value, key, value)
  }

  function setNumberProp(key: string, value: string | number) {
    const number = toNumberProp(value)
    setProp(key, number)
  }

  function setTarget(target: string | undefined) {
    updateLayerAt(selectedIndex.value, { target })
  }

  return { layer, props, textProp, setProp, setNumberProp, setTarget }
}
