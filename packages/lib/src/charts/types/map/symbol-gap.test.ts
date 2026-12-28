import { describe, expect, it } from 'vitest'
import { placeLabels, POSITIONS_AROUND, type LabelBox, type Line } from './labels'
import { outlineReach, symbolCrossing, symbolGap, symbolSlide, type PlacedSymbol } from './symbol-gap'

const BOUNDS = { width: 400, height: 400 }

function symbolOf(props: Partial<PlacedSymbol>): PlacedSymbol {
  return { x: 200, y: 200, r: 20, shape: 'circle', angle: 0, ...props }
}

function boxAround(x: number, y: number, width = 10, height = 10): LabelBox {
  return { x: x - width / 2, y: y - height / 2, width, height }
}

describe('symbolGap', () => {
  it('is the distance to the edge of a circle, also from its corners', () => {
    expect(symbolGap(symbolOf({}))(boxAround(235, 200))).toBeCloseTo(10)
    expect(symbolGap(symbolOf({}))(boxAround(235, 245))).toBeCloseTo(30)
    expect(symbolGap(symbolOf({}))(boxAround(200, 200))).toBe(0)
  })

  it('is the distance to the shaft of an arrow beside it, rather than to its head', () => {
    const arrow = symbolOf({ shape: 'arrow' })
    expect(symbolGap(arrow)(boxAround(220, 215))).toBeCloseTo(10)
    expect(symbolGap(arrow)(boxAround(200, 240))).toBeCloseTo(5)
  })

  it.each([
    ['inside', symbolOf({ shape: 'square', r: 60 }), boxAround(200, 200)],
    ['around', symbolOf({ shape: 'diamond', r: 2 }), boxAround(200, 200, 40, 40)],
    ['across', symbolOf({ shape: 'spike' }), boxAround(200, 170, 60, 10)],
  ])('is zero for a box %s the symbol', (_, symbol, box) => {
    expect(symbolGap(symbol)(box)).toBe(0)
  })
})

describe('symbolCrossing', () => {
  it.each(['circle', 'square', 'arrow'] as const)('tells a line over a %s from one beside it or out of it', (shape) => {
    const isCrossedBy = symbolCrossing(symbolOf({ shape }))
    const over: Line = [[150, 200], [250, 200]]
    const beside: Line = [[150, 240], [250, 240]]
    const outOf: Line = [[200, 200], [250, 200]]
    expect([over, beside, outOf].map(isCrossedBy)).toEqual([true, false, false])
  })
})

describe('label of a symbol', () => {
  it.each([
    symbolOf({ shape: 'circle' }),
    symbolOf({ shape: 'square' }),
    symbolOf({ shape: 'triangle' }),
    symbolOf({ shape: 'diamond' }),
    symbolOf({ shape: 'spike' }),
  ])('stays off its outline and close to it in every position ($shape)', (symbol) => {
    for (const position of POSITIONS_AROUND) {
      const gaps: number[] = []
      const gapTo = (box: LabelBox) => {
        const gap = symbolGap(symbol)(box)
        gaps.push(gap)
        return gap
      }
      const mark = { x: 200, y: 200, reach: outlineReach(symbol), gapTo, slideOff: symbolSlide(symbol), isCrossedBy: symbolCrossing(symbol) }
      const [label] = placeLabels([{ id: 'a', text: 'Alpha', anchor: [200, 200], priority: 1, positions: [position], offset: 3, mark }], BOUNDS)
      const lastGap = gaps.at(-1)
      expect(label.position).toBe(position)
      expect(label.callout).toBeUndefined()
      expect(lastGap).toBeGreaterThan(0)
      expect(lastGap).toBeLessThan(3.01)
    }
  })
})
