import { ChartType, parse, validateChart } from '@blueprint-chart/lib'
import { useDslOutput } from '@/composables/useDslOutput'
import { useDslSync } from '@/composables/useDslSync'
import { useChartConfig } from './chartConfig'
import { useChartHistory } from './chartHistory'
import { useChartSession } from './chartSession'
import { useMapLayers } from './mapLayers'
import { useScenes } from './scenes'

const TWO_COLUMNS = 'series = "Region","Rate","Total"\n"France" = "Europe",82.5,3\n"Japan" = "Asia",84.8,4'

describe('mapLayers', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('creates, updates and removes layer props', () => {
    const { layers, setLayerProp, removeLayer } = useMapLayers()
    setLayerProp('regions', undefined, 'value', 'Rate')
    setLayerProp('regions', undefined, 'steps', 'quantile')
    setLayerProp('regions', undefined, 'steps', undefined)
    expect(layers.value).toEqual([{ kind: 'regions', props: { value: 'Rate' } }])
    removeLayer('regions')
    expect(layers.value).toEqual([])
  })

  it('tells layers of one kind apart by target', () => {
    const { layers, addLayer, getLayer, setLayerProp, removeLayer } = useMapLayers()
    addLayer('marker', 'Paris', { at: '2.35,48.85' })
    addLayer('marker', 'Rome')
    setLayerProp('marker', 'Rome', 'size', 4)
    expect(getLayer('marker', 'Rome')?.props).toEqual({ size: 4 })
    expect(getLayer('marker')).toBeUndefined()
    removeLayer('marker', 'Paris')
    expect(layers.value).toEqual([{ kind: 'marker', target: 'Rome', props: { size: 4 } }])
  })

  it('does not create a layer to remove a prop from it', () => {
    const { layers, setLayerProp } = useMapLayers()
    setLayerProp('regions', undefined, 'steps', undefined)
    expect(layers.value).toEqual([])
  })

  it('starts a map with the first numeric column', () => {
    const config = useChartConfig()
    const { layers } = useMapLayers()
    config.data.value = TWO_COLUMNS
    config.chartType.value = ChartType.Map
    expect(layers.value).toEqual([{ kind: 'regions', props: { value: 'Rate' } }])
    const { generateDsl } = useDslOutput()
    const dsl = generateDsl()
    expect(dsl).toContain('basemap = "world-countries"')
    expect(validateChart(parse(dsl)).errors).toEqual([])
  })

  it('names no column when the data has a single unnamed one', () => {
    const config = useChartConfig()
    const { layers } = useMapLayers()
    config.data.value = '"France" = 82.5\n"Japan" = 84.8'
    config.chartType.value = ChartType.Map
    expect(layers.value).toEqual([{ kind: 'regions', props: {} }])
    const { generateDsl } = useDslOutput()
    expect(validateChart(parse(generateDsl())).errors).toEqual([])
  })

  it('keeps the layers of the base chart when a scene uses another type', () => {
    const config = useChartConfig()
    const { layers } = useMapLayers()
    config.chartType.value = ChartType.Map
    const { add, setActive } = useScenes()
    add()
    setActive(0)
    config.chartType.value = ChartType.BarVertical
    expect(layers.value).toHaveLength(1)
  })

  it('restores the layers on undo', async () => {
    const config = useChartConfig()
    const session = useChartSession()
    const { getLayer, setLayerProp } = useMapLayers()
    config.data.value = TWO_COLUMNS
    config.chartType.value = ChartType.Map
    const { undo } = useChartHistory()
    session.createSession()
    await nextTick()
    setLayerProp('regions', undefined, 'value', 'Total')
    await nextTick()
    undo()
    expect(getLayer('regions')?.props.value).toBe('Rate')
  })

  it('saves a layer edit and clears the layers for a new chart', async () => {
    const config = useChartConfig()
    const session = useChartSession()
    const { layers, setLayerProp } = useMapLayers()
    config.data.value = TWO_COLUMNS
    config.chartType.value = ChartType.Map
    const id = session.createSession()
    setLayerProp('regions', undefined, 'steps', 'natural')
    await nextTick()
    expect(localStorage.getItem(`blueprint-chart:${id}`)).toContain('steps = "natural"')
    session.prepareNew()
    expect(layers.value).toEqual([])
    session.load(id)
    expect(layers.value).toEqual([{ kind: 'regions', props: { value: 'Rate', steps: 'natural' } }])
  })

  it('opens the first layer with settings until another one is selected', () => {
    const { selectedIndex, addLayer, removeLayer, selectLayer } = useMapLayers()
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
    const { selectedIndex, addLayer, selectLayer, reset } = useMapLayers()
    addLayer('regions')
    addLayer('symbols')
    selectLayer(1)
    reset([{ kind: 'regions', props: {} }, { kind: 'inset', props: {} }])
    expect(selectedIndex.value).toBe(0)
  })

  it('loads a map without layers as it is written', () => {
    const { layers } = useMapLayers()
    const { applyDsl } = useDslSync()
    expect(applyDsl('chart map {\n  data {\n    "France" = 1\n  }\n}').success).toBe(true)
    expect(layers.value).toEqual([])
  })
})
