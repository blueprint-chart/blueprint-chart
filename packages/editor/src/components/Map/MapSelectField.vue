<script setup lang="ts">
const model = defineModel<string | number>({ required: true })

defineProps<{
  id: string
  label: string
  options: (number | { value: string, text: string })[]
}>()
</script>

<template>
  <BFormGroup
    class="map-select-field"
    :label="label"
    :label-for="id"
  >
    <BFormSelect
      :id="id"
      v-model="model"
      :options="options"
    />
  </BFormGroup>
</template>
