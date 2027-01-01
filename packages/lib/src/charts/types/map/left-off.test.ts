import { describe, expect, it } from 'vitest'
import { extractChartTypeOptions } from '../../../dsl/converter'
import { parse } from '../../../dsl/parser'
import { quoteDslString } from '../../../dsl/quoting'
import { addLeftOff, leftOffLabels, withoutLeftOff } from './left-off'

describe('rows left off the map', () => {
  it('keeps any label in one piece through the text of a chart', () => {
    const labels = ['World', 'Portland, Oregon', 'The "Big" one', '', ' ', 'Total (all', 'a\\b', 'two\nlines']
    const written = labels.reduce(addLeftOff, '')
    const { properties } = parse(`chart map {\nleaveOff = ${quoteDslString(written)}\n}`)
    const { leaveOff } = extractChartTypeOptions('map', properties)
    expect(leftOffLabels(leaveOff)).toEqual(labels)
  })

  it('writes plain names without quotes', () => {
    const written = ['World', 'Atlantis'].reduce(addLeftOff, '')
    expect(written).toBe('World,Atlantis')
  })

  it('leaves nothing off by default, not even an empty label', () => {
    expect(leftOffLabels(undefined)).toEqual([])
    expect(leftOffLabels('')).toEqual([])
  })

  it('removes the repeats of a name, but not another name that ends with a number', () => {
    const data = { labels: ['Atlantis', 'Atlantis (2)', 'Group (2)'], values: [1, 2, 3] }
    expect(withoutLeftOff(data, 'Atlantis,Group').labels).toEqual(['Group (2)'])
  })

  it('removes the same rows from every column', () => {
    const data = {
      labels: ['FRA', 'World', 'DEU'],
      values: [1, 2, 3],
      series: [{ name: 'Rate', values: [1, 2, 3] }],
      textColumns: [{ name: 'Party', values: ['a', 'b', undefined] }],
    }
    expect(withoutLeftOff(data, 'World')).toEqual({
      labels: ['FRA', 'DEU'],
      values: [1, 3],
      series: [{ name: 'Rate', values: [1, 3] }],
      textColumns: [{ name: 'Party', values: ['a', undefined] }],
    })
  })
})
