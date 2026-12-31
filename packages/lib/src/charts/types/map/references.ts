import { nearest } from '../../../dsl/suggest'
import type { ChartData, LayerConfig } from '../../types'
import { columnNames } from '../scatter/issues'
import { columnValues } from './columns'

/** A name in the chart that leads to nothing, or one that is missing. */
export interface ReferenceIssue {
  code: string
  /** The property at fault. */
  key: string
  message: string
  /** A name to write instead. */
  suggestion?: string
  /** What to do when there is no name to replace. Too long for the notice on the map. */
  hint?: string
}

/** What the map says about an issue. */
export function noticeText({ message, suggestion }: ReferenceIssue): string {
  return suggestion ? `${message}. Did you mean "${suggestion}"?` : message
}

export function columnIssue(data: ChartData, { props }: LayerConfig, key: string): ReferenceIssue | undefined {
  const name = String(props[key] ?? '')
  if (columnValues(data, name)) {
    return undefined
  }
  const suggestion = nearest(name, columnNames(data))
  return { code: 'unknown-column', key, message: `Column "${name}" not found`, suggestion }
}

export function geometryNames(layers: LayerConfig[]): string[] {
  const geometries = layers.filter(({ kind }) => kind === 'geometry')
  return geometries.flatMap(({ target }) => target ? [target] : [])
}

export function geometryIssue(layers: LayerConfig[], name: string): ReferenceIssue | undefined {
  const names = geometryNames(layers)
  if (names.includes(name)) {
    return undefined
  }
  const suggestion = nearest(name, names)
  return { code: 'unknown-geometry', key: 'geometry', message: `Geometry "${name}" is not defined`, suggestion }
}
