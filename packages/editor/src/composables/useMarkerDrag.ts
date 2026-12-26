import type { Ref } from 'vue'
import { useEditorPanel } from '@/stores/editorPanel'
import { useMapLayers } from '@/stores/mapLayers'
import { useMarkerPlacementStore } from '@/stores/markerPlacement'
import { locate } from '@/utils/map/markers'

type Point = [number, number]

interface Drag {
  /** Of the marker in the layers of the chart. */
  index: number
  pointerId: number
  pointer: Point
  /** Of the marker itself, which is not where it was grabbed. */
  anchor: Point
}

const MARKER_SELECTOR = 'g.bc-map__marker'
/** All there is to grab of a marker made of text. */
const LABEL_SELECTOR = 'g.bc-map__marker-label'
const LAYER_INDEX = 'data-layer-index'
/** The panel of a narrow screen closes to uncover the map. */
const EDITING_TABS = ['layers', '']
const MIN_DRAG_PX = 3
const NUDGE_PX = 1
const LARGE_NUDGE_PX = 10
const NUDGE_DIRECTIONS = new Map<string, Point>([
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, -1]],
  ['ArrowDown', [0, 1]],
])

function findIndex(target: EventTarget | null): number | undefined {
  const element = (target as Element).closest(`${MARKER_SELECTOR}, ${LABEL_SELECTOR}`)
  const index = element?.getAttribute(LAYER_INDEX)
  return index ? Number(index) : undefined
}

function anchorOf(container: HTMLElement, index: number): Point | undefined {
  const marker = container.querySelector<SVGGElement>(`${MARKER_SELECTOR}[${LAYER_INDEX}="${index}"]`)
  const matrix = marker?.getScreenCTM()
  return matrix ? [matrix.e, matrix.f] : undefined
}

/** Looked up each time, as the map may be drawn again during a drag. */
function movingParts(container: HTMLElement, index: number): NodeListOf<SVGGElement> {
  const ofLayer = `[${LAYER_INDEX}="${index}"]`
  return container.querySelectorAll<SVGGElement>(`${MARKER_SELECTOR}${ofLayer}, ${LABEL_SELECTOR}${ofLayer}`)
}

function shift(container: HTMLElement, index: number, [x, y]: Point): void {
  for (const element of movingParts(container, index)) {
    const parent = element.parentNode as SVGGElement
    const scale = parent.getScreenCTM()?.a ?? 1
    element.style.setProperty('translate', `${x / scale}px ${y / scale}px`)
  }
}

function putBack(container: HTMLElement, index: number): void {
  for (const element of movingParts(container, index)) {
    element.style.removeProperty('translate')
  }
}

/** Moves the markers of the preview with the pointer, and the selected one with the arrow keys. */
export function useMarkerDrag(container: Ref<HTMLElement | null>) {
  const { layers, pickedIndex, selectLayer, setLayerPropAt } = useMapLayers()
  const { activeTab } = useEditorPanel()
  const { placing } = storeToRefs(useMarkerPlacementStore())
  let drag: Drag | undefined

  const isEditing = computed(() => !placing.value && EDITING_TABS.includes(activeTab.value))
  const picked = computed(() => layers.value[pickedIndex.value ?? -1])
  const canNudge = computed(() => isEditing.value && picked.value?.kind === 'marker' && picked.value.props.visible !== 'false')

  /** Leaves out the markers a scene adds, which are not among the layers of the chart. */
  function grabbedIndex(target: EventTarget | null): number | undefined {
    const index = findIndex(target)
    return index !== undefined && index < layers.value.length ? index : undefined
  }

  function moveTo(index: number, [x, y]: Point) {
    const at = locate(container.value!, x, y)
    if (at) {
      setLayerPropAt(index, 'at', at)
    }
  }

  function start(event: PointerEvent) {
    const canStart = isEditing.value && !drag && event.button === 0
    const index = canStart ? grabbedIndex(event.target) : undefined
    if (index === undefined) {
      return
    }
    const anchor = anchorOf(container.value!, index)
    if (!anchor) {
      return
    }
    // Also keeps the mouse events that would move an interactive map from firing.
    event.preventDefault()
    drag = { index, pointerId: event.pointerId, pointer: [event.clientX, event.clientY], anchor }
    selectLayer(index)
    container.value!.setPointerCapture?.(event.pointerId)
    container.value!.focus({ preventScroll: true })
  }

  function distanceOf({ pointer: [x, y] }: Drag, event: PointerEvent): Point {
    return [event.clientX - x, event.clientY - y]
  }

  function move(event: PointerEvent) {
    if (drag?.pointerId === event.pointerId) {
      const distance = distanceOf(drag, event)
      shift(container.value!, drag.index, distance)
    }
  }

  function finish(event: PointerEvent): Drag | undefined {
    if (drag?.pointerId !== event.pointerId) {
      return undefined
    }
    const finished = drag
    drag = undefined
    putBack(container.value!, finished.index)
    return finished
  }

  function drop(event: PointerEvent) {
    const finished = finish(event)
    if (!finished) {
      return
    }
    const [x, y] = distanceOf(finished, event)
    const [anchorX, anchorY] = finished.anchor
    if (Math.hypot(x, y) >= MIN_DRAG_PX) {
      moveTo(finished.index, [anchorX + x, anchorY + y])
    }
  }

  /** Before the map, which would move with the finger, and the browser, which would scroll the page and cancel the drag. */
  function holdMarker(event: TouchEvent) {
    if (isEditing.value && grabbedIndex(event.target) !== undefined) {
      event.stopPropagation()
      event.preventDefault()
    }
  }

  /** The arrow keys of the map itself move its view. */
  function nudge(event: KeyboardEvent) {
    const direction = NUDGE_DIRECTIONS.get(event.key)
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey
    if (!canNudge.value || !direction || hasModifier || event.target !== container.value) {
      return
    }
    const index = pickedIndex.value!
    const anchor = anchorOf(container.value!, index)
    if (!anchor) {
      return
    }
    event.preventDefault()
    const step = event.shiftKey ? LARGE_NUDGE_PX : NUDGE_PX
    moveTo(index, [anchor[0] + direction[0] * step, anchor[1] + direction[1] * step])
  }

  useEventListener(container, 'pointerdown', start)
  useEventListener(container, 'pointermove', move)
  useEventListener(container, 'pointerup', drop)
  useEventListener(container, 'pointercancel', finish)
  useEventListener(container, 'touchstart', holdMarker, { capture: true, passive: false })
  useEventListener(container, 'keydown', nudge)

  return { isEditing, canNudge }
}
