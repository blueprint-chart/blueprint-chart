import type { Ref } from 'vue'
import { useMapMarkers } from '@/composables/useMapMarkers'
import { useMarkerPlacementStore } from '@/stores/markerPlacement'
import { locate } from '@/utils/map/markers'

const DEFAULT_NAME = 'Marker'
const MAP_SELECTOR = 'svg.bc-map'
const MAP_CONTROLS_SELECTOR = '.bc-map__controls'

/** Adds a marker where the map is clicked, or at its center with Enter. For the component that owns the preview: any other one starts it from the store. */
export function useMarkerPlacement(container: Ref<HTMLElement | null>) {
  const store = useMarkerPlacementStore()
  const { placing } = storeToRefs(store)
  const { startPlacing, cancel: stopPlacing } = store
  const { canPlace, addMarker } = useMapMarkers()
  const isStuck = computed(() => placing.value && !canPlace.value)
  let opener: HTMLElement | null = null

  function findMap(): SVGSVGElement | null | undefined {
    return container.value?.querySelector<SVGSVGElement>(MAP_SELECTOR)
  }

  function focusPreview() {
    container.value?.focus({ preventScroll: true })
  }

  /** The arrow keys only move a map that has the focus itself. */
  function focusMap() {
    opener = document.activeElement as HTMLElement | null
    const map = findMap()
    const target = map?.hasAttribute('tabindex') ? map : container.value
    target?.focus({ preventScroll: true })
  }

  function cancel() {
    stopPlacing()
    const canReturn = opener?.isConnected && opener !== document.body
    if (canReturn) {
      opener!.focus()
      return
    }
    focusPreview()
  }

  function placeAt(clientX: number, clientY: number): boolean {
    const at = locate(container.value!, clientX, clientY)
    if (!at) {
      return false
    }
    stopPlacing()
    addMarker(DEFAULT_NAME, at)
    return true
  }

  function placeOnClick(event: MouseEvent) {
    const isOnControls = (event.target as Element).closest(MAP_CONTROLS_SELECTOR) !== null
    if (placing.value && !isOnControls) {
      placeAt(event.clientX, event.clientY)
    }
  }

  /** The preview then takes the focus: its arrow keys move the new marker. */
  function placeAtCenter() {
    const map = findMap()
    if (!map) {
      return
    }
    const { left, top, width, height } = map.getBoundingClientRect()
    const isPlaced = placeAt(left + width / 2, top + height / 2)
    if (isPlaced) {
      focusPreview()
    }
  }

  function handleKey(event: KeyboardEvent) {
    if (!placing.value) {
      return
    }
    if (event.key === 'Escape') {
      event.stopImmediatePropagation()
      cancel()
      return
    }
    // The buttons in the preview keep their own Enter.
    const isOnMap = event.target === container.value || event.target === findMap()
    // The press that started the placement repeats while the key is held.
    if (event.key === 'Enter' && !event.repeat && isOnMap) {
      event.preventDefault()
      event.stopImmediatePropagation()
      placeAtCenter()
    }
  }

  // After the panel of a narrow screen, which gives the focus back when it closes.
  whenever(placing, focusMap, { flush: 'post' })
  whenever(isStuck, stopPlacing)
  useEventListener(container, 'click', placeOnClick)
  useEventListener(window, 'keydown', handleKey, { capture: true })
  onScopeDispose(stopPlacing)

  return { placing, startPlacing, cancel }
}
