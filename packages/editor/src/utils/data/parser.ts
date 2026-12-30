import type { TransformResult } from '@blueprint-chart/lib'
import {
  cleanNumericValue,
  detectColumnTypes,
  isDateValue,
  isNumberValue,
  parseBpcData,
} from '@blueprint-chart/lib'

export type { ColumnType } from '@blueprint-chart/lib'
export { cleanNumericValue, detectColumnTypes, isDateValue, isNumberValue, parseBpcData }

export type ParsedData = TransformResult

export function detectDelimiter(raw: string): string {
  const firstLine = raw.split('\n')[0] ?? ''
  const tabs = (firstLine.match(/\t/g) ?? []).length
  const commas = (firstLine.match(/,/g) ?? []).length
  return tabs >= commas ? '\t' : ','
}

function splitRow(line: string, delimiter: string): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map(c => c.trim())
  }

  const cells: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      }
      else {
        inQuotes = !inQuotes
      }
    }
    else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim())
      current = ''
    }
    else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

export interface ParseDelimitedOptions {
  firstRowIsHeader?: boolean
  delimiter?: 'auto' | ',' | '\t' | ';' | '|'
  decimalSeparator?: '.' | ','
  trimWhitespace?: boolean
}

export function serializeDelimited(columns: string[], rows: string[][], delimiter: string = '\t'): string {
  const escape = (cell: string) => {
    if (delimiter === '\t') {
      return cell
    }
    if (cell.includes(delimiter) || cell.includes('"') || cell.includes('\n')) {
      return `"${cell.replace(/"/g, '""')}"`
    }
    return cell
  }
  const header = columns.map(escape).join(delimiter)
  const body = rows.map(row => row.map(escape).join(delimiter))
  return [header, ...body].join('\n')
}

type DecimalSeparator = NonNullable<ParseDelimitedOptions['decimalSeparator']>

const DECIMAL_COMMA = /^-?\d+,\d+%?$/

// Groups of two digits are the Indian way of writing "12,34,567". A leading
// zero, as in "0,125", can only be a decimal.
const GROUPED_NUMBER: Record<DecimalSeparator, RegExp> = {
  '.': /^-?[1-9]\d{0,2}(,\d{2,3})*,\d{3}(\.\d+)?%?$/,
  ',': /^-?[1-9]\d{0,2}(\.\d{2,3})*\.\d{3}(,\d+)?%?$/,
}

const GROUP_SEPARATOR: Record<DecimalSeparator, string> = { '.': ',', ',': '.' }

const CURRENCY_SIGN = /^([-+]?)[$€£¥₹]\s*|\s*[$€£¥₹]$/g

/** Leaves the digits of a number: "$1,234" becomes "1234". */
function removeGroups(cell: string, decimalSeparator: DecimalSeparator): string {
  const amount = cell.replace(CURRENCY_SIGN, '$1')
  const isGrouped = GROUPED_NUMBER[decimalSeparator].test(amount)
  return isGrouped ? amount.replaceAll(GROUP_SEPARATOR[decimalSeparator], '') : amount
}

function toDecimalPoint(cell: string, decimalSeparator: DecimalSeparator): string {
  const hasDecimalComma = decimalSeparator === ',' && DECIMAL_COMMA.test(cell)
  return hasDecimalComma ? cell.replace(',', '.') : cell
}

/** One cell that the chosen separators cannot read means they are the wrong ones: the column stays as written. */
function isGroupedColumn(cells: string[], decimalSeparator: DecimalSeparator): boolean {
  const filled = cells.filter(cell => cell.length > 0)
  const ungrouped = filled.map(cell => removeGroups(cell, decimalSeparator))
  const hasGroups = ungrouped.some((cell, i) => cell !== filled[i])
  const separator = GROUP_SEPARATOR[decimalSeparator]
  const isReadable = (cell: string) => !cell.includes(separator) && isNumberValue(toDecimalPoint(cell, decimalSeparator))
  return hasGroups && ungrouped.every(isReadable)
}

export function parseDelimited(raw: string, options?: ParseDelimitedOptions): ParsedData {
  const opts = options ?? {}
  const shouldTrim = opts.trimWhitespace !== false
  const lines = raw.split('\n').filter(l => l.trim().length > 0)

  if (lines.length === 0) {
    return { columns: [], rows: [], columnTypes: [] }
  }

  const delimiter = opts.delimiter && opts.delimiter !== 'auto'
    ? opts.delimiter
    : detectDelimiter(raw)

  const firstRowIsHeader = opts.firstRowIsHeader !== false

  let columns: string[]
  let rows: string[][]

  if (firstRowIsHeader) {
    columns = splitRow(lines[0], delimiter)
    rows = lines.slice(1).map(line => splitRow(line, delimiter))
  }
  else {
    const firstRow = splitRow(lines[0], delimiter)
    columns = firstRow.map((_, i) => `Column ${i + 1}`)
    rows = lines.map(line => splitRow(line, delimiter))
  }

  if (shouldTrim) {
    columns = columns.map(c => c.trim())
    rows = rows.map(r => r.map(c => c.trim()))
  }

  // Clean comparison/approximation prefixes (e.g. "<1" → "1", "~50" → "50")
  rows = rows.map(r => r.map(cleanNumericValue))

  const decimalSeparator = opts.decimalSeparator ?? '.'
  const grouped = columns.map((_, ci) => isGroupedColumn(rows.map(r => r[ci] ?? ''), decimalSeparator))
  rows = rows.map(r => r.map((cell, ci) => grouped[ci] ? removeGroups(cell, decimalSeparator) : cell))

  rows = rows.map(r => r.map(cell => toDecimalPoint(cell, decimalSeparator)))

  // "1,234" becomes "1234", which would read as a year.
  const detectedTypes = detectColumnTypes(columns, rows)
  const columnTypes = detectedTypes.map((type, ci) => grouped[ci] ? 'number' : type)

  return { columns, rows, columnTypes }
}
