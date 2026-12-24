import { describe, expect, it } from 'vitest'
import { Anchor, LegendPosition } from '../../../enums'
import { buildColorScale, type ColorScaleSpec } from './color-scale'
import { colorLegendEntries, legendInset, resolveLegendPosition } from './legend'

const COLORS = ['#ffffff', '#000000']
const VALUES = [10, 20, 30]
const SIZE: [number, number] = [600, 400]

function scaleOf(values: (number | string)[], spec: Partial<ColorScaleSpec> = {}) {
  return buildColorScale(values, { kind: 'sequential', steps: 'quantize', classes: 2, colors: COLORS, ...spec })
}

describe('colorLegendEntries', () => {
  it('lists one entry per bin, then No data', () => {
    const entries = colorLegendEntries(scaleOf(VALUES), { noData: true })
    expect(entries.map(entry => entry.key)).toEqual(['0', '1', 'no-data'])
    expect(entries.map(entry => entry.label)).toEqual(['10 – 20', '20 – 30', 'No data'])
  })

  it('formats the bin edges with the number format', () => {
    const [first] = colorLegendEntries(scaleOf(VALUES), { numberFormat: '|.1f|%', noData: false })
    expect(first.label).toBe('10.0% – 20.0%')
  })

  it('rounds computed edges when there is no number format', () => {
    const scale = scaleOf([0, 4, 10], { classes: 3 })
    const [first] = colorLegendEntries(scale, { noData: false })
    expect(first.label).toBe('0 – 3.333')
  })

  it('writes a bin holding a single value once', () => {
    const [only] = colorLegendEntries(scaleOf([5]), { noData: false })
    expect(only.label).toBe('5')
  })

  it('lists the categories', () => {
    const entries = colorLegendEntries(scaleOf(['Red', 'Blue'], { kind: 'categorical' }), { noData: false })
    expect(entries).toEqual([
      { key: 'Red', label: 'Red', color: '#ffffff' },
      { key: 'Blue', label: 'Blue', color: '#000000' },
    ])
  })
})

describe('legendInset', () => {
  it.each(Object.values(LegendPosition))('reserves room on the %s side only', (legendPosition) => {
    const options = { legendPosition, legendAnchor: Anchor.Start }
    const inset = legendInset(scaleOf(VALUES), { noData: true }, options, SIZE)
    const { [legendPosition]: reserved, ...others } = inset
    expect(reserved).toBeGreaterThanOrEqual(20)
    expect(Object.values(others)).toEqual([0, 0, 0])
  })

  it('reserves an extra row for the title', () => {
    const plain = legendInset(scaleOf(VALUES), { noData: true }, {}, SIZE)
    const titled = legendInset(scaleOf(VALUES), { title: 'Rate', noData: true }, {}, SIZE)
    expect(titled.top).toBeGreaterThan(plain.top)
  })

  it('reserves nothing when there is nothing to explain', () => {
    const inset = legendInset(scaleOf([]), { title: 'Rate', noData: false }, {}, SIZE)
    expect(inset).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
  })
})

describe('resolveLegendPosition', () => {
  it('moves a side legend above the map on a narrow container', () => {
    expect(resolveLegendPosition(LegendPosition.Right, 300)).toBe('top')
    expect(resolveLegendPosition(LegendPosition.Right, 600)).toBe('right')
    expect(resolveLegendPosition(LegendPosition.Bottom, 300)).toBe('bottom')
    expect(resolveLegendPosition(undefined, 600)).toBe('top')
  })
})
