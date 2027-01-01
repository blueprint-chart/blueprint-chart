import { suggestBasemap } from '@blueprint-chart/lib'
import type { BasemapSuggestion } from '@blueprint-chart/lib'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useRegionMatch } from '@/composables/useRegionMatch'
import { useMapLayers } from '@/stores/mapLayers'

/** A basemap that matches more rows than the current one. It is only offered, never picked for the author. */
export function useBasemapSuggestion() {
  const { basemap, hasRegions, selectBasemap } = useMapBasemap()
  const { getLayer, setLayerProp } = useMapLayers()
  const { status, labels, matchedCount } = useRegionMatch()

  const bestFit = computedAsync(() => suggestBasemap(labels.value))
  const total = computed(() => labels.value.length)
  const canCompare = computed(() => {
    const regions = getLayer('regions')
    return status.value === 'ready' && hasRegions.value && regions !== undefined
  })
  const suggestion = computed<BasemapSuggestion | undefined>(() => {
    const fit = bestFit.value
    if (!canCompare.value || !fit || fit.entry.id === basemap.value) {
      return undefined
    }
    return fit.matched > matchedCount.value ? fit : undefined
  })

  function accept() {
    if (!suggestion.value) {
      return
    }
    const { id } = suggestion.value.entry
    // The rows were counted with the key that suits them best, which another key could contradict.
    setLayerProp('regions', undefined, 'key', undefined)
    selectBasemap(id)
  }

  return { suggestion, total, accept }
}
