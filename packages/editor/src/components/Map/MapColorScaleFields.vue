<script setup lang="ts">
import { FormControlCheckbox, FormControlPalette, FormControlTextInput } from '@blueprint-chart/ui'
import { LAYER_KEYS, listPalettes } from '@blueprint-chart/lib'
import { useScenes, type SceneOverride } from '@/stores/scenes'
import { withProp } from '@/utils/map/layers'
import { numberError, numberListError } from '@/utils/map/numberText'

const DEFAULT_STEPS = 'quantile'
const DEFAULT_CLASSES = 5

const SCALE_OPTIONS = [
  { value: '', text: 'Auto' },
  { value: 'sequential', text: 'Sequential' },
  { value: 'diverging', text: 'Diverging' },
  { value: 'categorical', text: 'Categorical' },
]
const STEPS_OPTIONS = [
  { value: 'continuous', text: 'Continuous' },
  { value: 'quantize', text: 'Equal intervals' },
  { value: 'quantile', text: 'Quantiles' },
  { value: 'natural', text: 'Natural breaks' },
  { value: 'custom', text: 'Custom' },
]
const CLASSES_OPTIONS = [2, 3, 4, 5, 6, 7, 8, 9]
const PALETTE_OPTIONS = [
  { value: '', label: 'Chart colors', colors: [] },
  ...listPalettes().map(({ name, label, colors }) => ({ value: name, label, colors: [...colors] })),
]

/** The props of the layer, of which only the color scale is edited here. */
const model = defineModel<Record<string, string | number>>({ required: true })

const { kind, isText = false } = defineProps<{
  kind: 'regions' | 'symbols'
  /** Whether the colored column holds text, whose scale is always categorical. */
  isText?: boolean
}>()

const { scenes } = useScenes()

const scale = computed(() => textProp('scale'))
const steps = computed(() => textProp('steps') || DEFAULT_STEPS)
const classes = computed(() => model.value.classes ?? DEFAULT_CLASSES)
const isCategorical = computed(() => isText || scale.value === 'categorical')
const hasClasses = computed(() => !isCategorical.value && !['continuous', 'custom'].includes(steps.value))
const hasBreaks = computed(() => !isCategorical.value && steps.value === 'custom')
const hasMidpoint = computed(() => !isText && scale.value === 'diverging' && LAYER_KEYS[kind].has('midpoint'))
const midpointError = computed(() => numberError(textProp('midpoint')))
const breaksError = computed(() => numberListError(textProp('breaks')))
const isShared = computed(() => textProp('sharedScale') === 'true')
const canShare = computed(() => LAYER_KEYS[kind].has('sharedScale') && scenes.value.some(changesValues))
const hasSharing = computed(() => isShared.value || canShare.value)

function changesValues({ data, transforms = [], layers = [] }: SceneOverride): boolean {
  const hasOwnColumn = layers.some(layer => layer.kind === kind && layer.props.value !== undefined)
  return data !== undefined || transforms.length > 0 || hasOwnColumn
}

function textProp(key: string): string {
  return String(model.value[key] ?? '')
}

function setProp(key: string, value: string | number) {
  model.value = withProp(model.value, key, value)
}
</script>

<template>
  <div class="map-color-scale-fields d-flex flex-column gap-3">
    <MapSelectField
      v-if="!isText"
      :id="`map-${kind}-scale`"
      label="Scale"
      :model-value="scale"
      :options="SCALE_OPTIONS"
      @update:model-value="(value) => setProp('scale', value)"
    />
    <FormControlTextInput
      v-if="hasMidpoint"
      :id="`map-${kind}-midpoint`"
      label="Midpoint"
      placeholder="auto"
      :error="midpointError"
      :model-value="textProp('midpoint')"
      @update:model-value="(value) => setProp('midpoint', value)"
    />
    <MapSelectField
      v-if="!isCategorical"
      :id="`map-${kind}-steps`"
      label="Steps"
      :model-value="steps"
      :options="STEPS_OPTIONS"
      @update:model-value="(value) => setProp('steps', value)"
    />
    <MapSelectField
      v-if="hasClasses"
      :id="`map-${kind}-classes`"
      label="Classes"
      :model-value="classes"
      :options="CLASSES_OPTIONS"
      @update:model-value="(value) => setProp('classes', value)"
    />
    <FormControlTextInput
      v-if="hasBreaks"
      :id="`map-${kind}-breaks`"
      label="Custom breaks"
      placeholder="10, 20, 50"
      :error="breaksError"
      :model-value="textProp('breaks')"
      @update:model-value="(value) => setProp('breaks', value)"
    />
    <FormControlCheckbox
      v-if="hasSharing"
      label="Same colors in every scene"
      description="Otherwise each scene sets its own limits, and one color can stand for different values."
      :model-value="isShared"
      @update:model-value="(isOn) => setProp('sharedScale', isOn ? 'true' : '')"
    />
    <FormControlPalette
      :id="`map-${kind}-palette`"
      label="Palette"
      :model-value="textProp('palette')"
      :palettes="PALETTE_OPTIONS"
      @update:model-value="(value) => setProp('palette', value)"
    />
  </div>
</template>
