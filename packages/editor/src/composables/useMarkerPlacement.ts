import type { Ref } from 'vue'
import { useMapMarkers } from '@/composables/useMapMarkers'
import { useMarkerPlacementStore } from '@/stores/markerPlacement'
import { locate } from '@/utils/map/markers'

const DEFAULT_NAME = 'Marker'
const MAP_CONTROLS_SELECTOR = '.bc-map__controls'

/** Adds a marker where the map is clicked. For the component that owns the preview: any other one starts it from the store. */
export function useMarkerPlacement(container: Ref<HTMLElement | null>) {
  const store = useMarkerPlacementStore()
  const { placing } = storeToRefs(store)
  const { startPlacing, cancel } = store
  const { canPlace, addMarker } = useMapMarkers()
  const isStuck = computed(() => placing.value && !canPlace.value)

  function place(event: MouseEvent) {
    const isOnControls = (event.target as Element).closest(MAP_CONTROLS_SELECTOR) !== null
    if (!placing.value || isOnControls) {
      return
    }
    const at = locate(container.value!, event.clientX, event.clientY)
    if (at) {
      cancel()
      addMarker(DEFAULT_NAME, at)
    }
  }

  function cancelOnEscape(event: KeyboardEvent) {
    if (placing.value && event.key === 'Escape') {
      event.stopImmediatePropagation()
      cancel()
    }
  }

  whenever(isStuck, cancel)
  useEventListener(container, 'click', place)
  useEventListener(window, 'keydown', cancelOnEscape, { capture: true })
  onScopeDispose(cancel)

  return { placing, startPlacing, cancel }
}
