import { useListedLayers } from '@/composables/useListedLayers'
import { useMapLayers } from '@/stores/mapLayers'
import { isNumberText, toNumberProp, withProp, type LayerProps } from '@/utils/map/layers'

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

  /**
   * Refuses a text that is not a number, so the layer keeps the last valid one.
   * So is a number under `min`, which may be the start of a valid one.
   */
  function setNumberProp(key: string, value: string | number, max: number, min = 0) {
    if (isNumberText(value, min)) {
      const number = toNumberProp(value, max)
      setProp(key, number)
    }
  }

  function setTarget(target: string | undefined) {
    updateLayerAt(selectedIndex.value, { target })
  }

  /** A geometry is drawn instead of the region, which would still name the layer. */
  function setGeometry(name: string) {
    const nextProps = withProp(props.value, 'geometry', name)
    const target = name ? undefined : layer.value?.target
    updateLayerAt(selectedIndex.value, { target, props: nextProps })
  }

  return { layer, props, textProp, setProp, setNumberProp, setTarget, setGeometry }
}
