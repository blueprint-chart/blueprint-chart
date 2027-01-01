import { describe, expect, it } from 'vitest'
import type { ChartOptions } from '../../types'
import { buildColorScale } from './color-scale'
import type { MapContext } from './context'
import { coveringBoxes, isBoxCovered, isPointCovered } from './cover'
import type { PlacedInset } from './inset'
import { drawColorLegend } from './legend'
import { flatContext } from './test-helpers'

const INSET: PlacedInset = { corner: 'top-left', box: { x: 10, y: 10, width: 100, height: 50 } }

function mapWithLegend(legendPosition: ChartOptions['legendPosition']): MapContext {
  const ctx = flatContext([], { legendPosition }, { width: 600, height: 400, noticeHeight: 15, inset: INSET })
  const scale = buildColorScale([10, 20, 30], { kind: 'sequential', steps: 'quantize', classes: 2, colors: ['#ffffff', '#000000'] })
  drawColorLegend(ctx, scale, { noData: false })
  return ctx
}

describe('coveringBoxes', () => {
  it('is empty when nothing stands above the marks', () => {
    expect(coveringBoxes(flatContext([]))).toEqual([])
  })

  it('holds the inset, and a legend in a corner where the notice raises it', () => {
    const ctx = mapWithLegend('bottom-left')
    const [inset, legend, ...others] = coveringBoxes(ctx)
    expect(inset).toEqual(INSET.box)
    expect(legend.x).toBe(10)
    expect(legend.y + legend.height).toBe(375)
    expect(others).toEqual([])
  })

  it('leaves out a legend that has its own room', () => {
    const ctx = mapWithLegend('top')
    expect(coveringBoxes(ctx)).toEqual([INSET.box])
  })
})

describe('isPointCovered', () => {
  const ctx = flatContext([], {}, { inset: INSET })

  it('is true inside a box and on its edge', () => {
    expect(isPointCovered(ctx, [50, 30])).toBe(true)
    expect(isPointCovered(ctx, [110, 60])).toBe(true)
  })

  it('is false beside it', () => {
    expect(isPointCovered(ctx, [111, 60])).toBe(false)
  })
})

describe('isBoxCovered', () => {
  const ctx = flatContext([], {}, { inset: INSET })

  it('is true for a box that is partly covered', () => {
    expect(isBoxCovered(ctx, { x: 109, y: 59, width: 20, height: 20 })).toBe(true)
  })

  it('is false for a box that only touches', () => {
    expect(isBoxCovered(ctx, { x: 110, y: 10, width: 20, height: 20 })).toBe(false)
  })
})
