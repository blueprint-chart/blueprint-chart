import { ChartType, parse, validateChart } from '@blueprint-chart/lib'
import type { LayerConfig } from '@blueprint-chart/lib'
import { useDslOutput } from '@/composables/useDslOutput'
import { useDslSync } from '@/composables/useDslSync'
import { useChartConfig } from './chartConfig'
import { useChartHistory } from './chartHistory'
import { useChartSession } from './chartSession'
import { useChartTypeOptions } from './chartTypeOptions'
import { useMapLayers } from './mapLayers'
import { useScenes, type SceneOverride } from './scenes'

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

  describe('regions turned into symbols', () => {
    function openRegions(props: LayerConfig['props'], sceneLayers?: LayerConfig[]) {
      const map = useMapLayers()
      useChartConfig().chartType.value = ChartType.Map
      map.reset([{ kind: 'inset', props: {} }, { kind: 'regions', props }])
      const { add, update, scenes } = useScenes()
      add()
      update(0, { layers: sceneLayers })
      return { ...map, sceneLayers: () => scenes.value[0].layers }
    }

    it('keep the column and what both kinds share, in the same place', () => {
      const shared = { key: 'iso3', numberFormat: '.2s', legendTitle: 'Cases', labels: 'name' }
      const { turnRegionsIntoSymbols, layers } = openRegions({ value: 'Cases', ...shared, steps: 'natural', stroke: '#333' })
      turnRegionsIntoSymbols()
      expect(layers.value).toEqual([{ kind: 'inset', props: {} }, { kind: 'symbols', props: { size: 'Cases', ...shared } }])
    })

    it.each([
      ['both', { labels: 'name' }],
      ['value', { labels: 'none' }],
    ])('only keep the names of labels = "%s"', (labels, props) => {
      const { turnRegionsIntoSymbols, getLayer } = openRegions({ labels })
      turnRegionsIntoSymbols()
      expect(getLayer('symbols')?.props).toEqual(props)
    })

    it('can be placed by the name of a city', () => {
      const { turnRegionsIntoSymbols, getLayer } = openRegions({ value: 'Cases', key: 'iso3' })
      turnRegionsIntoSymbols('place')
      expect(getLayer('symbols')?.props).toEqual({ size: 'Cases', key: 'iso3', at: 'place' })
    })

    it('take along what a scene changes', () => {
      const { turnRegionsIntoSymbols, sceneLayers } = openRegions({ value: 'Cases' }, [{ kind: 'regions', props: { value: 'Deaths', classes: 3 } }])
      turnRegionsIntoSymbols()
      expect(sceneLayers()).toEqual([{ kind: 'symbols', props: { size: 'Deaths' } }])
    })

    it('leave the symbols the map already has as they are, and show them', () => {
      const { turnRegionsIntoSymbols, addLayer, layers } = openRegions({ value: 'Cases' })
      addLayer('symbols', undefined, { at: 'place', visible: 'false' })
      turnRegionsIntoSymbols()
      expect(layers.value).toEqual([{ kind: 'inset', props: {} }, { kind: 'symbols', props: { at: 'place' } }])
    })

    it('open their settings', () => {
      const { turnRegionsIntoSymbols, pickedIndex } = openRegions({ value: 'Cases' })
      turnRegionsIntoSymbols()
      expect(pickedIndex.value).toBe(1)
    })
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

  describe('when the data of a map is replaced', () => {
    const OLD_DATA = 'series = "2022","2023"\n"France" = 1,2\n"Spain" = 3,4'
    const NEW_DATA = 'series = "2024","2025"\n"France" = 5,6\n"Spain" = 7,8'
    const REGIONS: LayerConfig = { kind: 'regions', props: { value: '2023', steps: 'quantile' } }
    const SYMBOLS: LayerConfig = { kind: 'symbols', props: { size: '2023', shape: 'square' } }
    const NEW_REGIONS: LayerConfig = { kind: 'regions', props: { value: '2024', steps: 'quantile' } }
    const NEW_SYMBOLS: LayerConfig = { kind: 'symbols', props: { size: '2024', shape: 'square' } }

    type Scene = Pick<SceneOverride, 'layers' | 'data'>

    function openDataMap(before: LayerConfig[], sceneEdits: Scene[] = [], oldData = OLD_DATA) {
      const { chartType, data } = useChartConfig()
      const { layers, reset, replaceSceneData } = useMapLayers()
      const { add, update, scenes } = useScenes()
      data.value = oldData
      chartType.value = ChartType.Map
      reset(before)
      sceneEdits.forEach((edits, index) => {
        add()
        update(index, edits)
      })
      const sceneLayers = () => scenes.value.map(scene => scene.layers)
      return { chartType, data, layers, scenes, sceneLayers, replaceSceneData }
    }

    describe.each([
      ['while the chart stays a map', ChartType.Map],
      ['while the chart has another type', ChartType.BarVertical],
    ])('%s', (_, type) => {
      function replaceData({ chartType, data }: ReturnType<typeof openDataMap>, newData: string) {
        chartType.value = type
        data.value = newData
        chartType.value = ChartType.Map
      }

      it('points regions and symbols whose column is gone at the first number column', () => {
        const map = openDataMap([REGIONS, SYMBOLS])
        replaceData(map, NEW_DATA)
        expect(map.layers.value).toEqual([NEW_REGIONS, NEW_SYMBOLS])
      })

      it('lets a scene inherit the column of the chart when its own is gone', () => {
        const ownRegions: LayerConfig = { kind: 'regions', props: { value: '2022' } }
        const ownSymbols: LayerConfig = { kind: 'symbols', props: { size: '2022', shape: 'circle' } }
        const map = openDataMap([REGIONS, SYMBOLS], [{ layers: [ownRegions, ownSymbols] }])
        replaceData(map, NEW_DATA)
        expect(map.sceneLayers()).toEqual([[{ kind: 'symbols', props: { shape: 'circle' } }]])
      })

      it('gives the first number column to the layers a scene adds', () => {
        const map = openDataMap([REGIONS], [{ layers: [SYMBOLS] }])
        replaceData(map, 'series = "Region","2024","2025"\n"France" = "Europe",5,6')
        expect(map.sceneLayers()).toEqual([[NEW_SYMBOLS]])
      })

      it('keeps the columns of the scenes that have their own data', () => {
        const map = openDataMap([REGIONS], [{}, { data: OLD_DATA }, {}])
        replaceData(map, NEW_DATA)
        expect(map.layers.value).toEqual([NEW_REGIONS])
        expect(map.sceneLayers()).toEqual([undefined, [{ kind: 'regions', props: { value: '2023' } }], undefined])
      })

      it('does not size symbols by a coordinate', () => {
        const props = { at: 'lonlat', lon: 'lon', lat: 'lat' }
        const before: LayerConfig = { kind: 'symbols', props: { ...props, size: '2023' } }
        const map = openDataMap([before], [], 'series = "lon","lat","2023"\n"Paris" = 2.3,48.8,5')
        replaceData(map, 'series = "lon","lat","2024"\n"Paris" = 2.3,48.8,6')
        expect(map.layers.value).toEqual([{ kind: 'symbols', props: { ...props, size: '2024' } }])
      })

      it.each<[string, LayerConfig, string]>([
        ['that is still there', REGIONS, 'series = "2023","2024"\n"France" = 5,6'],
        ['that the old data did not have either', { kind: 'regions', props: { value: 'Per capita' } }, NEW_DATA],
        ['when the data goes away', REGIONS, ''],
      ])('keeps a column %s', (_, layer, newData) => {
        const map = openDataMap([layer])
        replaceData(map, newData)
        expect(map.layers.value).toEqual([layer])
      })
    })

    it('points the layers of a scene at its new data', () => {
      const map = openDataMap([REGIONS, SYMBOLS], [{}, {}])
      map.replaceSceneData(0, NEW_DATA)
      expect(map.scenes.value[0].data).toBe(NEW_DATA)
      expect(map.layers.value).toEqual([REGIONS, SYMBOLS])
      expect(map.sceneLayers()).toEqual([
        [{ kind: 'regions', props: { value: '2024' } }, { kind: 'symbols', props: { size: '2024' } }],
        undefined,
      ])
    })

    it('starts from the data the scene had, not from that of the chart', () => {
      const own: LayerConfig = { kind: 'regions', props: { value: '2025' } }
      const map = openDataMap([REGIONS], [{ data: NEW_DATA, layers: [own] }])
      map.replaceSceneData(0, 'series = "2030","2031"\n"France" = 5,7\n"Spain" = 7,9')
      expect(map.layers.value).toEqual([REGIONS])
      expect(map.sceneLayers()).toEqual([[{ kind: 'regions', props: { value: '2030' } }]])
    })

    it('adds no regions to a map that stays without them', () => {
      const marker: LayerConfig = { kind: 'marker', target: 'Paris', props: { at: '2.35,48.85' } }
      const map = openDataMap([marker])
      map.data.value = NEW_DATA
      expect(map.layers.value).toEqual([marker])
    })

    it('keeps the columns written in the code', () => {
      const code = (data: string) => `chart map { regions { value = "2023" } data { ${data} } scene { symbols { size = "2023" } } }`
      const { data } = useChartConfig()
      const { layers } = useMapLayers()
      const { applyDsl } = useDslSync()
      applyDsl(code(OLD_DATA))
      applyDsl(code(NEW_DATA))
      expect(data.value).toContain('2024')
      expect(layers.value).toEqual([{ kind: 'regions', props: { value: '2023' } }])
      expect(useScenes().scenes.value[0].layers).toEqual([{ kind: 'symbols', props: { size: '2023' } }])
      data.value = data.value.replace('France', 'Italy')
      expect(layers.value).toEqual([{ kind: 'regions', props: { value: '2023' } }])
    })

    it('undoes the data and the columns together', async () => {
      const { undo } = useChartHistory()
      useChartSession().createSession()
      const own: LayerConfig[] = [{ kind: 'regions', props: { value: '2022' } }]
      const map = openDataMap([REGIONS], [{ layers: own }])
      await nextTick()
      map.data.value = NEW_DATA
      await nextTick()
      expect(map.layers.value).toEqual([NEW_REGIONS])
      undo()
      expect(map.data.value).toBe(OLD_DATA)
      expect(map.layers.value).toEqual([REGIONS])
      expect(map.sceneLayers()).toEqual([own])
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

    describe('over new data', () => {
      const OLD_DATA = 'series = "2022","2023"\n"France" = 1,2\n"Spain" = 3,4'
      const NEW_DATA = 'series = "2024","2025"\n"France" = 5,6\n"Spain" = 7,8'

      function returnToMap(before: LayerConfig[], newData: string, own?: LayerConfig[]) {
        const { chartType, data } = useChartConfig()
        const { layers, reset } = useMapLayers()
        const { add, update, scenes } = useScenes()
        data.value = OLD_DATA
        chartType.value = ChartType.Map
        reset(before)
        if (own) {
          add()
          update(0, { layers: own })
        }
        chartType.value = ChartType.BarVertical
        data.value = newData
        chartType.value = ChartType.Map
        return { layers, sceneLayers: scenes.value[0]?.layers }
      }

      function regions(props: LayerConfig['props']): LayerConfig {
        return { kind: 'regions', props }
      }

      it('points a missing value column at the first number column', () => {
        const stale = regions({ value: '2023', steps: 'quantile' })
        const { layers } = returnToMap([stale, PARIS], NEW_DATA)
        expect(layers.value).toEqual([regions({ value: '2024', steps: 'quantile' }), PARIS])
      })

      it('points a missing value column at no column when the data has a single one', () => {
        const { layers } = returnToMap([regions({ value: '2023' })], 'series = "2024"\n"France" = 5')
        expect(layers.value).toEqual([regions({})])
      })

      it.each([
        ['number', 'series = "2022","2023"\n"France" = 5,6'],
        ['text', 'series = "2022","2023"\n"France" = 5,"High"'],
      ])('keeps a value column that is still there as a %s column', (_, data) => {
        const before = [regions({ value: '2023', steps: 'quantile' })]
        const { layers } = returnToMap(before, data)
        expect(layers.value).toEqual(before)
      })

      it('lets a scene inherit the value column when its own is missing', () => {
        const own = [regions({ value: '2022', steps: 'quantile' })]
        const { sceneLayers } = returnToMap([regions({ value: '2023' })], NEW_DATA, own)
        expect(sceneLayers).toEqual([regions({ steps: 'quantile' })])
      })

      it('leaves no empty layer in a scene that only changed the value column', () => {
        const own = [regions({ value: '2022' }), HIDDEN]
        const { sceneLayers } = returnToMap([regions({ value: '2023' }), PARIS], NEW_DATA, own)
        expect(sceneLayers).toEqual([HIDDEN])
      })

      it('adds the regions to a map that has no layer for the data', () => {
        const { layers } = returnToMap([PARIS], NEW_DATA)
        expect(layers.value).toEqual([regions({ value: '2024' }), PARIS])
      })

      it('adds no regions when symbols show the data', () => {
        const symbols: LayerConfig = { kind: 'symbols', props: {} }
        const { layers } = returnToMap([symbols], NEW_DATA)
        expect(layers.value).toEqual([symbols])
      })

      it('adds no regions when the data stays the same or goes away', () => {
        expect(returnToMap([PARIS], OLD_DATA).layers.value).toEqual([PARIS])
        expect(returnToMap([PARIS], '').layers.value).toEqual([PARIS])
      })

      it('adds no regions to a map without a basemap', () => {
        const { store } = useChartTypeOptions()
        store[ChartType.Map] = { basemap: 'none' }
        const { layers } = returnToMap([PARIS], NEW_DATA)
        expect(layers.value).toEqual([PARIS])
      })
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
