<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import { ChartType, findBasemapEntry, geometryName, getChartOptions, loadCatalog } from '@blueprint-chart/lib'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useDistortionWarning, useLoadedBasemap } from '@/composables/useRegionMatch'

const projectionChoices = getChartOptions(ChartType.Map).find(({ key }) => key === 'projection')?.choices ?? []
const PROJECTION_OPTIONS = [
  { value: '', text: 'Automatic' },
  ...projectionChoices.filter(({ value }) => value !== ''),
]

const { basemap, projection, hasProjection, setProjection } = useMapBasemap()
const { status } = useLoadedBasemap()
const distortionWarning = useDistortionWarning()

const isBrowsing = shallowRef(false)
const hostedLabel = shallowRef<string>()

const localLabel = computed(() => {
  const label = findBasemapEntry(basemap.value)?.label
  return geometryName(basemap.value) ?? label ?? basemap.value
})
const licenceNote = computed(() => findBasemapEntry(basemap.value)?.licenceNote)
const label = computed(() => hostedLabel.value ?? localLabel.value)

async function findHostedLabel(id: string): Promise<string | undefined> {
  try {
    const entries = await loadCatalog()
    return entries.find(entry => entry.id === id)?.label
  }
  catch {
    // The code of the country stands in for its name.
    return undefined
  }
}

watch(basemap, async (id) => {
  hostedLabel.value = undefined
  if (!id.startsWith('gb:')) {
    return
  }
  const found = await findHostedLabel(id)
  if (id === basemap.value) {
    hostedLabel.value = found
  }
}, { immediate: true })
</script>

<template>
  <div class="map-basemap-section d-flex flex-column gap-3">
    <div class="map-basemap-section__current d-flex align-items-center justify-content-between gap-2">
      <span class="map-basemap-section__current__name text-break">{{ label }}</span>
      <ButtonIcon
        class="map-basemap-section__current__change"
        label="Change"
        tooltip-label="Change basemap"
        variant="outline-secondary"
        size="sm"
        @click="isBrowsing = true"
      />
    </div>
    <MapBasemapFailure
      v-if="status === 'error'"
      @change="isBrowsing = true"
    />
    <p
      v-if="licenceNote"
      class="map-basemap-section__licence small text-body-secondary mb-0"
    >
      {{ licenceNote }}
    </p>
    <BFormGroup
      v-if="hasProjection"
      class="map-basemap-section__projection"
      label="Projection"
      label-for="map-basemap-projection"
    >
      <BFormSelect
        id="map-basemap-projection"
        :model-value="projection"
        :options="PROJECTION_OPTIONS"
        @update:model-value="(value) => setProjection(String(value))"
      />
    </BFormGroup>
    <MapWarningHint
      v-if="distortionWarning"
      class="map-basemap-section__distortion"
      :message="distortionWarning"
    />
    <MapBasemapBrowser v-model:open="isBrowsing" />
  </div>
</template>
