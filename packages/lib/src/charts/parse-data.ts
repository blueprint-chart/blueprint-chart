import type { ChartData } from './types'
import { parseNumericCell } from './number-parse'
import { splitTopLevelCommas, unescapeDslString, unquoteDslString } from '../dsl/quoting'

// A quoted label, escapes included, so `"5\" pipe"` reads as one label instead
// of terminating at the inner quote.
const LABEL = '"((?:[^"\\\\]|\\\\.)*)"'
const NEW_ROW = new RegExp(`^${LABEL}\\s*=\\s*(.+)$`)
const OLD_ROW = new RegExp(`^${LABEL}\\s*=\\s*"([^"]*)"$`)
const SINGLE_ROW = new RegExp(`^${LABEL}\\s*=\\s*(.+)$`)

/**
 * Number a label that repeats an earlier one: `Alpha`, `Alpha (2)`, `Alpha (3)`.
 *
 * Every consumer reads a label as its row's identity — band-scale domains,
 * data-join keys, `labels.indexOf(...)` lookups — so rows sharing a label used
 * to collapse into the first one and the rest vanished from the chart with no
 * error and no visual cue (#22). Numbering keeps every row and shows the author
 * which ones were duplicated. A name already taken by a literal label is
 * skipped, so the numbering cannot collide its way back into a lost row.
 */
export function numberRepeatedLabels(labels: string[]): string[] {
  const used = new Set<string>()
  return labels.map((label) => {
    let unique = label
    for (let n = 2; used.has(unique); n++) {
      unique = `${label} (${n})`
    }
    used.add(unique)
    return unique
  })
}

function detectTextColumns(names: string[], rows: { cells: string[] }[]): NonNullable<ChartData['textColumns']> {
  return names.flatMap((name, s) => {
    const cells = rows.map(row => row.cells[s]?.trim() ?? '')
    const filled = cells.filter(cell => unquoteDslString(cell) !== '')
    const isText = filled.length > 0 && filled.every(cell => parseNumericCell(cell) === undefined)
    return isText ? [{ name, values: cells.map(cell => unquoteDslString(cell) || undefined) }] : []
  })
}

/** Name the table gives to the column of data typed without a `series` row. */
export const UNNAMED_COLUMN = 'value'

export interface SeriesRow {
  cells: string[]
  label: string
  legacy: boolean
}

export function readSeriesRows(lines: string[]): SeriesRow[] {
  const rows: SeriesRow[] = []
  for (let i = 1; i < lines.length; i++) {
    // Legacy format: "Label" = "40,44,42". New format: "Label" = 40,44,42
    const matchOld = lines[i].match(OLD_ROW)
    const match = matchOld ?? lines[i].match(NEW_ROW)
    if (match) {
      rows.push({
        cells: splitTopLevelCommas(match[2]),
        label: unescapeDslString(match[1]),
        legacy: matchOld !== null,
      })
    }
  }
  return rows
}

/** A legacy row lost its quotes and was split on commas. With a single series, it is one quoted cell. */
function withSingleCell(row: SeriesRow): SeriesRow {
  const content = row.cells.join(',')
  return row.legacy ? { ...row, cells: [`"${content}"`] } : row
}

function isNumberOrEmpty(cell: string): boolean {
  return cell.trim() === '' || parseNumericCell(cell) !== undefined
}

function isGroupedNumber(row: SeriesRow): boolean {
  const content = row.cells.join(',')
  return /^-?[1-9]\d{0,2}(,\d{3})+$/.test(content)
}

function areShortNumberLists(rows: SeriesRow[], columnCount: number): boolean {
  const hasSeveralCells = rows.some(row => row.cells.length > 1)
  if (!hasSeveralCells || rows.every(isGroupedNumber)) {
    return false
  }
  return rows.every(row => row.legacy && row.cells.length < columnCount && row.cells.every(isNumberOrEmpty))
}

export function splitDataLines(raw: string): string[] {
  return raw.split('\n').map(l => l.trim()).filter(Boolean)
}

export function readSeriesTable(lines: string[]): { names: string[], rows: SeriesRow[] } | undefined {
  const seriesMatch = lines[0]?.match(/^series\s*=\s*(.+)$/)
  if (!seriesMatch) {
    return undefined
  }
  const segments = splitTopLevelCommas(seriesMatch[1].trim())
  const rows = readSeriesRows(lines)
  // New format: series = "A","B","C", individually quoted names.
  // Legacy format: series = "A,B,C", one quoted string listing the columns,
  // spelled exactly like a single name containing a comma. Only the legacy
  // value rows tell the two apart, so require one with as many cells, or
  // nothing but short lists of numbers, before splitting:
  // `series = "Paris, France"` on its own stays one series.
  const names = segments.map(unquoteDslString)
  if (names.length > 1) {
    return { names, rows }
  }
  const listed = names[0].split(',').map(name => name.trim())
  const hasFullRow = rows.some(row => row.legacy && row.cells.length === listed.length)
  const isList = listed.length > 1 && (hasFullRow || areShortNumberLists(rows, listed.length))
  return isList ? { names: listed, rows } : { names, rows: rows.map(withSingleCell) }
}

export function parseData(raw: string): ChartData {
  const lines = splitDataLines(raw)
  const labels: string[] = []
  const values: (number | undefined)[] = []

  // Check for multi-series header
  const table = readSeriesTable(lines)
  if (table) {
    const { names: seriesNames, rows } = table
    const seriesValues: (number | undefined)[][] = seriesNames.map(() => [])

    for (const row of rows) {
      labels.push(row.label)
      for (let s = 0; s < seriesNames.length; s++) {
        seriesValues[s].push(parseNumericCell(row.cells[s]))
      }
    }

    const series = seriesNames.map((name, i) => ({
      name,
      // Cast preserves the ChartData.values: number[] contract while keeping
      // `undefined` holes for missing cells; consumer code coalesces with `?? 0`.
      values: seriesValues[i] as number[],
    }))

    // values array uses first series for single-series charts
    const textColumns = detectTextColumns(seriesNames, rows)
    return {
      labels: numberRepeatedLabels(labels),
      values: (seriesValues[0] ?? []) as number[],
      series,
      ...(textColumns.length && { textColumns }),
    }
  }

  // Single-series format
  for (const line of lines) {
    const match = line.match(SINGLE_ROW)
    if (match) {
      labels.push(unescapeDslString(match[1]))
      values.push(parseNumericCell(match[2]))
    }
  }

  return { labels: numberRepeatedLabels(labels), values: values as number[] }
}
