<script setup lang="ts">
import { SettingsSection } from '@blueprint-chart/ui'
import { useRawCountsWarning, useRegionMatch } from '@/composables/useRegionMatch'
import { useMapLayers } from '@/stores/mapLayers'
import { MATCH_KEY_LABELS } from '@/utils/map/matchKeys'
import IPhLinkSimple from '~icons/ph/link-simple'

const HANDBOOK_URL = 'https://docs.blueprintchart.com/handbook/maps'

const { getLayer, setLayerProp } = useMapLayers()
const { status, result, matchedCount, availableKeys, suggestions, canRename, renameRow, leaveOff } = useRegionMatch()
const rawCountsWarning = useRawCountsWarning()

const matchKey = computed(() => String(getLayer('regions')?.props.key ?? ''))
const keyOptions = computed(() => {
  const keys = availableKeys.value.map(key => ({ value: key, text: MATCH_KEY_LABELS[key] }))
  return [{ value: '', text: 'Automatic' }, ...keys]
})

const totalCount = computed(() => result.value?.rows.length ?? 0)
const unmatched = computed(() => result.value?.unmatched ?? [])
const fuzzy = computed(() => result.value?.fuzzy ?? [])
const duplicates = computed(() => result.value?.duplicates.map(label => ({ label })) ?? [])
const isClean = computed(() => fuzzy.value.length === 0 && duplicates.value.length === 0)

function setMatchKey(key: string) {
  setLayerProp('regions', undefined, 'key', key || undefined)
}
</script>

<template>
  <SettingsSection
    class="map-match-section"
    title="Data matching"
    :icon="IPhLinkSimple"
  >
    <template #badge>
      <BBadge
        v-if="unmatched.length"
        class="map-match-section__count"
        variant="warning"
        pill
      >
        {{ unmatched.length }}<span class="visually-hidden"> not matched</span>
      </BBadge>
    </template>
    <div class="map-match-section__body d-flex flex-column gap-3">
      <MapMatchSummary
        :status="status"
        :matched="matchedCount"
        :total="totalCount"
        :match-key="result?.key"
        :is-clean="isClean"
      />
      <BFormGroup
        v-if="status === 'ready'"
        class="map-match-section__body__key"
        label="Match by"
        label-for="map-match-key"
      >
        <BFormSelect
          id="map-match-key"
          :model-value="matchKey"
          :options="keyOptions"
          @update:model-value="(value) => setMatchKey(String(value))"
        />
      </BFormGroup>
      <MapMatchUnmatchedList
        v-if="unmatched.length"
        :labels="unmatched"
        :suggest="suggestions"
        @rename="renameRow"
        @leave-off="leaveOff"
      />
      <MapMatchFuzzyList
        v-if="fuzzy.length"
        :matches="fuzzy"
        :can-rename="canRename"
        @rename="renameRow"
      />
      <MapMatchList
        v-if="duplicates.length"
        v-slot="{ item }"
        class="map-match-duplicate-list"
        title="Hidden: same region as another row"
        :items="duplicates"
      >
        {{ item.label }}
      </MapMatchList>
      <p
        v-if="rawCountsWarning"
        class="map-match-section__body__hint"
      >
        {{ rawCountsWarning }}
        <a
          class="map-match-section__body__hint__link"
          :href="HANDBOOK_URL"
          target="_blank"
          rel="noopener"
        >Read the handbook</a>
      </p>
    </div>
  </SettingsSection>
</template>

<style scoped lang="scss">
.map-match-section {
  &__body {
    &__hint {
      padding: 0.75rem;
      margin: 0;
      color: var(--bs-warning-text-emphasis);
      background: var(--bs-warning-bg-subtle);
      border-radius: var(--bs-border-radius);

      &__link {
        color: inherit;
      }
    }
  }
}
</style>
