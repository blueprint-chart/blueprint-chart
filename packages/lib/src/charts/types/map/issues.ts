import * as d3 from 'd3'
import type { ChartData, LayerConfig } from '../../types'
import { basemapIssue } from './basemaps'
import { isPlacedByLonLat, isPlacedByName, isVisible, layersOf, type MapConfig } from './config'
import { columnIssue, geometryIssue, geometryNames, type ReferenceIssue } from './references'

/** Without a layer, the issue is in the options of the chart. */
export interface MapIssue extends ReferenceIssue {
  layer?: LayerConfig
}

type IssueSource = Pick<MapConfig, 'basemap' | 'layers'> & { data: ChartData }

/** Only the first visible layer of these kinds is drawn. */
const SINGLE_KINDS = ['regions', 'inset']

export function noPositionMessage(marker: string): string {
  return `Marker "${marker}" has no valid position`
}

function placementColumns(layer: LayerConfig): string[] {
  if (isPlacedByLonLat(layer)) {
    return ['lon', 'lat']
  }
  // Without a place column, the row labels are the places.
  return isPlacedByName(layer) && layer.props.place ? ['place'] : []
}

function symbolColumnIssue(data: ChartData, layer: LayerConfig, key: string): ReferenceIssue | undefined {
  if (layer.props[key]) {
    return columnIssue(data, layer, key)
  }
  // By default a symbol is sized by the first column, which may well be a longitude here.
  return isPlacedByLonLat(layer) ? { code: 'missing-column', key, message: `Symbols need a ${key} column` } : undefined
}

/** What keeps a symbols layer from being drawn at all. */
export function requiredColumnIssue(data: ChartData, layer: LayerConfig): ReferenceIssue | undefined {
  const keys = [...placementColumns(layer), 'size']
  const issues = keys.map(key => symbolColumnIssue(data, layer, key))
  return issues.find(issue => issue !== undefined)
}

/** On the other layers, `color` is a color. */
function colorColumnIssue(data: ChartData, layer: LayerConfig): ReferenceIssue | undefined {
  const issue = columnIssue(data, layer, 'color')
  const color = String(layer.props.color)
  if (!issue || !d3.color(color)) {
    return issue
  }
  const suggestion = color.startsWith('#') ? undefined : issue.suggestion
  const message = `"${color}" is a color, but the color of symbols is a column. To set the color, use colors on the chart`
  return { code: 'color-not-a-column', key: 'color', message, suggestion }
}

/** What a symbols layer is drawn without. */
export function styleColumnIssues(data: ChartData, layer: LayerConfig): ReferenceIssue[] {
  const colorIssue = layer.props.color ? colorColumnIssue(data, layer) : undefined
  const angleIssue = layer.props.angle ? columnIssue(data, layer, 'angle') : undefined
  return [colorIssue, angleIssue].filter(issue => issue !== undefined)
}

export function shapeIssue(layers: LayerConfig[], { kind, target, props }: LayerConfig): ReferenceIssue | undefined {
  if (props.geometry) {
    return geometryIssue(layers, String(props.geometry))
  }
  const isPath = kind === 'path'
  if (!isPath && target) {
    return undefined
  }
  const message = isPath ? 'A path needs a geometry' : 'An area needs a region or a geometry'
  const [defined] = geometryNames(layers)
  const hint = defined && `Add geometry = "${defined}"`
  return { code: 'missing-geometry', key: 'geometry', message, hint }
}

/** A position that cannot be read is reported with the other values of the marker. */
function positionIssue({ target = '', props }: LayerConfig): ReferenceIssue | undefined {
  const position = String(props.at ?? '').trim()
  if (position) {
    return undefined
  }
  return { code: 'missing-position', key: 'at', message: noPositionMessage(target), hint: 'Add at = "longitude,latitude"' }
}

function layerIssues({ data, layers }: IssueSource, layer: LayerConfig): (ReferenceIssue | undefined)[] {
  switch (layer.kind) {
    case 'regions': return [columnIssue(data, layer, 'value'), columnIssue(data, layer, 'pattern')]
    case 'symbols': return [requiredColumnIssue(data, layer), ...styleColumnIssues(data, layer)]
    case 'marker': return [positionIssue(layer)]
    case 'area':
    case 'path': return [shapeIssue(layers, layer)]
    case 'inset': return [basemapIssue(layers, String(layer.props.basemap ?? ''))]
    default: return []
  }
}

/** The names that lead to nothing in one state of a map, as far as they can be told without downloading its files. */
export function mapIssues(source: IssueSource): MapIssue[] {
  const { basemap, layers } = source
  const drawn = layers.filter((layer) => {
    const isHiddenByFirst = SINGLE_KINDS.includes(layer.kind) && layersOf(source, layer.kind)[0] !== layer
    return isVisible(layer) && !isHiddenByFirst
  })
  const found = drawn.flatMap(layer => layerIssues(source, layer).map(issue => issue && { ...issue, layer }))
  return [basemapIssue(layers, basemap), ...found].filter(issue => issue !== undefined)
}
