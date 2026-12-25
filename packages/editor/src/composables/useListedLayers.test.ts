import { useMapLayers } from '@/stores/mapLayers'
import { openMap } from '@/utils/map/testMap'
import { useListedLayers } from './useListedLayers'

describe('useListedLayers', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('opens the first layer with settings until another one is selected', () => {
    const { addLayer, removeLayer, selectLayer } = useMapLayers()
    const { selectedIndex } = useListedLayers()
    expect(selectedIndex.value).toBe(-1)
    addLayer('geometry', 'communes')
    addLayer('regions')
    addLayer('symbols')
    addLayer('inset')
    expect(selectedIndex.value).toBe(1)
    selectLayer(3)
    removeLayer('symbols')
    expect(selectedIndex.value).toBe(2)
    removeLayer('inset')
    expect(selectedIndex.value).toBe(1)
  })

  it('forgets the selection when other layers are loaded', () => {
    const { addLayer, selectLayer, reset } = useMapLayers()
    const { selectedIndex } = useListedLayers()
    addLayer('regions')
    addLayer('symbols')
    selectLayer(1)
    reset([{ kind: 'regions', props: {} }, { kind: 'inset', props: {} }])
    expect(selectedIndex.value).toBe(0)
  })

  it('selects a listed layer when the selected regions lose their basemap', () => {
    const { addLayer, options, selectLayer } = openMap()
    addLayer('symbols')
    selectLayer(0)
    const { rows, selectedIndex } = useListedLayers()
    expect(selectedIndex.value).toBe(0)
    options.setOption('basemap', 'none')
    expect(rows.value.map(({ kind }) => kind)).toEqual(['symbols'])
    expect(selectedIndex.value).toBe(1)
  })
})
