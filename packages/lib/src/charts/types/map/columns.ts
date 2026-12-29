import type { ChartData, LayerConfig } from '../../types'
import { looksLikeNumber } from '../../number-parse'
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

/** Numbers written in a way the charts cannot read, such as "3,14", are no categories, unless the layer asks for them. */
export function hasUnreadNumbers(cells: (number | string | undefined)[], { props }: LayerConfig): boolean {
  const texts = cells.filter(cell => typeof cell === 'string')
  const isUnread = texts.length > 0 && texts.every(looksLikeNumber)
  return isUnread && props.scale !== 'categorical'
}
