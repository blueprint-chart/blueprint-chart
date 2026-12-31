import { quoteDslString, splitTopLevelCommas, unquoteDslString } from '../../../dsl/quoting'
import type { ChartData } from '../../types'

/** What the parser adds to a label that repeats an earlier one. */
export const REPEAT_NUMBER = / \(\d+\)$/
/** Commas, quotes, brackets and outer spaces have a meaning in a list. */
const PLAIN_LABEL = /^[^\s",()\\]+( [^\s",()\\]+)*$/

function readLabels(leaveOff: string): string[] {
  return leaveOff === '' ? [] : splitTopLevelCommas(leaveOff).map(unquoteDslString)
}

/** Whether `leaveOff` names this row. A name stands for every row that repeats it. */
export function isLeftOff(label: string, leaveOff = ''): boolean {
  const labels = readLabels(leaveOff)
  const name = label.replace(REPEAT_NUMBER, '')
  return labels.includes(label) || labels.includes(name)
}

/** `leaveOff` with one more row. */
export function addLeftOff(leaveOff: string, label: string): string {
  const entry = PLAIN_LABEL.test(label) ? label : quoteDslString(label)
  return leaveOff === '' ? entry : `${leaveOff},${entry}`
}

/** The data without the rows that `leaveOff` names. */
export function withoutLeftOff(data: ChartData, leaveOff = ''): ChartData {
  const { labels, values, series, textColumns } = data
  const isKept = labels.map(label => !isLeftOff(label, leaveOff))
  const keepRows = <T>(cells: T[]): T[] => cells.filter((_, row) => isKept[row])
  return {
    labels: keepRows(labels),
    values: keepRows(values),
    ...(series && { series: series.map(column => ({ ...column, values: keepRows(column.values) })) }),
    ...(textColumns && { textColumns: textColumns.map(column => ({ ...column, values: keepRows(column.values) })) }),
  }
}
