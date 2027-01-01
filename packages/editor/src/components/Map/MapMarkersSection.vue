<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import { useListedLayers } from '@/composables/useListedLayers'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapMarkers } from '@/composables/useMapMarkers'
import type { PlaceResult } from '@/composables/usePlaceSearch'
import { useEditorPanel } from '@/stores/editorPanel'
import { useMapLayers } from '@/stores/mapLayers'
import { useMarkerPlacementStore } from '@/stores/markerPlacement'
import { usePanel } from '@/stores/panel'
import { formatLonLat } from '@/utils/map/markers'
import IPhPlus from '~icons/ph/plus'

const { layers, selectLayer, removeLayerAt, setLayerPropAt } = useMapLayers()
const { markerRows, selectedIndex } = useListedLayers()
const { hasProjection } = useMapBasemap()
const { canPlace, addPlace } = useMapMarkers()
const { startPlacing } = useMarkerPlacementStore()
const { selectTab } = useEditorPanel()
const { mode: panelMode } = usePanel()

const sectionRef = useTemplateRef<HTMLElement>('sectionRef')
const isSearching = shallowRef(false)

const rows = computed(() => markerRows.value.map(({ index, isVisible }) => {
  const { target, props } = layers.value[index]
  return { index, isVisible, name: target || 'Marker', styleName: String(props.style ?? '') }
}))

/** Without a row at this position, the focus goes to the last one, or to the button that adds one. */
async function focusRow(position: number) {
  await nextTick()
  const selects = sectionRef.value?.querySelectorAll<HTMLElement>('.map-layer-row__select') ?? []
  const addButton = sectionRef.value?.querySelector<HTMLElement>('.map-markers-section__add')
  const target = selects[position] ?? [...selects].at(-1) ?? addButton
  target?.focus()
}

function pick({ label, lonLat }: PlaceResult) {
  const at = formatLonLat(lonLat)
  addPlace(label, at)
  isSearching.value = false
  focusRow(rows.value.length - 1)
}

/** The search closes with its button, so "Add marker" is what gets the focus back from the map. */
function placeOnMap() {
  sectionRef.value?.querySelector<HTMLElement>('.map-markers-section__add')?.focus()
  isSearching.value = false
  startPlacing()
  if (panelMode.value === 'drawer') {
    selectTab('')
  }
}

function remove(index: number) {
  const position = rows.value.findIndex(row => row.index === index)
  removeLayerAt(index)
  focusRow(position)
}

function setVisible(index: number, isVisible: boolean) {
  setLayerPropAt(index, 'visible', isVisible ? undefined : 'false')
}
</script>

<template>
  <div
    ref="sectionRef"
    class="map-markers-section d-flex flex-column gap-2"
  >
    <h3 class="map-markers-section__title">
      Markers
    </h3>
    <ul
      v-if="rows.length"
      class="map-markers-section__rows list-unstyled mb-0"
    >
      <MapMarkerRow
        v-for="{ index, name, styleName, isVisible } in rows"
        :key="index"
        :name="name"
        :style-name="styleName"
        :visible="isVisible"
        :active="index === selectedIndex"
        @select="selectLayer(index)"
        @update:visible="(value) => setVisible(index, value)"
        @remove="remove(index)"
      />
    </ul>
    <ButtonIcon
      class="map-markers-section__add align-self-start"
      :icon-left="IPhPlus"
      label="Add marker"
      :aria-expanded="isSearching"
      :disabled="!hasProjection"
      variant="outline-secondary"
      size="sm"
      @click="isSearching = !isSearching"
    />
    <p
      v-if="!hasProjection"
      class="map-markers-section__hint mb-0 text-body-secondary"
    >
      Markers need a geographic basemap.
    </p>
    <MapPlaceSearch
      v-else-if="isSearching"
      :can-place="canPlace"
      @pick="pick"
      @place="placeOnMap"
    />
  </div>
</template>

<style scoped lang="scss">
.map-markers-section {
  &__title {
    margin: 0.5rem 0 0;
    font-size: var(--bs-font-size-sm);
    font-weight: 600;
  }
}
</style>
