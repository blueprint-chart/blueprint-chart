import type { Ref } from 'vue'
import { getReaderView, MAP_VIEW_EVENT, setReaderView, ZOOM_RANGE, type ReaderView } from '@blueprint-chart/lib'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapViewOptions } from '@/composables/useMapViewOptions'
import { formatLonLat } from '@/utils/map/markers'

const CENTER_DIGITS = 4
const ZOOM_DIGITS = 1

function formatZoom(zoom: number): string {
  const [min, max] = ZOOM_RANGE
  const inRange = Math.min(Math.max(zoom, min), max)
  return String(Number(inRange.toFixed(ZOOM_DIGITS)))
}

/** Frames the active scene, or the chart when no scene is active, by moving the map of the preview. */
export function useMapView(container: Ref<HTMLElement | null>) {
  const { center, zoom, setCenter, setZoom } = useMapViewOptions()
  const { hasMovableView } = useMapBasemap()
  const canvasView = shallowRef<ReaderView>()

  function readCanvas() {
    canvasView.value = container.value ? getReaderView(container.value) : undefined
  }

  function isSaved(view: ReaderView): boolean {
    return formatLonLat(view.center, CENTER_DIGITS) === center.value && formatZoom(view.zoom) === zoom.value
  }

  /** The canvas view when it differs from the saved one. */
  const pending = computed(() => {
    const view = canvasView.value
    return view && hasMovableView.value && !isSaved(view) ? view : undefined
  })

  /** The tilt is not set on the canvas, so the scene already has it. */
  function saveView() {
    if (pending.value) {
      const view = pending.value
      setCenter(formatLonLat(view.center, CENTER_DIGITS))
      setZoom(formatZoom(view.zoom))
    }
  }

  function resetView() {
    if (container.value) {
      setReaderView(container.value, undefined)
    }
  }

  function clearView() {
    setCenter('')
    setZoom('')
    resetView()
  }

  useEventListener(container, MAP_VIEW_EVENT, readCanvas)
  // Drawing another scene or another map drops the canvas view without an event.
  useMutationObserver(container, readCanvas, { childList: true, subtree: true })
  watch(container, readCanvas, { immediate: true })

  return { pending, saveView, resetView, clearView }
}
