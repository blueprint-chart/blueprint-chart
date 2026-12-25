<script setup lang="ts">
import { FormControlButtonGroup, FormControlSliderInput } from '@blueprint-chart/ui'
import { useMapColumns } from '@/composables/useMapColumns'
import { useSelectedMapLayer } from '@/composables/useSelectedMapLayer'
import IPhArrowUp from '~icons/ph/arrow-up'
import IPhCaretUp from '~icons/ph/caret-up'
import IPhCircle from '~icons/ph/circle'
import IPhDiamond from '~icons/ph/diamond'
import IPhSquare from '~icons/ph/square'
import IPhTriangle from '~icons/ph/triangle'

const DEFAULT_MAX_SIZE = 30
const DEFAULT_OPACITY = 0.75
const MIN_SIZE = 2
const MAX_SIZE = 100
const MAX_OPACITY = 1
const MAX_CLUSTER = 100
const SHAPE_OPTIONS = [
  { value: 'circle', text: 'Circle', description: 'Circle', iconLeft: IPhCircle },
  { value: 'square', text: 'Square', description: 'Square', iconLeft: IPhSquare },
  { value: 'triangle', text: 'Triangle', description: 'Triangle', iconLeft: IPhTriangle },
  { value: 'diamond', text: 'Diamond', description: 'Diamond', iconLeft: IPhDiamond },
  { value: 'spike', text: 'Spike', description: 'Spike', iconLeft: IPhCaretUp },
  { value: 'arrow', text: 'Arrow', description: 'Arrow', iconLeft: IPhArrowUp },
]

const { props, textProp, setProp, setNumberProp } = useSelectedMapLayer()
const { columnOptions } = useMapColumns()

const shape = computed(() => textProp('shape') || 'circle')
const angleOptions = computed(() => columnOptions('No rotation'))
const maxSize = computed(() => props.value.maxSize ?? DEFAULT_MAX_SIZE)
const opacity = computed(() => props.value.opacity ?? DEFAULT_OPACITY)
const cluster = computed(() => props.value.cluster ?? 0)
</script>

<template>
  <div class="map-symbols-shape d-flex flex-column gap-3">
    <FormControlButtonGroup
      label="Shape"
      :model-value="shape"
      :options="SHAPE_OPTIONS"
      block
      @update:model-value="(value) => setProp('shape', value)"
    />
    <MapSelectField
      v-if="shape === 'arrow'"
      id="map-symbols-angle"
      label="Angle column"
      :model-value="textProp('angle')"
      :options="angleOptions"
      @update:model-value="(value) => setProp('angle', value)"
    />
    <div class="map-symbols-shape__size">
      <FormControlSliderInput
        id="map-symbols-max-size"
        label="Largest symbol"
        :min="MIN_SIZE"
        :max="MAX_SIZE"
        suffix="px"
        :model-value="maxSize"
        @update:model-value="(value) => setNumberProp('maxSize', value, MAX_SIZE, MIN_SIZE)"
      />
      <p class="map-symbols-shape__size__hint form-text mb-0">
        A symbol takes at most a quarter of the shortest side of the chart.
      </p>
    </div>
    <FormControlSliderInput
      id="map-symbols-opacity"
      label="Opacity"
      :max="MAX_OPACITY"
      step="0.05"
      :model-value="opacity"
      @update:model-value="(value) => setNumberProp('opacity', value, MAX_OPACITY)"
    />
    <FormControlSliderInput
      id="map-symbols-cluster"
      label="Merge symbols closer than"
      :max="MAX_CLUSTER"
      suffix="px"
      :model-value="cluster"
      @update:model-value="(value) => setNumberProp('cluster', value, MAX_CLUSTER)"
    />
  </div>
</template>
