import { describe, expect, it } from 'vitest'
import { buildSizeScale, sizeLegendValues } from './size-scale'

describe('buildSizeScale', () => {
  it('is area-true', () => {
    const scale = buildSizeScale([25, 100], 20)
    expect(scale.radius(100)).toBe(20)
    expect(scale.radius(25)).toBe(10)
    expect(scale.max).toBe(100)
  })

  it('gives 0 for negative, zero, missing and text values, and never NaN', () => {
    const scale = buildSizeScale([-5, 0, undefined, 'n/a', 10], 20)
    expect([-5, 0, undefined, 'n/a'].map(value => scale.radius(value))).toEqual([0, 0, 0, 0])
    expect(buildSizeScale([], 20).radius(3)).toBe(0)
    expect(buildSizeScale([-1, -2], 20).radius(-1)).toBe(0)
  })
})

describe('sizeLegendValues', () => {
  it('picks 3 round legend values, or the custom list', () => {
    expect(sizeLegendValues(8_400_000)).toEqual([1_000_000, 4_000_000, 8_000_000])
    expect(sizeLegendValues(100, '10,50')).toEqual([10, 50])
  })

  it.each([
    [1, [0.1, 0.5, 1]],
    [3.2, [0.2, 1, 3]],
    [5, [0.5, 2, 5]],
    [0.09, [0.01, 0.04, 0.09]],
  ])('stays round for a maximum of %d', (max, values) => {
    expect(sizeLegendValues(max)).toEqual(values)
  })

  it('sorts the custom list and ignores what is not a positive number', () => {
    expect(sizeLegendValues(100, '50, x, -3, 0, 10')).toEqual([10, 50])
    expect(sizeLegendValues(8, 'x')).toEqual([1, 4, 8])
  })

  it('is empty when nothing has a size', () => {
    expect(sizeLegendValues(0)).toEqual([])
  })
})
