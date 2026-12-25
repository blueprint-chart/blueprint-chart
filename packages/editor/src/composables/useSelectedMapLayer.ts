import { useListedLayers } from '@/composables/useListedLayers'
import { useMapLayers } from '@/stores/mapLayers'
import { isNumberText, toNumberProp, type LayerProps } from '@/utils/map/layers'

/** Reads and writes the map layer whose settings are open. */
export function useSelectedMapLayer() {
  const { layers, setLayerPropAt, updateLayerAt } = useMapLayers()
  const { selectedIndex } = useListedLayers()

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

  /** Refuses a text that is not a number, so the layer keeps the last valid one. */
  function setNumberProp(key: string, value: string | number, max: number) {
    if (isNumberText(value)) {
      const number = toNumberProp(value, max)
      setProp(key, number)
    }
  }

  function setTarget(target: string | undefined) {
    updateLayerAt(selectedIndex.value, { target })
  }

  return { layer, props, textProp, setProp, setNumberProp, setTarget }
}
