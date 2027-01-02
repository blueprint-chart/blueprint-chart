import { CORE_BASEMAPS, findBasemapEntry, loadCatalog, searchCatalog } from '@blueprint-chart/lib'
import type { BasemapEntry, CatalogEntry, LayerConfig } from '@blueprint-chart/lib'
import { geometryBasemap, NO_BASEMAP, useMapBasemap } from '@/composables/useMapBasemap'
import { useMapLayers } from '@/stores/mapLayers'
import { hasAreas } from '@/utils/map/geometryFile'

export interface BasemapItem {
  id: string
  label: string
  hint?: string
}

export interface BasemapGroup {
  title: string
  items: BasemapItem[]
}

const SEARCH_DELAY_MS = 200
const LEVEL_HINTS: Record<CatalogEntry['level'], string> = {
  0: 'Country outline',
  1: 'Largest subdivisions',
  2: 'Smaller subdivisions',
}

const toItem = ({ id, label, licenceNote }: BasemapEntry): BasemapItem => ({ id, label, hint: licenceNote })
const NO_BASEMAP_ENTRY = findBasemapEntry(NO_BASEMAP)!
const GEOGRAPHIC_BASEMAPS = CORE_BASEMAPS.filter(({ planar }) => !planar)
const CORE_ITEMS = [NO_BASEMAP_ENTRY, ...GEOGRAPHIC_BASEMAPS].map(toItem)
const CARTOGRAM_ITEMS = CORE_BASEMAPS.filter(({ planar }) => planar).map(toItem)

function searchItems(items: BasemapItem[], query: string): BasemapItem[] {
  if (!query) {
    return items
  }
  const entries = items.map(({ id, label }): CatalogEntry => ({ id, label, country: label, iso3: '', level: 0 }))
  const found = searchCatalog(entries, query, entries.length)
  const itemsById = new Map(items.map(item => [item.id, item]))
  return found.map(({ id }) => itemsById.get(id)!)
}

function searchHosted(entries: CatalogEntry[], query: string): BasemapItem[] {
  if (!query) {
    return []
  }
  return searchCatalog(entries, query).map(({ id, label, level }) => ({ id, label, hint: LEVEL_HINTS[level] }))
}

export function useBasemapCatalog() {
  const { layers } = useMapLayers()
  const { basemap, isGeometryDrawn } = useMapBasemap()
  const query = shallowRef('')
  const debouncedQuery = refDebounced(query, SEARCH_DELAY_MS)
  const status = shallowRef<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const hostedEntries = shallowRef<CatalogEntry[]>([])

  const search = computed(() => debouncedQuery.value.trim())
  // Without the online catalog, the local maps are all there is to offer.
  const localSearch = computed(() => status.value === 'error' ? '' : search.value)

  /** A file uploaded for an area or a line is not a basemap, unless it is already the one in use. */
  function isUsable({ target = '', props }: LayerConfig): boolean {
    if (geometryBasemap(target) === basemap.value) {
      return true
    }
    return !isGeometryDrawn(target) && hasAreas(String(props.topojson))
  }

  const uploads = computed(() => {
    const geometries = layers.value.filter(layer => layer.kind === 'geometry')
    const usable = geometries.filter(isUsable)
    return usable.map(({ target = '' }) => ({ id: geometryBasemap(target), label: target }))
  })

  const groups = computed<BasemapGroup[]>(() => {
    const all = [
      { title: 'In this chart', items: searchItems(uploads.value, localSearch.value) },
      { title: 'Core', items: searchItems(CORE_ITEMS, localSearch.value) },
      { title: 'Cartograms', items: searchItems(CARTOGRAM_ITEMS, localSearch.value) },
      { title: 'Countries and regions', items: searchHosted(hostedEntries.value, search.value) },
    ]
    return all.filter(({ items }) => items.length > 0)
  })

  async function loadHosted() {
    status.value = 'loading'
    try {
      hostedEntries.value = await loadCatalog()
      status.value = 'ready'
    }
    catch {
      status.value = 'error'
    }
  }

  watch(search, (text) => {
    if (text && status.value === 'idle') {
      loadHosted()
    }
  })

  return { query, groups, status }
}
