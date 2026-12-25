<script setup lang="ts">
import type { RegionSuggestion } from '@blueprint-chart/lib'

const { labels, suggest } = defineProps<{
  labels: string[]
  suggest: (label: string) => RegionSuggestion[]
}>()

defineEmits<{
  rename: [label: string, value: string]
}>()

const items = computed(() => labels.map(label => ({ label })))
</script>

<template>
  <MapMatchList
    class="map-match-unmatched-list"
    title="Not on the map"
    :items="items"
  >
    <template #default="{ item }">
      <MapMatchUnmatchedItem
        :label="item.label"
        :suggestions="suggest(item.label)"
        @pick="(value) => $emit('rename', item.label, value)"
      />
    </template>
  </MapMatchList>
</template>
