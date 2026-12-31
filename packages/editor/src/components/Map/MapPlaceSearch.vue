<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import { usePlaceSearch, type PlaceResult } from '@/composables/usePlaceSearch'
import IPhCrosshair from '~icons/ph/crosshair'

const { searchOnly } = defineProps<{
  canPlace?: boolean
  /** For what the map cannot be clicked for. */
  searchOnly?: boolean
}>()

defineEmits<{
  pick: [place: PlaceResult]
  place: []
}>()

const { query, results, status } = usePlaceSearch()

const places = computed(() => results.value.map((place, index) => ({ key: index, place })))
const errorMessage = computed(() => {
  const otherWay = searchOnly ? 'Type' : 'Click the map or type'
  return `Place search is unavailable. ${otherWay} coordinates instead.`
})
const message = computed(() => {
  switch (status.value) {
    case 'loading': return 'Searching…'
    case 'empty': return `No place matches "${query.value.trim()}".`
    case 'invalid': return 'These coordinates are not valid. Type the latitude first, as in 48.85, 2.35.'
    case 'error': return errorMessage.value
    default: return ''
  }
})
</script>

<template>
  <div class="map-place-search d-flex flex-column gap-2">
    <BFormInput
      v-model="query"
      type="search"
      size="sm"
      aria-label="Search a place"
      placeholder="Paris or 48.85, 2.35"
      autofocus
    />
    <ul
      v-if="places.length"
      class="map-place-search__results list-unstyled mb-0"
    >
      <li
        v-for="{ key, place } in places"
        :key="key"
        class="map-place-search__results__item"
      >
        <button
          type="button"
          class="map-place-search__results__item__place"
          @click="$emit('pick', place)"
        >
          <span class="map-place-search__results__item__place__label">{{ place.label }}</span>
          <small class="map-place-search__results__item__place__detail">{{ ` ${place.detail}` }}</small>
        </button>
      </li>
    </ul>
    <p
      class="map-place-search__message"
      role="status"
    >
      {{ message }}
    </p>
    <ButtonIcon
      v-if="!searchOnly"
      class="map-place-search__place align-self-start"
      :icon-left="IPhCrosshair"
      label="Place on map"
      variant="outline-secondary"
      size="sm"
      :disabled="!canPlace"
      @click="$emit('place')"
    />
    <p
      v-if="!searchOnly && !canPlace"
      class="map-place-search__hint mb-0 text-body-secondary"
    >
      The map is empty. Search a place or type coordinates instead.
    </p>
  </div>
</template>

<style scoped lang="scss">
.map-place-search {
  &__results {
    &__item {
      &__place {
        width: 100%;
        padding: 0.375rem 0.5rem;
        color: var(--bs-body-color);
        text-align: start;
        background: transparent;
        border: 0;
        border-radius: var(--bs-border-radius);

        &:hover {
          background: var(--bs-secondary-bg);
        }

        &__label {
          font-weight: 500;
        }

        &__detail {
          color: var(--bs-secondary-color);
        }
      }
    }
  }

  &__message {
    margin: 0;
    color: var(--bs-secondary-color);

    &:empty {
      display: none;
    }
  }
}
</style>
