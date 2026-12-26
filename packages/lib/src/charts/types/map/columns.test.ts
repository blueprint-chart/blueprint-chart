import { describe, expect, it } from 'vitest'
import { parseData } from '../../parse-data'
import { columnValues } from './columns'

const TABLE = parseData('series = "Rate","Party","2020"\n"FRA" = 1.5,"Blue",7\n"DEU" = 2.5,"Red",8')
const SINGLE = parseData('"FRA" = 1\n"DEU" = 2')

describe('columnValues', () => {
  it('reads a numeric column by name', () => {
    expect(columnValues(TABLE, 'Rate')).toEqual([1.5, 2.5])
  })

  it('reads a text column by name', () => {
    expect(columnValues(TABLE, 'Party')).toEqual(['Blue', 'Red'])
  })

  it('reads a column whose name is a number', () => {
    expect(columnValues(TABLE, 2020)).toEqual([7, 8])
  })

  it('falls back to the first column without a name', () => {
    expect(columnValues(TABLE, undefined)).toEqual([1.5, 2.5])
    expect(columnValues(SINGLE, undefined)).toEqual([1, 2])
  })

  it('reads the column of unnamed data as "value"', () => {
    expect(columnValues(SINGLE, 'value')).toEqual([1, 2])
  })

  it('returns undefined for an unknown name', () => {
    expect(columnValues(TABLE, 'Nope')).toBeUndefined()
    expect(columnValues(SINGLE, 'Nope')).toBeUndefined()
  })
})
