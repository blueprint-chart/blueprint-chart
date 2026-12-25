<script setup lang="ts">
import { FormControlButtonGroup, FormControlColorInput, FormControlSliderInput, FormControlTextInput } from '@blueprint-chart/ui'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useLoadedBasemap } from '@/composables/useRegionMatch'
import { useSelectedMapLayer } from '@/composables/useSelectedMapLayer'

const DEFAULT_AREA_OPACITY = 0.4
const DEFAULT_AREA_STROKE_WIDTH = 1
const DEFAULT_PATH_STROKE_WIDTH = 2
const MAX_OPACITY = 1
const MAX_STROKE_WIDTH = 10
const DASH_OPTIONS = [
  { value: 'solid', text: 'Solid' },
  { value: 'dashed', text: 'Dashed' },
  { value: 'dotted', text: 'Dotted' },
]

const { layer, props, textProp, setProp, setNumberProp, setTarget, setGeometry } = useSelectedMapLayer()
const { basemap } = useLoadedBasemap()
const { dropUnusedGeometry } = useMapBasemap()

const isArea = computed(() => layer.value?.kind === 'area')
const geometry = computed(() => textProp('geometry'))
const hasTarget = computed(() => isArea.value && !geometry.value)
const emptyGeometryText = computed(() => isArea.value ? 'None, use a region' : 'Choose a geometry')
const strokeLabel = computed(() => isArea.value ? 'Outline color' : 'Line color')
const strokeWidthLabel = computed(() => isArea.value ? 'Outline width' : 'Line width')

const opacity = computed(() => props.value.opacity ?? DEFAULT_AREA_OPACITY)
const defaultStrokeWidth = computed(() => isArea.value ? DEFAULT_AREA_STROKE_WIDTH : DEFAULT_PATH_STROKE_WIDTH)
const strokeWidth = computed(() => props.value.strokeWidth ?? defaultStrokeWidth.value)
const dash = computed(() => textProp('dash') || 'solid')

const target = computed(() => layer.value?.target ?? '')
const targetOptions = computed(() => {
  const features = basemap.value?.features ?? []
  const names = features.map(({ properties }) => properties.name)
  // The BPC may name the region by its code, or one of another basemap.
  const listed = new Set(target.value ? [...names, target.value] : names)
  const sorted = [...listed].sort((a, b) => a.localeCompare(b))
  const regions = sorted.map(name => ({ value: name, text: name }))
  return [{ value: '', text: 'Choose a region' }, ...regions]
})

function replaceGeometry(name: string) {
  const previous = geometry.value
  setGeometry(name)
  if (previous) {
    dropUnusedGeometry(previous)
  }
}
</script>

<template>
  <div class="map-shape-section d-flex flex-column gap-3">
    <MapSelectField
      v-if="hasTarget"
      id="map-shape-target"
      label="Region"
      :model-value="target"
      :options="targetOptions"
      @update:model-value="(value) => setTarget(String(value) || undefined)"
    />
    <MapGeometryField
      :model-value="geometry"
      :empty-text="emptyGeometryText"
      @update:model-value="replaceGeometry"
    />
    <FormControlTextInput
      id="map-shape-label"
      label="Label"
      :model-value="textProp('label')"
      @update:model-value="(value) => setProp('label', value)"
    />
    <template v-if="isArea">
      <FormControlColorInput
        id="map-shape-fill"
        label="Fill color"
        clearable
        :model-value="textProp('fill')"
        @update:model-value="(value) => setProp('fill', value)"
      />
      <FormControlSliderInput
        id="map-shape-opacity"
        label="Opacity"
        :max="MAX_OPACITY"
        step="0.05"
        :model-value="opacity"
        @update:model-value="(value) => setNumberProp('opacity', value, MAX_OPACITY)"
      />
    </template>
    <FormControlColorInput
      id="map-shape-stroke"
      :label="strokeLabel"
      clearable
      :model-value="textProp('stroke')"
      @update:model-value="(value) => setProp('stroke', value)"
    />
    <FormControlSliderInput
      id="map-shape-stroke-width"
      :label="strokeWidthLabel"
      :max="MAX_STROKE_WIDTH"
      step="0.5"
      suffix="px"
      :model-value="strokeWidth"
      @update:model-value="(value) => setNumberProp('strokeWidth', value, MAX_STROKE_WIDTH)"
    />
    <FormControlButtonGroup
      v-if="!isArea"
      label="Line style"
      :model-value="dash"
      :options="DASH_OPTIONS"
      block
      @update:model-value="(value) => setProp('dash', value)"
    />
  </div>
</template>
