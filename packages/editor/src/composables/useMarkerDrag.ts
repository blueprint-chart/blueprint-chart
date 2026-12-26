import type { Ref } from 'vue'
import { useEditorPanel } from '@/stores/editorPanel'
import { useMapLayers } from '@/stores/mapLayers'
import { useMarkerPlacementStore } from '@/stores/markerPlacement'
import { locate } from '@/utils/map/markers'

type Point = [number, number]

/** Several markers may share a name in the BPC, so each is also known by its rank among them. */
interface MarkerKey {
  id: string
  rank: number
}

interface Drag {
  index: number
  key: MarkerKey
  pointerId: number
  pointer: Point
  /** Of the marker itself, which is not where it was grabbed. */
  anchor: Point
}

const MARKER_SELECTOR = 'g.bc-map__marker'
/** All there is to grab of a marker made of text. */
const LABEL_SELECTOR = 'g.bc-map__marker-label'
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

function idOf(element: Element): string {
  const label = element.querySelector('[data-label-id]')
  return element.getAttribute('data-marker-id') ?? label?.getAttribute('data-label-id') ?? ''
}

function findNamed(container: HTMLElement, selector: string, id: string): SVGGElement[] {
  const elements = container.querySelectorAll<SVGGElement>(selector)
  return [...elements].filter(element => idOf(element) === id)
}

function findKey(container: HTMLElement, target: EventTarget | null): MarkerKey | undefined {
  for (const selector of [MARKER_SELECTOR, LABEL_SELECTOR]) {
    const element = (target as Element).closest<SVGGElement>(selector)
    if (element) {
      const id = idOf(element)
      const rank = findNamed(container, selector, id).indexOf(element)
      return { id, rank }
    }
  }
  return undefined
}

function findMarker(container: HTMLElement, { id, rank }: MarkerKey): SVGGElement | undefined {
  return findNamed(container, MARKER_SELECTOR, id)[rank]
}

function anchorOf(marker: SVGGElement | undefined): Point | undefined {
  const matrix = marker?.getScreenCTM()
  return matrix ? [matrix.e, matrix.f] : undefined
}

/** Looked up each time, as the map may be drawn again during a drag. */
function movingParts(container: HTMLElement, key: MarkerKey): SVGGElement[] {
  const marker = findMarker(container, key)
  const label = findNamed(container, LABEL_SELECTOR, key.id)[key.rank]
  return [marker, label].filter(element => element !== undefined)
}

function shift(container: HTMLElement, key: MarkerKey, [x, y]: Point): void {
  for (const element of movingParts(container, key)) {
    const parent = element.parentNode as SVGGElement
    const scale = parent.getScreenCTM()?.a ?? 1
    element.style.setProperty('translate', `${x / scale}px ${y / scale}px`)
  }
}

function putBack(container: HTMLElement, key: MarkerKey): void {
  for (const element of movingParts(container, key)) {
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

  function indexesOf(id: string): number[] {
    return layers.value.flatMap(({ kind, target = '', props }, index) => {
      const isDrawn = kind === 'marker' && target === id && props.visible !== 'false'
      return isDrawn ? [index] : []
    })
  }

  function moveTo(index: number, [x, y]: Point) {
    const at = locate(container.value!, x, y)
    if (at) {
      setLayerPropAt(index, 'at', at)
    }
  }

  function start(event: PointerEvent) {
    const canStart = isEditing.value && !drag && event.button === 0
    const key = canStart && findKey(container.value!, event.target)
    if (!key) {
      return
    }
    const marker = findMarker(container.value!, key)
    const anchor = anchorOf(marker)
    const index = indexesOf(key.id)[key.rank]
    if (!anchor || index === undefined) {
      return
    }
    // Also keeps the mouse events that would move an interactive map from firing.
    event.preventDefault()
    drag = { index, key, pointerId: event.pointerId, pointer: [event.clientX, event.clientY], anchor }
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
      shift(container.value!, drag.key, distance)
    }
  }

  function finish(event: PointerEvent): Drag | undefined {
    if (drag?.pointerId !== event.pointerId) {
      return undefined
    }
    const finished = drag
    drag = undefined
    putBack(container.value!, finished.key)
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

  /** Before the map, which would move with the finger too. */
  function holdMap(event: TouchEvent) {
    if (isEditing.value && findKey(container.value!, event.target)) {
      event.stopPropagation()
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
    const id = picked.value.target ?? ''
    const rank = indexesOf(id).indexOf(index)
    const marker = findMarker(container.value!, { id, rank })
    const anchor = anchorOf(marker)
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
  useEventListener(container, 'touchstart', holdMap, { capture: true })
  useEventListener(container, 'keydown', nudge)

  return { isEditing, canNudge }
}
