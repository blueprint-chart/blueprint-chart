<script setup lang="ts">
import { FormControlDirectionPicker } from '@blueprint-chart/ui'

const POSITIONS = {
  NW: 'top-left',
  N: 'top',
  NE: 'top-right',
  W: 'left',
  E: 'right',
  SW: 'bottom-left',
  S: 'bottom',
  SE: 'bottom-right',
}

type Direction = keyof typeof POSITIONS

const CORNERS: Direction[] = ['NW', 'NE', 'SW', 'SE']
const EVERY_SIDE = Object.keys(POSITIONS) as Direction[]

const model = defineModel<string>({ required: true })

const { cornersOnly = false } = defineProps<{
  label: string
  cornersOnly?: boolean
}>()

const directions = computed(() => cornersOnly ? CORNERS : EVERY_SIDE)
const direction = computed({
  get: () => EVERY_SIDE.find(name => POSITIONS[name] === model.value) ?? 'center',
  set: (name) => {
    model.value = POSITIONS[name as Direction]
  },
})
</script>

<template>
  <FormControlDirectionPicker
    v-model="direction"
    class="map-position-picker"
    :label="label"
    :only="directions"
  />
</template>
