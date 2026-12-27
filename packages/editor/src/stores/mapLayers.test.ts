import { ChartType, parse, validateChart } from '@blueprint-chart/lib'
import type { LayerConfig } from '@blueprint-chart/lib'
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

  it.each([
    ['unnamed', '"France" = 82.5\n"Japan" = 84.8'],
    ['named', 'series = "Rate"\n"France" = 82.5\n"Japan" = 84.8'],
  ])('points at no column when the data has a single %s one', (_, data) => {
    const config = useChartConfig()
    const { layers } = useMapLayers()
    config.data.value = data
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

  it('loads a map without layers as it is written', () => {
    const { layers } = useMapLayers()
    const { applyDsl } = useDslSync()
    expect(applyDsl('chart map {\n  data {\n    "France" = 1\n  }\n}').success).toBe(true)
    expect(layers.value).toEqual([])
  })

  describe('what scenes change of a layer', () => {
    function openScene(own: LayerConfig[]) {
      const { addLayer, ...rest } = useMapLayers()
      useChartConfig().chartType.value = ChartType.Map
      addLayer('path', undefined, { label: 'North' })
      addLayer('path', undefined, { label: 'South' })
      addLayer('area', 'Mali')
      const { add, update, scenes } = useScenes()
      add()
      update(0, { layers: own })
      return { ...rest, own: () => scenes.value[0].layers }
    }

    it('goes away with the layer, and stays on the right one of its kind', () => {
      const south: LayerConfig = { kind: 'path', props: { visible: 'false' } }
      const mali: LayerConfig = { kind: 'area', target: 'Mali', props: { visible: 'false' } }
      const { removeLayer, removeLayerAt, own } = openScene([{ kind: 'path', props: {} }, south, mali])
      removeLayer('area', 'Mali')
      expect(own()).toEqual([{ kind: 'path', props: {} }, south])
      removeLayerAt(1)
      expect(own()).toEqual([south])
    })

    it('follows a layer that changes its target', () => {
      const { updateLayerAt, own } = openScene([{ kind: 'area', target: 'Mali', props: { visible: 'false' } }])
      updateLayerAt(3, { target: 'Niger' })
      expect(own()).toEqual([{ kind: 'area', target: 'Niger', props: { visible: 'false' } }])
    })

    it('goes away when the chart takes another type', () => {
      const { own } = openScene([{ kind: 'path', props: { visible: 'false' } }])
      useChartConfig().chartType.value = ChartType.BarVertical
      expect(own()).toBeUndefined()
    })

    it('survives loading a map over a chart of another type', () => {
      useMapLayers()
      expect(useChartConfig().chartType.value).not.toBe(ChartType.Map)
      useDslSync().applyDsl('chart map { regions { } scene { regions { visible = "false" } } }')
      expect(useScenes().scenes.value[0].layers).toEqual([{ kind: 'regions', props: { visible: 'false' } }])
    })

    it('survives a reload of the saved chart', async () => {
      const hidden: LayerConfig = { kind: 'path', props: { visible: 'false' } }
      const session = useChartSession()
      const id = session.createSession()
      openScene([hidden])
      await nextTick()
      session.prepareNew()
      expect(useScenes().scenes.value).toEqual([])
      session.load(id)
      expect(useScenes().scenes.value[0].layers).toEqual([hidden])
    })

    it('comes back when the change of type is undone', async () => {
      const hidden: LayerConfig = { kind: 'path', props: { visible: 'false' } }
      const { undo } = useChartHistory()
      useChartSession().createSession()
      const { own, layers } = openScene([hidden])
      await nextTick()
      const before = layers.value
      useChartConfig().chartType.value = ChartType.BarVertical
      await nextTick()
      expect(own()).toBeUndefined()
      undo()
      expect(own()).toEqual([hidden])
      expect(layers.value).toEqual(before)
    })
  })

  describe('when the chart leaves the map type and comes back', () => {
    const PARIS: LayerConfig = { kind: 'marker', target: 'Paris', props: { at: '2.35,48.85' } }
    const REGIONS: LayerConfig = { kind: 'regions', props: {} }
    const HIDDEN: LayerConfig = { kind: 'marker', target: 'Paris', props: { visible: 'false' } }
    const COLUMNS = 'chart bar-vertical { data { "France" = 1 } scene "One" { title = "One" } }'

    function openMarkerMap() {
      const { chartType, title } = useChartConfig()
      const { layers, addLayer } = useMapLayers()
      const { add, update, scenes } = useScenes()
      chartType.value = ChartType.Map
      addLayer('marker', 'Paris', PARIS.props)
      add()
      update(0, { layers: [HIDDEN] })
      const sceneLayers = () => scenes.value.map(scene => scene.layers)
      return { chartType, title, layers, sceneLayers }
    }

    it('brings back the layers of a map without data', () => {
      const { chartType, layers } = openMarkerMap()
      chartType.value = ChartType.BarVertical
      expect(layers.value).toEqual([])
      chartType.value = ChartType.Map
      expect(layers.value).toEqual([REGIONS, PARIS])
    })

    it('brings back the layers of a scene', () => {
      const { chartType, sceneLayers } = openMarkerMap()
      chartType.value = ChartType.BarVertical
      expect(sceneLayers()).toEqual([undefined])
      chartType.value = ChartType.Map
      expect(sceneLayers()).toEqual([[HIDDEN]])
    })

    it('brings each scene its own layers after they are reordered', () => {
      const { chartType, sceneLayers } = openMarkerMap()
      const { add, reorder } = useScenes()
      add()
      chartType.value = ChartType.BarVertical
      reorder(0, 1)
      chartType.value = ChartType.Map
      expect(sceneLayers()).toEqual([undefined, [HIDDEN]])
    })

    it('brings them back after several other types', () => {
      const { chartType, layers, sceneLayers } = openMarkerMap()
      chartType.value = ChartType.BarVertical
      chartType.value = ChartType.Line
      chartType.value = ChartType.Map
      expect(layers.value).toEqual([REGIONS, PARIS])
      expect(sceneLayers()).toEqual([[HIDDEN]])
    })

    it('does not bring back the layers the user removed', () => {
      const { chartType, layers } = openMarkerMap()
      const { removeLayer } = useMapLayers()
      removeLayer('regions')
      removeLayer('marker', 'Paris')
      chartType.value = ChartType.BarVertical
      chartType.value = ChartType.Map
      expect(layers.value).toEqual([])
    })

    it('leaves the layers out of the BPC of the other type', () => {
      const { chartType } = openMarkerMap()
      chartType.value = ChartType.BarVertical
      const { generateDsl } = useDslOutput()
      const dsl = generateDsl()
      expect(dsl).not.toMatch(/marker|regions/)
    })

    it('brings them back after an undo and a redo', async () => {
      const { undo, redo } = useChartHistory()
      useChartSession().createSession()
      const { chartType, title, layers, sceneLayers } = openMarkerMap()
      await nextTick()
      chartType.value = ChartType.BarVertical
      await nextTick()
      undo()
      expect(layers.value).toEqual([REGIONS, PARIS])
      expect(sceneLayers()).toEqual([[HIDDEN]])
      await nextTick()
      redo()
      expect(layers.value).toEqual([])
      expect(sceneLayers()).toEqual([undefined])
      await nextTick()
      title.value = 'Cities'
      await nextTick()
      undo()
      await nextTick()
      chartType.value = ChartType.Map
      expect(layers.value).toEqual([REGIONS, PARIS])
      expect(sceneLayers()).toEqual([[HIDDEN]])
    })

    it.each([ChartType.Map, ChartType.BarVertical])('starts afresh in another chart opened from a %s chart', (type) => {
      const { chartType, layers, sceneLayers } = openMarkerMap()
      chartType.value = type
      localStorage.setItem('blueprint-chart:other', COLUMNS)
      expect(useChartSession().load('other')).toBe(true)
      chartType.value = ChartType.Map
      expect(layers.value).toEqual([REGIONS])
      expect(sceneLayers()).toEqual([undefined])
    })

    it('starts afresh in a chart saved in the legacy format', () => {
      const { chartType, layers } = openMarkerMap()
      const chartConfig = { chartType: ChartType.BarVertical, data: '' }
      const payload = JSON.stringify({ chartConfig })
      localStorage.setItem('blueprint-chart:legacy', payload)
      expect(useChartSession().load('legacy')).toBe(true)
      chartType.value = ChartType.Map
      expect(layers.value).toEqual([REGIONS])
    })

    it('starts afresh in a new chart', () => {
      const { chartType, layers } = openMarkerMap()
      useChartSession().prepareNew()
      chartType.value = ChartType.Map
      expect(layers.value).toEqual([REGIONS])
    })
  })
})
