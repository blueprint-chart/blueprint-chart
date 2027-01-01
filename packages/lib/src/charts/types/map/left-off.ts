import { quoteDslString, splitTopLevelCommas, unquoteDslString } from '../../../dsl/quoting'
import type { ChartData } from '../../types'

/** What the parser adds to a label that repeats an earlier one. */
export const REPEAT_NUMBER = / \(\d+\)$/
/** Commas, quotes, brackets and outer spaces have a meaning in a list. */
const PLAIN_LABEL = /^[^\s",()\\]+( [^\s",()\\]+)*$/

/** The labels that `leaveOff` names. */
export function leftOffLabels(leaveOff = ''): string[] {
  return leaveOff === '' ? [] : splitTopLevelCommas(leaveOff).map(unquoteDslString)
}

/** `leaveOff` with one more row. */
export function addLeftOff(leaveOff: string, label: string): string {
  const entry = PLAIN_LABEL.test(label) ? label : quoteDslString(label)
  return leaveOff === '' ? entry : `${leaveOff},${entry}`
}

/** The data without the rows that `leaveOff` names. A name stands for every row that repeats it. */
export function withoutLeftOff(data: ChartData, leaveOff?: string): ChartData {
  const leftOff = new Set(leftOffLabels(leaveOff))
  if (leftOff.size === 0) {
    return data
  }
  const { labels, values, series, textColumns } = data
  const ownLabels = new Set(labels)
  const isKept = labels.map((label) => {
    const name = label.replace(REPEAT_NUMBER, '')
    const isRepeatLeftOff = ownLabels.has(name) && leftOff.has(name)
    return !leftOff.has(label) && !isRepeatLeftOff
  })
  const keepRows = <T>(cells: T[]): T[] => cells.filter((_, row) => isKept[row])
  return {
    labels: keepRows(labels),
    values: keepRows(values),
    ...(series && { series: series.map(column => ({ ...column, values: keepRows(column.values) })) }),
    ...(textColumns && { textColumns: textColumns.map(column => ({ ...column, values: keepRows(column.values) })) }),
  }
}
