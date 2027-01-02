<script setup lang="ts">
const HANDBOOK_URL = 'https://docs.blueprintchart.com/handbook/maps'

defineProps<{ message: string }>()
</script>

<template>
  <div class="map-warning-hint">
    <p class="map-warning-hint__text mb-0">
      {{ message }}
      <a
        class="map-warning-hint__text__link"
        :href="HANDBOOK_URL"
        target="_blank"
        rel="noopener"
      >Read the handbook</a>
    </p>
    <slot />
  </div>
</template>

<style scoped lang="scss">
.map-warning-hint {
  padding: 0.75rem;
  color: var(--bs-warning-text-emphasis);
  background: var(--bs-warning-bg-subtle);
  border-radius: var(--bs-border-radius);

  &__text__link {
    color: inherit;
  }
}
</style>
