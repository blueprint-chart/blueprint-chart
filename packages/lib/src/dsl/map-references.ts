import { readMapConfig } from '../charts/types/map/config'
import { mapIssues, type MapIssue } from '../charts/types/map/issues'
import type { ChartOptions, LayerConfig } from '../charts/types'
import { ChartType } from '../enums'
import { astToDefinition } from '../render/ast-to-definition'
import { mergeLayers, resolveScene, resolveScenes } from '../render/resolve-scene'
import type { ResolvedChartState } from '../render/types'
import type { ChartNode, LayerNode, PropertyNode, SceneNode } from './types'
import type { ValidationIssue } from './validate'

/** Where something is written. */
interface Origin {
  path: string
  line?: number
  /** 0 for the chart, then 1 for its first scene. */
  block: number
}

/** A layer with the origin of each property instead of its value. */
interface LayerOrigin extends Pick<LayerConfig, 'kind' | 'target'> {
  props: Record<string, Origin>
  self: Origin
}

const COLUMN_CODES = ['unknown-column', 'missing-column', 'color-not-a-column']

function propertyOrigins(properties: PropertyNode[], basePath: string, block: number): Record<string, Origin> {
  const entries = properties.map(({ key, line }) => [key, { path: `${basePath}.${key}`, line, block }])
  return Object.fromEntries(entries)
}

function layerOrigins(layers: LayerNode[], basePath: string, block: number): LayerOrigin[] {
  return layers.map(({ kind, target, properties, line }, index) => {
    const position = layers.slice(0, index).filter(other => other.kind === kind).length
    const path = `${basePath}.${kind}[${position}]`
    const props = propertyOrigins(properties, path, block)
    return { kind, target: target ?? undefined, props, self: { path, line, block } }
  })
}

function toIssue({ code, message, suggestion, hint }: MapIssue, { path, line, block }: Origin, index: number): ValidationIssue {
  // Readers and authors see the chart itself as scene 1.
  const context = index > block ? `In scene ${index + 1}: ` : ''
  const advice = hint ? ` ${hint}.` : ''
  return { code, path, message: `${context}${message}.${advice}`, ...(suggestion && { suggestion }), line }
}

function stateIssues({ chartType, options, layers, data }: ResolvedChartState): MapIssue[] {
  if (chartType !== ChartType.Map) {
    return []
  }
  const { basemap } = readMapConfig(options as ChartOptions)
  return mapIssues({ basemap, layers, data })
}

/**
 * The names a map would report in a notice: basemaps, columns, geometries and
 * positions. Each one is reported once, where it is written, although the
 * scenes inherit it.
 */
export function mapReferenceIssues(ast: ChartNode): ValidationIssue[] {
  const definition = astToDefinition(ast)
  const states = [resolveScene(definition, undefined), ...resolveScenes(definition)]
  const blocks: (ChartNode | SceneNode)[] = [ast, ...ast.scenes]
  const isDataInScenes = ast.scenes.some(({ data }) => data)
  const found = new Map<string, ValidationIssue>()
  let chartOrigins: Record<string, Origin> = {}
  let layers: LayerOrigin[] = []
  let declared: Origin[] = []
  states.forEach((state, index) => {
    const { layers: ownLayers, properties } = blocks[index]
    const basePath = index === 0 ? 'chart' : `scene[${index - 1}]`
    const origins = layerOrigins(ownLayers, basePath, index)
    chartOrigins = { ...chartOrigins, ...propertyOrigins(properties, basePath, index) }
    layers = index === 0 ? origins : mergeLayers(layers, origins)
    const added = layers.slice(declared.length)
    declared = [...declared, ...added.map(({ self }) => self)]
    const isWaitingForData = isDataInScenes && state.data.labels.length === 0
    for (const issue of stateIssues(state)) {
      if (isWaitingForData && COLUMN_CODES.includes(issue.code)) {
        continue
      }
      const position = issue.layer ? state.layers.indexOf(issue.layer) : -1
      const origin = issue.layer ? layers[position].props[issue.key] ?? declared[position] : chartOrigins[issue.key]
      if (!found.has(origin.path)) {
        found.set(origin.path, toIssue(issue, origin, index))
      }
    }
  })
  return [...found.values()]
}
