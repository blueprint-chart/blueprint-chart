<script setup lang="ts">
import { geometryName } from '@blueprint-chart/lib'
import { useBasemapCatalog } from '@/composables/useBasemapCatalog'
import { useMapBasemap } from '@/composables/useMapBasemap'

const open = defineModel<boolean>('open', { required: true })

const { basemap, selectBasemap, addGeometry, removeGeometry, isGeometryDrawn } = useMapBasemap()
const { query, groups, status } = useBasemapCatalog()

const message = computed(() => {
  if (status.value === 'error') {
    return 'The online catalog is unavailable. Core maps and uploads still work.'
  }
  if (status.value === 'loading') {
    return 'Searching the online catalog…'
  }
  return groups.value.length === 0 ? `No map matches "${query.value.trim()}".` : ''
})

const sections = computed(() => groups.value.map(({ title, items }) => {
  const cards = items.map((item) => {
    const geometry = geometryName(item.id)
    const removable = geometry !== undefined && !isGeometryDrawn(geometry)
    return { ...item, selected: item.id === basemap.value, geometry, removable }
  })
  return { title, cards }
}))

function pick(id: string) {
  selectBasemap(id)
  open.value = false
}

function remove(geometry: string | undefined) {
  if (geometry !== undefined) {
    removeGeometry(geometry)
  }
}

watch(open, () => {
  query.value = ''
})
</script>

<template>
  <BModal
    v-model="open"
    title="Choose a basemap"
    size="lg"
    scrollable
    no-footer
    lazy
    unmount-lazy
  >
    <div class="map-basemap-browser">
      <BFormInput
        v-model="query"
        type="search"
        aria-label="Search maps"
        placeholder="Search a country, region or map"
      />
      <MapBasemapUpload @imported="({ name, topojson }) => addGeometry(name, topojson)" />
      <p
        class="map-basemap-browser__message"
        role="status"
      >
        {{ message }}
      </p>
      <section
        v-for="section in sections"
        :key="section.title"
        class="map-basemap-browser__group"
      >
        <h3 class="map-basemap-browser__group__title">
          {{ section.title }}
        </h3>
        <div class="map-basemap-browser__group__cards">
          <MapBasemapCard
            v-for="card in section.cards"
            :key="card.id"
            :label="card.label"
            :hint="card.hint"
            :selected="card.selected"
            :removable="card.removable"
            @select="pick(card.id)"
            @remove="remove(card.geometry)"
          />
        </div>
      </section>
    </div>
  </BModal>
</template>

<style scoped lang="scss">
.map-basemap-browser {
  display: flex;
  flex-direction: column;
  gap: 1rem;

  &__message {
    margin: 0;
    color: var(--bs-secondary-color);

    &:empty {
      display: none;
    }
  }

  &__group {
    &__title {
      margin: 0 0 0.5rem;
      font-size: 1rem;
      font-weight: 600;
    }

    &__cards {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr));
      gap: 0.5rem;
    }
  }
}
</style>
