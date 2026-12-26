import { useMapLayers } from '@/stores/mapLayers'
import { uniqueName } from '@/utils/map/layers'

/** Adds and names the markers of a map, which tell them apart by name. */
export function useMapMarkers() {
  const { layers, addLayer, selectLayer, updateLayerAt } = useMapLayers()

  function namesBut(index?: number): (string | undefined)[] {
    const others = layers.value.filter((layer, i) => layer.kind === 'marker' && i !== index)
    return others.map(({ target }) => target)
  }

  function addMarker(name: string, at: string) {
    const target = uniqueName(name, namesBut(), ' ')
    addLayer('marker', target, { at })
    selectLayer(layers.value.length - 1)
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

  return { addMarker, nameError, renameMarker }
}
