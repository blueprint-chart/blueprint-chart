import type { ColumnType } from '../recommendations/types'
import type { ChartData } from '../charts/types'
import type { TransformResult } from './types'
import { stripDigitGroupSpaces } from '../charts/number-parse'
import { readSeriesTable, splitDataLines, UNNAMED_COLUMN } from '../charts/parse-data'
import { quoteDslString, unquoteDslString, unescapeDslString } from '../dsl/quoting'

const DATE_PATTERNS = [
  /^\d{4}-\d{2}-\d{2}$/,
  /^\d{4}-\d{2}$/,
  /^\d{4}$/,
  /^\d{1,2}\/\d{1,2}\/\d{2,4}$/,
  /^\d{1,2}-\d{1,2}-\d{2,4}$/,
  /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},?\s+\d{4}$/i,
  /^\d{4}\/\d{2}\/\d{2}$/,
  /^\d{4}\/\d{2}$/,
  /^Q[1-4]\s+\d{4}$/,
]

// Same label pattern as the canonical parser (parse-data.ts:7), so an escaped
// quote inside a label does not silently drop the row here but not there.
const ROW = /^"((?:[^"\\]|\\.)*)"\s*=\s*(.+)$/

export function isDateValue(value: string): boolean {
  if (!value) {
    return false
  }
  for (const pattern of DATE_PATTERNS) {
    if (pattern.test(value)) {
      // YYYY-MM and YYYY are valid date-like patterns but Date.parse may not handle them
      // so we accept them directly when the regex matches
      if (/^\d{4}(-\d{2})?$/.test(value) || /^\d{4}\/\d{2}$/.test(value) || /^Q[1-4]\s+\d{4}$/.test(value)) {
        return true
      }
      return !Number.isNaN(Date.parse(value))
    }
  }
  return false
}

/**
 * Strip comparison/approximation prefixes (<, >, ≤, ≥, ~) from numeric values.
 * Returns the cleaned string (e.g. "<1" → "1", "~50" → "50").
 * Non-numeric strings are returned unchanged.
 */
export function cleanNumericValue(value: string): string {
  const match = value.match(/^[<>≤≥~]\s*(.+)$/)
  if (match) {
    const inner = stripDigitGroupSpaces(match[1]).replace(/[,%$€£¥₹]/g, '').trim()
    if (inner.length > 0 && !Number.isNaN(Number(inner))) {
      return match[1].trim()
    }
  }
  return value
}

export function isNumberValue(value: string): boolean {
  if (!value) {
    return false
  }
  const cleaned = stripDigitGroupSpaces(cleanNumericValue(value)).replace(/[,%$€£¥₹]/g, '').trim()
  return cleaned.length > 0 && !Number.isNaN(Number(cleaned))
}

export function detectColumnTypes(columns: string[], rows: string[][]): ColumnType[] {
  return columns.map((_, ci) => {
    const values = rows.map(r => r[ci] ?? '').filter(v => v.length > 0)
    if (values.length === 0) {
      return 'string'
    }
    if (values.every(isDateValue)) {
      return 'date'
    }
    if (values.every(isNumberValue)) {
      return 'number'
    }
    return 'string'
  })
}

/** Read a `data { … }` body into the table the pipeline operates on. */
export function parseBpcData(raw: string): TransformResult {
  const lines = splitDataLines(raw)
  if (lines.length === 0) {
    return { columns: [], rows: [], columnTypes: [] }
  }

  const table = readSeriesTable(lines)
  if (table) {
    const columns = ['label', ...table.names]
    const rows = table.rows.map(({ label, cells }) => {
      const values = table.names.map((_, i) => unquoteDslString(cells[i] ?? ''))
      return [label, ...values]
    })
    return withTypes(columns, rows)
  }

  const columns = ['label', UNNAMED_COLUMN]
  const rows: string[][] = []
  for (const line of lines) {
    const match = line.match(ROW)
    if (match) {
      // Keep a trailing unit: stripping it here left serializeTableData nothing
      // to put back, so a Data pass silently rewrote `40%` as `40`.
      rows.push([unescapeDslString(match[1]), unquoteDslString(match[2])])
    }
  }
  return withTypes(columns, rows)
}

function withTypes(columns: string[], rows: string[][]): TransformResult {
  return { columns, rows, columnTypes: detectColumnTypes(columns, rows) }
}

function formatValue(v: string): string {
  if (/^-?\d+(\.\d+)?%?$/.test(v)) {
    return v
  }
  return quoteDslString(v)
}

/** Leaves the name out when the column has none, or when the rows would read back as several columns. */
function withColumnName(name: string | undefined, lines: string[]): string[] {
  if (!name || name === UNNAMED_COLUMN) {
    return lines
  }
  const named = [`series = ${quoteDslString(name)}`, ...lines]
  const table = readSeriesTable(named)
  return table?.names.length === 1 ? named : lines
}

export function serializeTableData(cols: string[], rows: string[][]): string {
  if (cols.length <= 2) {
    const lines = rows.map((row) => {
      const label = row[0] ?? ''
      const value = row[1] ?? ''
      return `${quoteDslString(label)} = ${formatValue(value)}`
    })
    const named = withColumnName(cols[1], lines)
    return named.join('\n')
  }

  const seriesNames = cols.slice(1)
  const header = `series = ${seriesNames.map(quoteDslString).join(',')}`
  const lines = rows.map((row) => {
    const label = row[0] ?? ''
    const values = row.slice(1).map(v => formatValue(v ?? '')).join(',')
    return `${quoteDslString(label)} = ${values}`
  })
  return [header, ...lines].join('\n')
}

/**
 * Rebuild a table from parsed chart data, for the steps that run on top of an
 * already-resolved chart (a scene's own transforms). Missing cells come back
 * empty so a hole stays a hole instead of reading as the string "undefined".
 */
export function chartDataToTable(data: ChartData): TransformResult {
  const cell = (v: number | undefined) => (v == null || !Number.isFinite(v) ? '' : String(v))
  const columns = ['label', ...(data.series ? data.series.map(s => s.name) : [UNNAMED_COLUMN])]
  const textByName = new Map(data.textColumns?.map(c => [c.name, c.values]))
  const seriesCell = (name: string, values: (number | undefined)[], i: number) =>
    textByName.has(name) ? (textByName.get(name)?.[i] ?? '') : cell(values[i])
  const rows = data.labels.map((label, i) => [
    label,
    ...(data.series ? data.series.map(s => seriesCell(s.name, s.values, i)) : [cell(data.values[i])]),
  ])
  return { columns, rows, columnTypes: detectColumnTypes(columns, rows) }
}
