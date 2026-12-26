/** Outlives the panel, whose drawer closes to uncover the map on a narrow screen. */
export const useMarkerPlacementStore = defineStore('markerPlacement', () => {
  const placing = shallowRef(false)

  function startPlacing() {
    placing.value = true
  }

  function cancel() {
    placing.value = false
  }

  return { placing, startPlacing, cancel }
})
