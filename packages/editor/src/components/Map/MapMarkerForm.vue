<script setup lang="ts">
import { FormControlButtonGroup, FormControlColorInput, FormControlSliderInput, FormControlTextInput } from '@blueprint-chart/ui'
import { useListedLayers } from '@/composables/useListedLayers'
import { useMapMarkers } from '@/composables/useMapMarkers'
import { useSelectedMapLayer } from '@/composables/useSelectedMapLayer'
import { DEFAULT_MARKER_STYLE, MARKER_STYLE_OPTIONS } from '@/utils/map/markerStyles'

const AUTO = 'auto'
const DEFAULT_ICON = 'map-pin'
const DEFAULT_SIZE = 6
const MIN_SIZE = 2
const MAX_SIZE = 30
const POSITION_OPTIONS = [
  { value: AUTO, text: 'Automatic' },
  { value: 'N', text: 'Top' },
  { value: 'NE', text: 'Top right' },
  { value: 'E', text: 'Right' },
  { value: 'SE', text: 'Bottom right' },
  { value: 'S', text: 'Bottom' },
  { value: 'SW', text: 'Bottom left' },
  { value: 'W', text: 'Left' },
  { value: 'NW', text: 'Top left' },
]
const CALLOUT_OPTIONS = [
  { value: AUTO, text: 'Automatic' },
  { value: 'true', text: 'Always' },
  { value: 'false', text: 'Never' },
]

const { layer, props, textProp, setProp, setNumberProp } = useSelectedMapLayer()
const { selectedIndex } = useListedLayers()
const { nameError, renameMarker } = useMapMarkers()

/** The name being typed, which the marker only takes once it is complete. */
const draft = shallowRef<string>()
const name = computed(() => draft.value ?? layer.value?.target ?? '')
const error = computed(() => draft.value === undefined ? undefined : nameError(selectedIndex.value, draft.value))

const style = computed(() => textProp('style') || DEFAULT_MARKER_STYLE)
const icon = computed(() => textProp('icon') || DEFAULT_ICON)
const size = computed(() => props.value.size ?? DEFAULT_SIZE)
const labelPosition = computed(() => textProp('labelPosition') || AUTO)
const callout = computed(() => textProp('callout') || AUTO)

watch(() => layer.value?.target, () => {
  draft.value = undefined
})

function rename() {
  if (draft.value !== undefined && !error.value) {
    renameMarker(selectedIndex.value, draft.value)
    draft.value = undefined
  }
}

function setUnlessAuto(key: string, value: string | number) {
  setProp(key, value === AUTO ? undefined : value)
}
</script>

<template>
  <div class="map-marker-form d-flex flex-column gap-3">
    <FormControlTextInput
      id="map-marker-name"
      label="Name"
      :model-value="name"
      :error="error"
      @update:model-value="(value) => draft = value"
      @change="rename"
    />
    <MapMarkerPosition />
    <FormControlButtonGroup
      label="Style"
      :model-value="style"
      :options="MARKER_STYLE_OPTIONS"
      block
      @update:model-value="(value) => setProp('style', value)"
    />
    <MapIconPicker
      v-if="style === 'icon'"
      :model-value="icon"
      @update:model-value="(value) => setProp('icon', value)"
    />
    <FormControlColorInput
      id="map-marker-color"
      label="Color"
      clearable
      :model-value="textProp('color')"
      @update:model-value="(value) => setProp('color', value)"
    />
    <FormControlSliderInput
      id="map-marker-size"
      label="Size"
      :min="MIN_SIZE"
      :max="MAX_SIZE"
      suffix="px"
      :model-value="size"
      @update:model-value="(value) => setNumberProp('size', value, MAX_SIZE, MIN_SIZE)"
    />
    <MapSelectField
      id="map-marker-label-position"
      label="Label position"
      :model-value="labelPosition"
      :options="POSITION_OPTIONS"
      @update:model-value="(value) => setUnlessAuto('labelPosition', value)"
    />
    <MapSelectField
      id="map-marker-callout"
      label="Callout line"
      :model-value="callout"
      :options="CALLOUT_OPTIONS"
      @update:model-value="(value) => setUnlessAuto('callout', value)"
    />
  </div>
</template>
