import type { ChartData } from '../../types'
import { UNNAMED_COLUMN } from '../../parse-data'

/** A column by name from series or textColumns. No name: the first series (or `data.values`). Unknown name: undefined. */
export function columnValues(data: ChartData, name: string | number | undefined): (number | string | undefined)[] | undefined {
  const requested = String(name ?? '')
  if (!data.series) {
    const isOnlyColumn = !requested || requested === UNNAMED_COLUMN
    return isOnlyColumn ? data.values : undefined
  }
  const columnName = requested || data.series[0]?.name
  // A text column is also listed in `series`, with nothing but holes.
  const columns = [...data.textColumns ?? [], ...data.series]
  return columns.find(column => column.name === columnName)?.values
}
