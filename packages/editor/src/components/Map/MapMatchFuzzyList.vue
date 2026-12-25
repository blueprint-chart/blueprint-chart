<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import type { MatchResult } from '@blueprint-chart/lib'

const { matches, canRename } = defineProps<{
  matches: MatchResult['fuzzy']
  canRename: (label: string) => boolean
}>()

defineEmits<{
  rename: [label: string, value: string]
}>()
</script>

<template>
  <MapMatchList
    class="map-match-fuzzy-list"
    title="Approximate matches to check"
    :items="matches"
  >
    <template #default="{ item }">
      <div class="map-match-fuzzy-list__item">
        <span class="map-match-fuzzy-list__item__match">{{ item.label }} → {{ item.region }}</span>
        <ButtonIcon
          v-if="canRename(item.label)"
          class="map-match-fuzzy-list__item__accept"
          label="Accept"
          :tooltip-label="`Accept: rename ${item.label} to ${item.region}`"
          variant="outline-secondary"
          size="sm"
          @click="$emit('rename', item.label, item.region)"
        />
      </div>
    </template>
  </MapMatchList>
</template>

<style scoped lang="scss">
.map-match-fuzzy-list {
  &__item {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
  }
}
</style>
