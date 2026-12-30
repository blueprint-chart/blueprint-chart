import { columnValues, mergeLayers, numericColumns, parseData } from '@blueprint-chart/lib'
import type { ChartData, LayerConfig } from '@blueprint-chart/lib'
import { withProp, type LayerProps } from './layers'
import { joinOverrides, splitOverrides } from './sceneLayers'

/** The chart or one of its scenes. A scene without data has that of the frame before it. */
export interface DataFrame {
  layers?: LayerConfig[]
  previousData?: string
  data?: string
}

/** The prop with the column a layer shows, by kind. */
const COLUMN_PROPS = new Map([['regions', 'value'], ['symbols', 'size']])

/** Empty for data with a single column: an unset value reads it, even after new data renames it. */
export function defaultColumn(data: ChartData, { lon, lat }: LayerProps = {}): string {
  const hasSeveralColumns = (data.series?.length ?? 0) > 1
  const columns = hasSeveralColumns ? numericColumns(data) : []
  return columns.find(name => name !== lon && name !== lat) ?? ''
}

function readData(data: string): ChartData | undefined {
  return data ? parseData(data) : undefined
}

/** Turning the header into a row, or back, only changes the start of a column. */
function endsAlike(cells: unknown[] = [], otherCells: unknown[] = []): boolean {
  const length = Math.min(cells.length, otherCells.length)
  const end = cells.slice(-length)
  const otherEnd = otherCells.slice(-length)
  return length > 0 && end.every((cell, index) => cell === otherEnd[index])
}

/** The name the new data gives to a column that kept its place and its cells. */
function renamedColumn(column: string, previousData: ChartData, data: ChartData): string | undefined {
  const { series: previousSeries = [] } = previousData
  const { series = [] } = data
  const index = previousSeries.findIndex(({ name }) => name === column)
  const name = series[index]?.name
  if (!name || series.length !== previousSeries.length || !endsAlike(previousData.labels, data.labels)) {
    return undefined
  }
  const previousCells = columnValues(previousData, column)
  const cells = columnValues(data, name)
  return endsAlike(previousCells, cells) ? name : undefined
}

/** The column to show in the new data. One the previous data lacked too may come from a transform, or be a typo, so it stays. */
function followColumn(column: string, props: LayerProps, previousData?: ChartData, data?: ChartData): string {
  if (!column || !data || columnValues(data, column)) {
    return column
  }
  if (!previousData) {
    return defaultColumn(data, props)
  }
  const wasThere = columnValues(previousData, column) !== undefined
  return wasThere ? renamedColumn(column, previousData, data) ?? defaultColumn(data, props) : column
}

/** Points the layers of each frame at another column when the new data no longer has theirs. */
export function followData(frames: DataFrame[]): (LayerConfig[] | undefined)[] {
  let previousData: ChartData | undefined
  let data: ChartData | undefined
  let previousLayers: LayerConfig[] = []
  let inherited: LayerConfig[] = []

  function followLayer(layer: LayerConfig, index: number): LayerConfig {
    const key = COLUMN_PROPS.get(layer.kind)
    if (!key) {
      return layer
    }
    const { props } = previousLayers[index]
    const previousColumn = String(props[key] ?? '')
    const column = followColumn(previousColumn, props, previousData, data)
    const inheritedColumn = String(inherited[index]?.props[key] ?? '')
    const ownColumn = String(layer.props[key] ?? inheritedColumn)
    if (ownColumn === column) {
      return layer
    }
    const isInherited = column === inheritedColumn
    const nextProps = isInherited ? withProp(layer.props, key, undefined) : { ...layer.props, [key]: column }
    return { ...layer, props: nextProps }
  }

  return frames.map((frame) => {
    const own = frame.layers ?? []
    previousData = frame.previousData === undefined ? previousData : readData(frame.previousData)
    data = frame.data === undefined ? data : readData(frame.data)
    previousLayers = mergeLayers(previousLayers, own)
    const overrides = splitOverrides(inherited, own)
    const followed = overrides.map(followLayer)
    const isChanged = followed.some((layer, index) => layer !== overrides[index])
    const layers = isChanged ? joinOverrides(followed, inherited.length) : frame.layers
    inherited = mergeLayers(inherited, layers ?? [])
    return layers
  })
}
