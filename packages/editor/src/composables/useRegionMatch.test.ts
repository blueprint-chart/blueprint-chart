import { flushPromises } from '@vue/test-utils'
import { ChartType, loadBasemap, MAP_RETRY_EVENT } from '@blueprint-chart/lib'
import type { Basemap } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartHistory } from '@/stores/chartHistory'
import { useChartSession } from '@/stores/chartSession'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useDataTable } from '@/stores/dataTable'
import { useDataTransforms, TransformType } from '@/stores/dataTransforms'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { WORLD } from '@/utils/map/testBasemap'
import { useDslSync } from './useDslSync'
import { useMapColumns } from './useMapColumns'
import { useRawCountsWarning, useRegionMatch } from './useRegionMatch'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, loadBasemap: vi.fn() }
})

const TOPOJSON = JSON.stringify({
  type: 'Topology',
  objects: { regions: { type: 'GeometryCollection', geometries: [{ type: 'Polygon', arcs: [[0]], properties: { id: 'north', name: 'North' } }] } },
  arcs: [[[0, 0], [0, 1], [1, 1], [0, 0]]],
})

function loadRows(rows: string[][], columns = ['Country', 'Rate']) {
  const table = useDataTable()
  table.loadParsed({ columns, rows })
  useChartConfig()._base.data.value = table.serialize()
}

async function matchRows(rows: string[][]) {
  loadRows(rows)
  const match = useRegionMatch()
  await flushPromises()
  return match
}

describe('useRegionMatch', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    vi.mocked(loadBasemap).mockReset().mockResolvedValue(WORLD)
    useMapLayers()
    useChartTypeOptions()
    useChartConfig().chartType.value = ChartType.Map
  })

  it('counts the matched rows once the basemap is loaded', async () => {
    loadRows([['France', '1'], ['Frnc', '2']])
    const { status, result, matchedCount } = useRegionMatch()
    expect(status.value).toBe('loading')
    expect(result.value).toBeUndefined()
    await flushPromises()
    expect(status.value).toBe('ready')
    expect(matchedCount.value).toBe(1)
    expect(result.value?.unmatched).toEqual(['Frnc'])
  })

  it('reports a basemap that cannot be loaded', async () => {
    vi.mocked(loadBasemap).mockRejectedValue(new Error('offline'))
    const { status, result } = await matchRows([['France', '1']])
    expect(status.value).toBe('error')
    expect(result.value).toBeUndefined()
  })

  it('loads the basemap that failed again when the map does', async () => {
    vi.mocked(loadBasemap).mockRejectedValueOnce(new Error('offline'))
    const { status, matchedCount } = await matchRows([['France', '1']])
    expect(status.value).toBe('error')
    document.body.dispatchEvent(new CustomEvent(MAP_RETRY_EVENT, { bubbles: true }))
    await flushPromises()
    expect(status.value).toBe('ready')
    expect(matchedCount.value).toBe(1)
  })

  it('ignores a basemap that loads after another one was picked', async () => {
    let finishFirst = (_basemap: Basemap) => {}
    vi.mocked(loadBasemap).mockReturnValueOnce(new Promise((resolve) => {
      finishFirst = resolve
    }))
    const { availableKeys } = await matchRows([['France', '1']])
    vi.mocked(loadBasemap).mockResolvedValue({ ...WORLD, entry: { ...WORLD.entry, keys: ['nuts'] } })
    useChartTypeOptions().setOption('basemap', 'nuts-0')
    await flushPromises()
    finishFirst(WORLD)
    await flushPromises()
    expect(availableKeys.value).toEqual(['nuts'])
  })

  it('matches against an uploaded basemap', async () => {
    useMapLayers().addLayer('geometry', 'districts', { topojson: TOPOJSON })
    useChartTypeOptions().setOption('basemap', 'geometry:districts')
    const { matchedCount, availableKeys } = await matchRows([['North', '1'], ['South', '2']])
    expect(matchedCount.value).toBe(1)
    expect(availableKeys.value).toEqual(['name'])
    expect(loadBasemap).not.toHaveBeenCalled()
  })

  it('reports rows with the same label as duplicates', async () => {
    const { result } = await matchRows([['France', '1'], ['France', '2']])
    expect(result.value?.unmatched).toEqual([])
    expect(result.value?.duplicates).toEqual(['France'])
  })

  it('renames a row in the table and in the chart data', async () => {
    const { renameRow, result } = await matchRows([['Frnc', '40%'], ['Japan', '2']])
    renameRow('Frnc', 'France')
    expect(useDataTable().rows.value).toEqual([['France', '40%'], ['Japan', '2']])
    expect(useChartConfig()._base.data.value).toBe('series = "Rate"\n"France" = 40%\n"Japan" = 2')
    expect(result.value?.unmatched).toEqual([])
  })

  it('keeps the column the regions are colored by when a row is renamed', async () => {
    useDslSync().applyDsl('chart map {\ndata {\nseries = "Rate"\n"Frnc" = 5\n"Japan" = 7\n}\nregions {\nvalue = "Rate"\n}\n}')
    const { renameRow } = useRegionMatch()
    await flushPromises()
    renameRow('Frnc', 'France')
    expect(useChartConfig()._base.data.value).toBe('series = "Rate"\n"France" = 5\n"Japan" = 7')
    expect(useMapLayers().getLayer('regions')?.props.value).toBe('Rate')
    expect(useMapColumns().columns.value).toEqual(['Rate'])
  })

  it('keeps the column name of a scene when a row is renamed', async () => {
    const { scenes, add, update, setActive } = useScenes()
    add()
    update(0, { data: 'series = "Rate"\n"Frnc" = 1' })
    setActive(0)
    const { renameRow } = await matchRows([['Japan', '3']])
    renameRow('Frnc', 'France')
    expect(scenes.value[0].data).toBe('series = "Rate"\n"France" = 1')
  })

  it('renames a row of the scene that brings its own data, and leaves the chart data alone', async () => {
    const { scenes, add, update, setActive } = useScenes()
    add()
    add()
    update(0, { data: '"Frnc" = 1' })
    setActive(1)
    const { renameRow, result } = await matchRows([['Frnc', '3']])
    renameRow('Frnc', 'France')
    expect(scenes.value.map(scene => scene.data)).toEqual(['"France" = 1', undefined])
    expect(useChartConfig()._base.data.value).toBe('series = "Rate"\n"Frnc" = 3')
    expect(result.value?.unmatched).toEqual([])
  })

  it('renames the source of a transformed table, and suggests nothing for a label a transform wrote', async () => {
    loadRows([['x', 'Frnc', '1'], ['y', 'atlantis', '2']], ['Code', 'Country', 'Rate'])
    const { addStep } = useDataTransforms()
    addStep(TransformType.HideColumns, { columns: 'Code' })
    const { renameRow, canRename, suggestions, result } = useRegionMatch()
    await flushPromises()
    renameRow('Frnc', 'France')
    expect(useDataTable().rows.value[0]).toEqual(['x', 'France', '1'])

    addStep(TransformType.Parse, { column: 'Country', operation: 'uppercase' })
    await flushPromises()
    expect(result.value?.unmatched).toEqual(['ATLANTIS'])
    expect(canRename('ATLANTIS')).toBe(false)
    expect(suggestions('ATLANTIS')).toEqual([])
  })

  it('leaves a row off the map in the active scene only', async () => {
    const { add, setActive } = useScenes()
    add()
    setActive(0)
    const { leaveOff, result } = await matchRows([['France', '1'], ['Atlantis', '2']])
    leaveOff('Atlantis')
    await nextTick()
    expect(result.value?.unmatched).toEqual([])
    setActive(-1)
    await nextTick()
    expect(result.value?.unmatched).toEqual(['Atlantis'])
  })

  it('undoing a rename restores the table too', async () => {
    useChartSession().newChart()
    useChartConfig().chartType.value = ChartType.Map
    const { renameRow } = await matchRows([['Frnc', '1']])
    const { undo } = useChartHistory()
    await nextTick()
    renameRow('Frnc', 'France')
    await nextTick()
    undo()
    await nextTick()
    expect(useChartConfig()._base.data.value).toBe('series = "Rate"\n"Frnc" = 1')
    expect(useDataTable().rows.value).toEqual([['Frnc', '1']])
    expect(useDataTable().columns.value).toEqual(['Country', 'Rate'])
  })

  it('undoing never writes the data of a scene into the table', async () => {
    useChartSession().newChart()
    useChartConfig().chartType.value = ChartType.Map
    await matchRows([['France', '1']])
    const { add, update, setActive } = useScenes()
    add()
    update(0, { data: '"Japan" = 2' })
    const { undo } = useChartHistory()
    setActive(0)
    await nextTick()
    setActive(-1)
    await nextTick()
    undo()
    await nextTick()
    expect(useDataTable().rows.value).toEqual([['France', '1']])
  })
})

describe('useRawCountsWarning', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useMapLayers()
    useChartConfig().chartType.value = ChartType.Map
  })

  it('warns about raw counts and not about rates', () => {
    loadRows([['France', '68000000'], ['Japan', '124000000']], ['Country', 'Population'])
    const warning = useRawCountsWarning()
    expect(warning.value).toContain('Normalize the values')
    loadRows([['France', '12'], ['Japan', '14']], ['Country', 'Birth rate'])
    expect(warning.value).toBeUndefined()
  })

  it('does not read the rows left off the map', () => {
    loadRows([['France', '12'], ['World', '8000000']], ['Country', 'Amount'])
    const warning = useRawCountsWarning()
    expect(warning.value).toContain('Normalize the values')
    useChartTypeOptions().setOption('leaveOff', 'World')
    expect(warning.value).toBeUndefined()
  })

  it('reads a column whose name has quotes, and a chart without data', () => {
    const warning = useRawCountsWarning()
    expect(warning.value).toBeUndefined()
    loadRows([['France', '68000000', '1']], ['Country', 'The "total"', 'Rate'])
    useMapLayers().setLayerProp('regions', undefined, 'value', 'The "total"')
    expect(warning.value).toContain('Normalize the values')
  })
})
