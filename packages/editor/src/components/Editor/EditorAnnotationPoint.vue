<template>
  <div class="d-flex flex-column gap-2">
    <BFormGroup label="Text">
      <BFormTextarea
        ref="textRef"
        :model-value="annotation.text"
        placeholder="Annotation text"
        rows="2"
        @update:model-value="(v) => update('text', v)"
      />
    </BFormGroup>

    <BFormGroup label="Target">
      <MapAnnotationTarget
        v-if="isMap"
        :model-value="annotation.target"
        :labels="labels"
        @update:model-value="(v) => update('target', v)"
      />
      <BFormSelect
        v-else
        :model-value="annotation.target"
        :options="targetOptions"
        @update:model-value="(v) => update('target', v)"
      />
    </BFormGroup>

    <FormControlColorInput
      id="ann-point-text-color"
      :model-value="annotation.textColor ?? '#000000'"
      label="Text color"
      @update:model-value="(v: string) => update('textColor', v)"
    />

    <FormControlCheckbox
      :model-value="annotation.textOutline ?? true"
      label="Text outline"
      @update:model-value="(v: boolean) => update('textOutline', v)"
    />

    <FormControlUnitsInput
      id="ann-point-max-width"
      :model-value="formatMaxWidth(annotation.maxWidth)"
      label="Max width"
      min="0"
      :max="String(chartWidth ?? 600)"
      :units="['px', '%']"
      @update:model-value="(v: string) => update('maxWidth', v)"
    />

    <FormControlCheckbox
      :model-value="isLineShown"
      label="Show line"
      @update:model-value="(v: boolean) => update('showLine', v)"
    >
      <template
        v-if="isLineShown"
        #section
      >
        <div class="d-flex flex-column gap-2 mt-2">
          <FormControlButtonGroup
            :model-value="annotation.lineStyle ?? 'direct'"
            label="Line style"
            block
            @update:model-value="(v: string) => update('lineStyle', v)"
          >
            <FormControlButtonGroupEntry
              value="direct"
              text="Direct"
              :icon-left="IFluentLine"
            />
            <FormControlButtonGroupEntry
              value="curve-left"
              text="Curve left"
              :icon-left="IFluentCurveLeft"
            />
            <FormControlButtonGroupEntry
              value="curve-right"
              text="Curve right"
              :icon-left="IFluentCurveRight"
            />
            <FormControlButtonGroupEntry
              value="elbow"
              text="Elbow"
              :icon-left="IFluentElbow"
            />
          </FormControlButtonGroup>

          <BFormGroup label="Line weight">
            <BFormInput
              :model-value="String(annotation.lineWeight ?? 1)"
              type="number"
              min="1"
              max="10"
              @update:model-value="(v) => update('lineWeight', Number(v))"
            />
          </BFormGroup>

          <FormControlDirectionPicker
            :model-value="annotation.anchorDirection ?? 'N'"
            label="Anchor position"
            @update:model-value="(v) => update('anchorDirection', v)"
          />

          <BFormGroup>
            <BFormCheckbox
              :model-value="annotation.showArrow ?? false"
              switch
              @update:model-value="(v) => update('showArrow', v)"
            >
              Show arrow
            </BFormCheckbox>
          </BFormGroup>

          <BFormGroup label="Line target distance">
            <BFormInput
              :model-value="String(annotation.lineTargetDistance ?? 0)"
              type="number"
              @update:model-value="(v) => update('lineTargetDistance', Number(v))"
            />
          </BFormGroup>
        </div>
      </template>
    </FormControlCheckbox>

    <FormControlCheckbox
      :model-value="annotation.showCircle ?? false"
      label="Show circle"
      @update:model-value="(v: boolean) => update('showCircle', v)"
    >
      <template
        v-if="annotation.showCircle"
        #section
      >
        <div class="d-flex flex-column gap-2 mt-2">
          <BFormGroup label="Circle size">
            <BFormInput
              :model-value="String(annotation.circleSize ?? 4)"
              type="number"
              min="1"
              @update:model-value="(v) => update('circleSize', Number(v))"
            />
          </BFormGroup>

          <BFormGroup label="Circle style">
            <BFormSelect
              :model-value="annotation.circleStyle ?? 'solid'"
              :options="strokeStyleOptions"
              @update:model-value="(v) => update('circleStyle', v)"
            />
          </BFormGroup>
        </div>
      </template>
    </FormControlCheckbox>
  </div>
</template>

<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import type { PointAnnotationConfig } from '@blueprint-chart/lib'
import { FormControlColorInput, FormControlUnitsInput, FormControlDirectionPicker, FormControlCheckbox, FormControlButtonGroup, FormControlButtonGroupEntry } from '@blueprint-chart/ui'
import IFluentLine from '~icons/fluent/line-horizontal-1-20-filled'
import IFluentCurveLeft from '~icons/fluent/arrow-hook-up-left-20-filled'
import IFluentCurveRight from '~icons/fluent/arrow-hook-up-right-20-filled'
import IFluentElbow from '~icons/fluent/arrow-turn-right-down-20-filled'

const props = defineProps<{
  labels: string[]
  chartWidth?: number
  isMap?: boolean
}>()

const annotation = defineModel<PointAnnotationConfig>('annotation', { required: true })

const targetOptions = computed(() => {
  const { target } = annotation.value
  const isListed = !target || props.labels.includes(target)
  // Last: the select keeps the position of what is picked, even once this one is gone.
  const targets = isListed ? props.labels : [...props.labels, target]
  return targets.map(value => ({ value, text: value }))
})

/** An arrow needs a line, and so does a text away from its place on a map: the chart draws one unless it is turned off. */
const isLineShown = computed(() => {
  const { text, showLine, showArrow, textOffsetX, textOffsetY } = annotation.value
  const isTextOnTarget = textOffsetX === 0 && textOffsetY === 0
  const isTextLinked = props.isMap && Boolean(text) && !isTextOnTarget
  const isLinked = isTextLinked || showArrow === true
  return showLine ?? isLinked
})

const strokeStyleOptions = [
  { value: 'solid', text: 'Solid' },
  { value: 'dotted', text: 'Dotted' },
  { value: 'dashed', text: 'Dashed' },
]

function formatMaxWidth(v: number | string | undefined): string {
  if (v == null) {
    return '150px'
  }
  if (typeof v === 'number') {
    return `${
      v}px`
  }
  return String(v)
}

function update(key: string, value: unknown) {
  const copy = { ...annotation.value }
  if (value === undefined) {
    delete (copy as Record<string, unknown>)[key]
  }
  else {
    (copy as Record<string, unknown>)[key] = value
  }
  annotation.value = copy as PointAnnotationConfig
}

const textRef = ref<ComponentPublicInstance | null>(null)

onMounted(() => {
  const el = textRef.value?.$el as HTMLTextAreaElement | undefined
  if (el) {
    el.focus()
    el.select()
  }
})
</script>
