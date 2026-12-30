import { parseData } from '../charts/parse-data'
import { parse } from '../dsl/parser'
import { chartDataToTable, parseBpcData, serializeTableData } from './table'

describe('parseBpcData', () => {
  it('keeps a row whose label is empty, like parseData does', () => {
    const result = parseBpcData('"" = 5\n"B" = 9')
    expect(result.rows).toEqual([['', '5'], ['B', '9']])
  })

  it('keeps an empty label in the series format', () => {
    const result = parseBpcData('series = "X","Y"\n"" = 1,2\n"B" = 3,4')
    expect(result.rows).toEqual([['', '1', '2'], ['B', '3', '4']])
  })
})

describe('the type of a column of four digits', () => {
  it.each([
    { cells: [2234, 8500, 4100], type: 'number' },
    { cells: [1950, 1999, 2010], type: 'date' },
  ])('is $type for $cells', ({ cells, type }) => {
    const rows = cells.map((cell, index) => `"Row ${index}" = ${cell}`)
    const { columnTypes } = parseBpcData(rows.join('\n'))
    expect(columnTypes).toEqual(['string', type])
  })
})

describe('chartDataToTable', () => {
  it('keeps text cells when rebuilding a table from chart data', () => {
    const data = parseData('series = "GDP","Continent"\n"France" = 44000, "Europe"')
    expect(chartDataToTable(data).rows).toEqual([['France', '44000', 'Europe']])
  })

  it('leaves numeric-only chart data unchanged', () => {
    const data = parseData('series = "A","B"\n"x" = 1, 2')
    expect(chartDataToTable(data).rows).toEqual([['x', '1', '2']])
  })

  it('serializes a text cell back as a quoted string', () => {
    expect(serializeTableData(['label', 'GDP', 'Continent'], [['France', '44000', 'Europe']]))
      .toContain('"France" = 44000,"Europe"')
  })
})

describe('serializeTableData with a row that has only a label', () => {
  it('writes the row as empty, so the chart can be read back', () => {
    const body = serializeTableData(['Country', '2022', '2023'], [['France', '1', '10'], ['Germany']])
    expect(() => parse(`chart map {\ndata {\n${body}\n}\n}`)).not.toThrow()
    expect(parseBpcData(body).rows).toEqual([['France', '1', '10'], ['Germany', '', '']])
  })
})

describe('serializeTableData with a single series', () => {
  function rewrite(body: string): string {
    const { columns, rows } = parseBpcData(body)
    return serializeTableData(columns, rows)
  }

  it.each([
    ['a name', 'series = "Rate"\n"France" = 5\n"Japan" = 7'],
    ['a name with a comma, and an empty cell', 'series = "Rate, 2020"\n"France" = 5\n"Japan" = ""'],
    ['a name, and a cell with a comma', 'series = "Rate"\n"France" = "1,234"\n"Japan" = 7'],
    ['no name', '"France" = 5\n"Japan" = 7'],
  ])('keeps data with %s as it was', (_, body) => {
    expect(rewrite(body)).toBe(body)
  })

  it('writes no name for a column with a blank header', () => {
    expect(serializeTableData(['Country', ''], [['France', '5']])).toBe('"France" = 5')
  })

  it('leaves out a name that would split along with its cells', () => {
    const body = serializeTableData(['Country', 'Rate, 2020'], [['France', '1,234']])
    expect(body).toBe('"France" = "1,234"')
  })
})
