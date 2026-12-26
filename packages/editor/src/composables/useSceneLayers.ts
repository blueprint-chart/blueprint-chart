import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { listLayers } from '@/utils/map/layers'
import { overrideLayer } from '@/utils/map/sceneLayers'
import { resolveLayers } from '@/utils/scenes'

/** The map layers as the active scene shows them. Changing one leaves the chart and the other scenes as they are. */
export function useSceneLayers() {
  const { layers } = useMapLayers()
  const { scenes, activeIndex, activeScene, update } = useScenes()
  const { hasRegions } = useMapBasemap()

  const inherited = computed(() => resolveLayers(layers.value, scenes.value, activeIndex.value - 1))
  const shown = computed(() => resolveLayers(layers.value, scenes.value, activeIndex.value))
  const rows = computed(() => {
    const listed = listLayers(shown.value)
    return hasRegions.value ? listed : listed.filter(({ kind }) => kind !== 'regions')
  })
  const regionsRow = computed(() => rows.value.find(({ kind }) => kind === 'regions'))
  const regionsValue = computed(() => {
    const { value } = shown.value[regionsRow.value?.index ?? -1]?.props ?? {}
    return String(value ?? '')
  })

  function setProp(index: number, key: string, value: string, defaultValue: string) {
    const own = activeScene.value?.layers ?? []
    const next = overrideLayer(inherited.value, own, index, key, value, defaultValue)
    update(activeIndex.value, { layers: next })
  }

  function setVisible(index: number, isVisible: boolean) {
    setProp(index, 'visible', String(isVisible), 'true')
  }

  function setRegionsValue(column: string) {
    if (regionsRow.value) {
      setProp(regionsRow.value.index, 'value', column, '')
    }
  }

  return { rows, regionsRow, regionsValue, setVisible, setRegionsValue }
}
