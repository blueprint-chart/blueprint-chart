import { renderChart, SortDirection } from '@blueprint-chart/lib'
import { layoutDefaults } from '@/composables/useChartConfig'
import { buildChartRender, snapshotFromState, type RenderSnapshot } from './chartRender'
import { parseChartState } from './chartState'

const emptySnapshot: RenderSnapshot = {
  scenes: [],
  activeIndex: -1,
  chartType: 'bar-vertical',
  text: { title: '', description: '', altText: '', byline: '', note: '', source: '', sourceUrl: '' },
  layout: layoutDefaults,
  sort: SortDirection.None,
  data: '',
  selectedColumn: '',
  colorizes: [],
  areaFills: [],
  overlays: [],
  seriesOverrides: [],
  layers: [],
  baseHighlights: [],
  baseAnnotations: [],
  currentOptions: {},
  optionOverrides: {},
  table: { columns: [], rows: [], columnTypes: [] },
  steps: [],
  chartTheme: 'blueprint',
}

describe('buildChartRender', () => {
  it('returns empty when the data has no labels', () => {
    expect(buildChartRender(emptySnapshot)).toEqual({ kind: 'empty' })
  })

  it.each([
    'marker "A" { at = "0,0" }',
    'area "FRA" { fill = "#f5d76e" }',
    'path { geometry = "route" }',
  ])('draws a map without data when a layer needs none: %s', (layer) => {
    const state = parseChartState(`chart map {\n  ${layer}\n}`)
    const render = buildChartRender(snapshotFromState(state))
    expect(render.kind === 'chart' && render.definition.layers).toHaveLength(1)
  })

  it.each([
    '',
    'regions { value = "Life" }',
    'symbols { at = "place" }',
    'marker "A" { at = "0,0" visible = false }',
    'tiles = "none"',
  ])('returns empty for a map with nothing to draw without data: "%s"', (layer) => {
    const state = parseChartState(`chart map {\n  ${layer}\n}`)
    expect(buildChartRender(snapshotFromState(state))).toEqual({ kind: 'empty' })
  })

  it.each(['tiles = "light"', 'relief = true'])('draws a map of nothing but its background without data: %s', (background) => {
    const state = parseChartState(`chart map {\n  basemap = "none"\n  ${background}\n}`)
    expect(buildChartRender(snapshotFromState(state)).kind).toBe('chart')
  })

  it('draws a map without data in the scene that turns its tiles on', () => {
    const scenes = [{ id: 's0', name: null, chartTypeOptions: { tiles: 'light' } }]
    const map = { ...emptySnapshot, chartType: 'map', scenes }
    expect(buildChartRender(map).kind).toBe('empty')
    expect(buildChartRender({ ...map, activeIndex: 0 }).kind).toBe('chart')
  })

  it.each([
    'inset { size = 25 }',
    'annotation "FRA" { text = "France" }',
    'clip = "FRA"',
    'fit = "FRA"',
    'scaleBar = true',
    'center = "2.35,48.85" zoom = 4',
    'zoom = 0',
    'zoom = "abc"',
  ])('draws a map without data that has only: %s', (content) => {
    const state = parseChartState(`chart map {\n  ${content}\n}`)
    expect(buildChartRender(snapshotFromState(state)).kind).toBe('chart')
  })

  it('returns empty for a map without data whose inset is hidden', () => {
    const state = parseChartState('chart map { inset { size = 25 visible = false } }')
    expect(buildChartRender(snapshotFromState(state))).toEqual({ kind: 'empty' })
  })

  it('returns empty in a scene that does not repeat the only annotation', () => {
    const state = parseChartState('chart map { annotation "FRA" { text = "France" } scene "Next" { } }')
    const snapshot = snapshotFromState(state)
    expect(buildChartRender({ ...snapshot, activeIndex: 0 })).toEqual({ kind: 'empty' })
  })

  it.each([{ tiles: 'light' }, { fit: 'FRA' }])('returns empty for another chart type with a leftover map option: %o', (currentOptions) => {
    expect(buildChartRender({ ...emptySnapshot, currentOptions })).toEqual({ kind: 'empty' })
  })

  it('passes the getTheData flag from the DSL to the frame', () => {
    const state = parseChartState('chart bar-vertical {\n  getTheData = true\n  data {\n    "a" = 1\n  }\n}')
    const render = buildChartRender(snapshotFromState(state))
    expect(render.kind === 'chart' && render.definition.frame?.getTheData).toBe(true)
  })

  it('hides a base overlay with no repeat in a scene', () => {
    const data = 'series = "A","B"\n"x" = 1,2'
    const scenes = [{ id: 's0', name: null }]
    const render = buildChartRender({ ...emptySnapshot, data, scenes, activeIndex: 0, overlays: [{ columns: ['B'] }] })
    expect(render.kind === 'chart' && render.definition.overlays).toEqual([{ columns: ['B'], hidden: true }])
  })

  it('draws the selected column as the bar of a single-series chart with overlays', () => {
    const data = 'series = "A","B","C"\n"x" = 1,2,3'
    const render = buildChartRender({ ...emptySnapshot, data, selectedColumn: 'B', overlays: [{ columns: ['C'] }] })
    const names = render.kind === 'chart' ? render.definition.data.series?.map(column => column.name) : []
    expect(names).toEqual(['B', 'A', 'C'])
  })

  describe.each(['bar-vertical', 'bar-horizontal', 'line'])('%s without overlays', (chartType) => {
    const data = 'series = "Notes","Rate"\n"France" = "high",82.5'

    it.each([['', 'Notes'], ['Rate', 'Rate']])('keeps only the drawn column when "%s" is selected', (selectedColumn, drawn) => {
      const render = buildChartRender({ ...emptySnapshot, chartType, data, selectedColumn })
      const names = render.kind === 'chart' ? render.definition.data.series?.map(column => column.name) : []
      expect(names).toEqual([drawn])
    })

    it('names the column without numbers on the page', () => {
      const container = document.createElement('div')
      const render = buildChartRender({ ...emptySnapshot, chartType, data })
      if (render.kind === 'chart') {
        renderChart(container, render.definition)
      }
      expect(container.querySelector('.bc-empty-message')?.textContent).toBe('Column "Notes" has no numbers')
    })
  })

  it('draws the selected column of a line chart that keeps an overlay on it', () => {
    const data = 'series = "A","B"\n"x" = 1,2'
    const render = buildChartRender({ ...emptySnapshot, chartType: 'line', data, selectedColumn: 'B', overlays: [{ columns: ['B'] }] })
    expect(render.kind === 'chart' && render.definition.data.values).toEqual([2])
  })

  it('merges the layers of each scene into the ones it inherits', () => {
    const state = parseChartState(`chart map {
      data { "France" = 1 }
      regions { value = "Rate" steps = "natural" }
      scene { regions { value = "Total" } marker "Paris" { at = "2,48" } }
      scene { regions { visible = false } }
    }`)
    const snapshot = snapshotFromState(state)
    const layersAt = (activeIndex: number) => {
      const render = buildChartRender({ ...snapshot, activeIndex })
      return render.kind === 'chart' && render.definition.layers
    }
    const paris = { kind: 'marker', target: 'Paris', props: { at: '2,48' } }
    expect(layersAt(-1)).toEqual([{ kind: 'regions', props: { value: 'Rate', steps: 'natural' } }])
    expect(layersAt(0)).toEqual([{ kind: 'regions', props: { value: 'Total', steps: 'natural' } }, paris])
    expect(layersAt(1)).toEqual([{ kind: 'regions', props: { value: 'Total', steps: 'natural', visible: 'false' } }, paris])
  })

  it.each([-1, 0, 1])('passes the data of every map scene to a map that shares its scale (scene %i)', (activeIndex) => {
    const state = parseChartState(`chart map {
      data { "France" = 1 }
      regions { sharedScale = true }
      scene { data { "France" = 2 } }
      scene { regions { stroke = "red" } }
      scene { type = bar-vertical }
    }`)
    const render = buildChartRender({ ...snapshotFromState(state), activeIndex })
    const frames = render.kind === 'chart' ? render.definition.mapFrames ?? [] : []
    expect(frames.map(({ data }) => data.values)).toEqual([[1], [2], [2]])
    expect(frames.map(({ layers }) => layers[0].props.stroke)).toEqual([undefined, undefined, 'red'])
  })

  it('passes no other scene to a map that does not share its scale', () => {
    const state = parseChartState('chart map { data { "France" = 1 } regions { } scene { data { "France" = 2 } } }')
    const render = buildChartRender(snapshotFromState(state))
    expect(render.kind === 'chart' && render.definition.mapFrames).toBeUndefined()
  })

  it('passes the map layers of the DSL to the renderer', () => {
    const state = parseChartState('chart map {\n  data {\n    "France" = 1\n  }\n  regions {\n    steps = "natural"\n  }\n}')
    const render = buildChartRender(snapshotFromState(state))
    expect(render.kind === 'chart' && render.definition.layers).toEqual([{ kind: 'regions', props: { steps: 'natural' } }])
  })
})
