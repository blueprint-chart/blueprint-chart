import { classifyIntent } from './intent'
import { resolveCell, type RawRec } from './decisionTable'
import { shapeOf } from './shape'
import { CHART_LABELS, type ChartRecommendation, type ColumnType, type Intent } from './types'

export type { ChartRecommendation, ColumnType, RecommendationFitness } from './types'
export type { Intent, ShapeSignature } from './types'

const MAP_REASON = 'The first column holds places, so a map shows where the values are'

/** A goal says more than the data, so a map only comes first without one. */
function withMap(recs: RawRec[], intent: Intent): RawRec[] {
  if (intent !== 'none') {
    return [...recs, { type: 'map', fitness: 'good', reason: MAP_REASON }]
  }
  const others = recs.map((rec): RawRec => rec.fitness === 'best' ? { ...rec, fitness: 'good' } : rec)
  return [{ type: 'map', fitness: 'best', reason: MAP_REASON }, ...others]
}

/** `hasPlaces`: the first column holds places that a basemap has. */
export function recommendCharts(
  columnTypes: ColumnType[],
  rowCount: number,
  goal?: string,
  hasPlaces = false,
): ChartRecommendation[] {
  if (columnTypes.length === 0) {
    return []
  }
  const shape = shapeOf(columnTypes, rowCount)
  const intent = classifyIntent(goal)
  const cell = resolveCell(shape, intent, rowCount)
  const recs = hasPlaces ? withMap(cell, intent) : cell
  return recs.map(raw => ({
    chartType: raw.type,
    label: CHART_LABELS[raw.type] ?? raw.type,
    fitness: raw.fitness,
    reason: raw.reason,
  }))
}
