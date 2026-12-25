import { ChartType, importGeometry } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { useMapBasemap } from './useMapBasemap'

const TOPOJSON = '{"type":"Topology","objects":{},"arcs":[]}'

describe('useMapBasemap', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useMapLayers()
    useChartTypeOptions()
    useChartConfig().chartType.value = ChartType.Map
  })

  it('reads the world countries by default', () => {
    expect(useMapBasemap().basemap.value).toBe('world-countries')
  })

  it.each([
    ['albers-usa', 'world-countries', ''],
    ['albers-usa', 'geometry:communes', ''],
    ['albers-usa', 'us-counties', 'albers-usa'],
    ['mercator', 'us-states-hex', ''],
    ['mercator', 'nuts-2', 'mercator'],
  ])('with the %s projection, picking %s leaves "%s"', (projection, basemap, expected) => {
    const { currentOptions, setOption } = useChartTypeOptions()
    setOption('projection', projection)
    useMapBasemap().selectBasemap(basemap)
    expect(currentOptions.value.basemap).toBe(basemap)
    expect(currentOptions.value.projection).toBe(expected)
  })

  it('a name collision gets a numeric suffix', () => {
    const { addGeometry, basemap } = useMapBasemap()
    addGeometry('communes', TOPOJSON)
    addGeometry('communes', TOPOJSON)
    addGeometry('communes', TOPOJSON)
    const { layers } = useMapLayers()
    const names = layers.value.filter(layer => layer.kind === 'geometry').map(layer => layer.target)
    expect(names).toEqual(['communes', 'communes-2', 'communes-3'])
    expect(basemap.value).toBe('geometry:communes-3')
  })

  it('removing an uploaded geometry that is the current basemap falls back to world-countries', () => {
    const { addGeometry, removeGeometry, basemap } = useMapBasemap()
    addGeometry('communes', TOPOJSON)
    removeGeometry('communes')
    expect(useMapLayers().getLayer('geometry', 'communes')).toBeUndefined()
    expect(basemap.value).toBe('world-countries')
  })

  it('removing another uploaded geometry keeps the current basemap', () => {
    const { addGeometry, removeGeometry, basemap } = useMapBasemap()
    addGeometry('communes', TOPOJSON)
    addGeometry('cantons', TOPOJSON)
    removeGeometry('communes')
    expect(basemap.value).toBe('geometry:cantons')
  })

  it('drops a geometry only once no layer draws it and no scene has it as its basemap', () => {
    const { addGeometry, dropUnusedGeometry, selectBasemap } = useMapBasemap()
    const { addLayer, getLayer, removeLayer } = useMapLayers()
    const { add, setActive } = useScenes()
    addGeometry('communes', TOPOJSON)
    add()
    setActive(0)
    selectBasemap('us-states')
    dropUnusedGeometry('communes')
    expect(getLayer('geometry', 'communes')).toBeDefined()

    setActive(-1)
    selectBasemap('us-states')
    addLayer('path', undefined, { geometry: 'communes' })
    dropUnusedGeometry('communes')
    expect(getLayer('geometry', 'communes')).toBeDefined()

    removeLayer('path')
    dropUnusedGeometry('communes')
    expect(getLayer('geometry', 'communes')).toBeUndefined()
  })

  it('keeps a geometry with areas, which can still be a basemap', () => {
    const { storeGeometry, dropUnusedGeometry } = useMapBasemap()
    const square = [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]
    const { topojson } = importGeometry(JSON.stringify({ type: 'Polygon', coordinates: square }))
    const name = storeGeometry('communes', topojson)
    dropUnusedGeometry(name)
    expect(useMapLayers().getLayer('geometry', name)).toBeDefined()
  })

  it('removing a geometry falls back in the base chart and in every scene that shows it', () => {
    const { addGeometry, removeGeometry, selectBasemap } = useMapBasemap()
    const { baseOptions } = useChartTypeOptions()
    const { scenes, add, setActive } = useScenes()
    addGeometry('communes', TOPOJSON)
    add()
    add()
    setActive(0)
    selectBasemap('us-states')
    setActive(1)
    selectBasemap('geometry:communes')
    setActive(0)

    removeGeometry('communes')
    expect(baseOptions.value.basemap).toBe('world-countries')
    expect(scenes.value.map(scene => scene.chartTypeOptions?.basemap)).toEqual(['us-states', 'world-countries'])
  })
})
