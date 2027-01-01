<script setup lang="ts">
import type { Component } from 'vue'
import { SettingsSection } from '@blueprint-chart/ui'
import { useListedLayers } from '@/composables/useListedLayers'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import type { ListedKind } from '@/utils/map/layers'
import IPhFilmStrip from '~icons/ph/film-strip'
import IPhFrameCorners from '~icons/ph/frame-corners'
import IPhGlobe from '~icons/ph/globe'
import IPhMapPinArea from '~icons/ph/map-pin-area'
import IPhStack from '~icons/ph/stack'
import type MapLayerList from './MapLayerList.vue'
import MapInsetSection from './MapInsetSection.vue'
import MapMarkerForm from './MapMarkerForm.vue'
import MapRegionsSection from './MapRegionsSection.vue'
import MapShapeSection from './MapShapeSection.vue'
import MapSymbolsSection from './MapSymbolsSection.vue'

const SETTINGS: Record<ListedKind, Component> = {
  regions: MapRegionsSection,
  symbols: MapSymbolsSection,
  area: MapShapeSection,
  path: MapShapeSection,
  inset: MapInsetSection,
  marker: MapMarkerForm,
}

const { getLayer, turnRegionsIntoSymbols } = useMapLayers()
const { hasRegions } = useMapBasemap()
const { selected } = useListedLayers()
const { activeScene } = useScenes()

const settings = computed(() => selected.value && SETTINGS[selected.value.kind])
// Choosing a key writes it to the regions layer, which a map may not have.
const hasMatching = computed(() => hasRegions.value && getLayer('regions') !== undefined)
const layerListRef = useTemplateRef<InstanceType<typeof MapLayerList>>('layerListRef')

/** The button that was clicked goes away with the regions, so the focus moves to the symbols. */
function switchToSymbols(at?: string) {
  turnRegionsIntoSymbols(at)
  layerListRef.value?.focusSelected()
}
</script>

<template>
  <div class="map-layers-section d-flex flex-column gap-4">
    <SettingsSection
      title="Basemap"
      :icon="IPhGlobe"
    >
      <MapBasemapSection />
    </SettingsSection>
    <SettingsSection
      title="View"
      :icon="IPhFrameCorners"
    >
      <MapViewFields />
    </SettingsSection>
    <SettingsSection
      v-if="activeScene"
      title="Layers in this scene"
      :icon="IPhFilmStrip"
    >
      <MapSceneLayers />
    </SettingsSection>
    <MapMatchSection
      v-if="hasMatching"
      @switch-to-symbols="switchToSymbols"
    />
    <SettingsSection
      title="Layers"
      :icon="IPhStack"
    >
      <MapLayerList ref="layerListRef" />
      <MapMarkersSection />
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
