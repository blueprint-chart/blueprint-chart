<script setup lang="ts">
import type { Component } from 'vue'
import { SettingsSection } from '@blueprint-chart/ui'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapLayers } from '@/stores/mapLayers'
import { listLayers } from '@/utils/map/layers'
import IPhGlobe from '~icons/ph/globe'
import IPhMapPinArea from '~icons/ph/map-pin-area'
import IPhStack from '~icons/ph/stack'
import MapInsetSection from './MapInsetSection.vue'
import MapRegionsSection from './MapRegionsSection.vue'
import MapShapeSection from './MapShapeSection.vue'
import MapSymbolsSection from './MapSymbolsSection.vue'

const SETTINGS: Record<string, Component> = {
  regions: MapRegionsSection,
  symbols: MapSymbolsSection,
  area: MapShapeSection,
  path: MapShapeSection,
  inset: MapInsetSection,
}

const { layers, selectedIndex, getLayer } = useMapLayers()
const { hasRegions } = useMapBasemap()

const rows = computed(() => {
  const listed = listLayers(layers.value)
  return hasRegions.value ? listed : listed.filter(({ kind }) => kind !== 'regions')
})
const selected = computed(() => rows.value.find(({ index }) => index === selectedIndex.value))
const settings = computed(() => selected.value && SETTINGS[selected.value.kind])
// Choosing a key writes it to the regions layer, which a map may not have.
const hasMatching = computed(() => hasRegions.value && getLayer('regions') !== undefined)
</script>

<template>
  <div class="map-layers-section d-flex flex-column gap-4">
    <SettingsSection
      title="Basemap"
      :icon="IPhGlobe"
    >
      <MapBasemapSection />
    </SettingsSection>
    <MapMatchSection v-if="hasMatching" />
    <SettingsSection
      title="Layers"
      :icon="IPhStack"
    >
      <MapLayerList :rows="rows" />
    </SettingsSection>
    <SettingsSection
      v-if="selected"
      :title="selected.label"
      :icon="selected.icon"
    >
      <component
        :is="settings"
        v-if="settings"
        :key="selected.index"
      />
      <p
        v-else
        class="map-layers-section__hint mb-0 text-body-secondary"
      >
        Edit this layer in the BPC view.
      </p>
    </SettingsSection>
    <SettingsSection
      title="Background map"
      :icon="IPhMapPinArea"
    >
      <MapLocatorSection />
    </SettingsSection>
  </div>
</template>
