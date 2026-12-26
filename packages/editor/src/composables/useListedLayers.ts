import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapLayers } from '@/stores/mapLayers'
import { isEditable, listLayers } from '@/utils/map/layers'

/** The layers the panel shows, and the one whose settings are open. */
export function useListedLayers() {
  const { layers, pickedIndex } = useMapLayers()
  const { hasRegions } = useMapBasemap()

  const rows = computed(() => {
    const listed = listLayers(layers.value)
    return hasRegions.value ? listed : listed.filter(({ kind }) => kind !== 'regions')
  })
  const markerRows = computed(() => rows.value.filter(({ kind }) => kind === 'marker'))
  const layerRows = computed(() => rows.value.filter(({ kind }) => kind !== 'marker'))
  const selected = computed(() => {
    const picked = rows.value.find(({ index }) => index === pickedIndex.value)
    return picked ?? rows.value.find(isEditable)
  })
  /** -1 when there is no layer to edit. */
  const selectedIndex = computed(() => selected.value?.index ?? -1)

  return { rows, layerRows, markerRows, selected, selectedIndex }
}
