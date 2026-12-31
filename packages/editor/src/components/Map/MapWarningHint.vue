<script setup lang="ts">
const HANDBOOK_URL = 'https://docs.blueprintchart.com/handbook/maps'

defineProps<{ message: string }>()
</script>

<template>
  <p class="map-warning-hint">
    {{ message }}
    <a
      class="map-warning-hint__link"
      :href="HANDBOOK_URL"
      target="_blank"
      rel="noopener"
    >Read the handbook</a>
  </p>
</template>

<style scoped lang="scss">
.map-warning-hint {
  padding: 0.75rem;
  margin: 0;
  color: var(--bs-warning-text-emphasis);
  background: var(--bs-warning-bg-subtle);
  border-radius: var(--bs-border-radius);

  &__link {
    color: inherit;
  }
}
</style>
