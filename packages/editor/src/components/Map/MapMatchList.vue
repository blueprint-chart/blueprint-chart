<script setup lang="ts" generic="T extends { label: string }">
import { ButtonIcon } from '@blueprint-chart/ui'

const { title, items } = defineProps<{
  title: string
  items: T[]
}>()

const MAX_LISTED = 10

const showsAll = shallowRef(false)

const uniqueItems = computed(() => {
  const byLabel = new Map(items.map(item => [item.label, item]))
  return [...byLabel.values()]
})
const listedItems = computed(() => showsAll.value ? uniqueItems.value : uniqueItems.value.slice(0, MAX_LISTED))
const hasMore = computed(() => listedItems.value.length < uniqueItems.value.length)
const moreLabel = computed(() => `Show all ${uniqueItems.value.length}`)
</script>

<template>
  <div class="map-match-list">
    <h6 class="map-match-list__title">
      {{ title }}
    </h6>
    <ul class="map-match-list__items">
      <li
        v-for="item in listedItems"
        :key="item.label"
        class="map-match-list__items__item"
      >
        <slot :item="item" />
      </li>
    </ul>
    <ButtonIcon
      v-if="hasMore"
      class="map-match-list__more"
      :label="moreLabel"
      variant="link"
      size="sm"
      @click="showsAll = true"
    />
  </div>
</template>

<style scoped lang="scss">
.map-match-list {
  &__title {
    margin: 0 0 0.5rem;
    font-size: var(--bs-font-size-sm);
    font-weight: 600;
  }

  &__items {
    padding: 0;
    margin: 0;
    list-style: none;

    &__item {
      padding: 0.5rem 0;
      overflow-wrap: anywhere;
      border-top: 1px solid var(--bs-border-color);
    }
  }
}
</style>
