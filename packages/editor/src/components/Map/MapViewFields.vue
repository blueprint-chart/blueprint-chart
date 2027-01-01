<script setup lang="ts">
import { ButtonIcon, FormControlCheckbox, FormControlSliderInput, FormControlTextInput } from '@blueprint-chart/ui'
import { parseInRange, parseLonLat, ZOOM_RANGE } from '@blueprint-chart/lib'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapView } from '@/composables/useMapView'
import { useMapViewOptions } from '@/composables/useMapViewOptions'
import { usePreviewContainer } from '@/stores/previewContainer'
import { useScenes } from '@/stores/scenes'
import { isNumberText, toNumberProp } from '@/utils/map/layers'

const MAX_TILT = 60
const [MIN_ZOOM, MAX_ZOOM] = ZOOM_RANGE

const { center, zoom, tilt, isZoomedToData, setView, setCenter, setZoom } = useMapViewOptions()
const { hasMovableView } = useMapBasemap()
const { activeIndex } = useScenes()
const { containerRef } = usePreviewContainer()
const { clearView } = useMapView(containerRef)

/** The texts being typed, which the map only takes once they are complete. */
const centerDraft = shallowRef<string>()
const zoomDraft = shallowRef<string>()

const centerText = computed(() => centerDraft.value ?? center.value)
const zoomText = computed(() => zoomDraft.value ?? zoom.value)

const isFramed = computed(() => center.value !== '' || zoom.value !== '')
const showsData = computed(() => isZoomedToData.value && !isFramed.value)
const centerError = computed(() => {
  const isValid = !centerText.value || parseLonLat(centerText.value)
  return isValid ? undefined : 'Enter a longitude and a latitude, such as 2.35,48.85.'
})
const zoomError = computed(() => {
  const isValid = !zoomText.value || parseInRange(zoomText.value, ZOOM_RANGE) !== undefined
  return isValid ? undefined : `Enter a number from ${MIN_ZOOM} to ${MAX_ZOOM}.`
})

function dropDrafts() {
  centerDraft.value = undefined
  zoomDraft.value = undefined
}

watch([center, zoom, activeIndex], dropDrafts)

function saveCenter() {
  if (centerDraft.value !== undefined && !centerError.value) {
    setCenter(centerDraft.value.trim())
    centerDraft.value = undefined
  }
}

function saveZoom() {
  if (zoomDraft.value !== undefined && !zoomError.value) {
    setZoom(zoomDraft.value.trim())
    zoomDraft.value = undefined
  }
}

function setTilt(value: string | number) {
  if (isNumberText(value)) {
    const degrees = toNumberProp(value, MAX_TILT)
    setView({ tilt: String(degrees) })
  }
}

function clear() {
  dropDrafts()
  clearView()
}

/** A center or a zoom would win over the data. */
function zoomToData(isOn: boolean) {
  if (isOn) {
    clear()
  }
  setView({ crop: isOn ? 'data' : 'basemap' })
}
</script>

<template>
  <div class="map-view-fields d-flex flex-column gap-3">
    <template v-if="hasMovableView">
      <FormControlCheckbox
        label="Zoom to data"
        :model-value="showsData"
        @update:model-value="zoomToData"
      />
      <FormControlTextInput
        id="map-view-center"
        label="Center"
        placeholder="Automatic"
        :model-value="centerText"
        :error="centerError"
        @update:model-value="(value) => centerDraft = value"
        @change="saveCenter"
      />
      <FormControlTextInput
        id="map-view-zoom"
        label="Zoom"
        placeholder="Automatic"
        :model-value="zoomText"
        :error="zoomError"
        @update:model-value="(value) => zoomDraft = value"
        @change="saveZoom"
      />
      <ButtonIcon
        v-if="isFramed"
        class="map-view-fields__clear align-self-start"
        label="Fit automatically"
        variant="outline-secondary"
        size="sm"
        @click="clear"
      />
    </template>
    <p
      v-else
      class="map-view-fields__hint mb-0 text-body-secondary"
    >
      This map always shows its whole area.
    </p>
    <FormControlSliderInput
      id="map-view-tilt"
      label="Tilt"
      :max="MAX_TILT"
      suffix="°"
      :model-value="tilt"
      @update:model-value="setTilt"
    />
  </div>
</template>
