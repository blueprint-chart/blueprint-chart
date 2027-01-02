import type { CSSProperties, Ref } from 'vue'

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'height'>

const MAP_SELECTOR = 'svg.bc-map'
const OBSTACLES_SELECTOR = '.bc-map__legend, .bc-map__controls'
const GAP = 8

function isInTheWay(box: Box, bar: Box, top: number): boolean {
  const isBeside = box.right <= bar.left || box.left >= bar.right
  const isAboveOrBelow = box.bottom <= top || box.top >= top + bar.height
  return !isBeside && !isAboveOrBelow
}

/** The first place from the top of the map that is clear of the obstacles, or its bottom when they leave none. */
function findTop(map: Box, bar: Box, obstacles: Box[]): number {
  const fromTop = [...obstacles].sort((a, b) => a.top - b.top)
  const highest = map.top + GAP
  const lowest = map.bottom - bar.height - GAP
  const clear = fromTop.reduce((top, box) => isInTheWay(box, bar, top) ? box.bottom + GAP : top, highest)
  return Math.max(highest, Math.min(clear, lowest))
}

/** Keeps the bar off the title, the legend and the zoom buttons of the map, next to which it is positioned. */
export function useMapViewBarPlace(container: Ref<HTMLElement | null>, bar: Ref<HTMLElement | null>, isShown: Ref<boolean>) {
  const offset = shallowRef<number>()
  const placeStyle = computed<CSSProperties | undefined>(() => {
    return offset.value === undefined ? undefined : { top: `${offset.value}px` }
  })

  function place() {
    const map = container.value?.querySelector(MAP_SELECTOR)
    if (!container.value || !bar.value || !map || !isShown.value) {
      return
    }
    const obstacles = [...map.querySelectorAll(OBSTACLES_SELECTOR)]
    const boxes = obstacles.map(obstacle => obstacle.getBoundingClientRect())
    const top = findTop(map.getBoundingClientRect(), bar.value.getBoundingClientRect(), boxes)
    const containerBox = container.value.getBoundingClientRect()
    offset.value = top - containerBox.top + container.value.offsetTop
  }

  watch(isShown, place, { flush: 'post', immediate: true })
  useResizeObserver(container, place)
  // Another scene or new data may move the legend.
  useMutationObserver(container, place, { childList: true, subtree: true })

  return { placeStyle }
}
