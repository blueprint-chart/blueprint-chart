import { describe, expect, it } from 'vitest'
import { fitMarks, type MarkReach, type ViewFit } from './symbol-room'

const SIZE: [number, number] = [200, 100]

function mark(x: number, y: number, side = 10): MarkReach {
  return {
    x: { place: x, before: side, after: side },
    y: { place: y, before: side, after: side },
  }
}

function edgesOf({ x, y }: MarkReach, { ratio, offset }: ViewFit) {
  const placeX = x.place * ratio + offset[0]
  const placeY = y.place * ratio + offset[1]
  return { left: placeX - x.before, right: placeX + x.after, top: placeY - y.before, bottom: placeY + y.after }
}

function expectWhole(marks: MarkReach[], fit: ViewFit): void {
  for (const item of marks) {
    const { left, right, top, bottom } = edgesOf(item, fit)
    expect(left).toBeGreaterThanOrEqual(-1e-6)
    expect(right).toBeLessThanOrEqual(SIZE[0] + 1e-6)
    expect(top).toBeGreaterThanOrEqual(-1e-6)
    expect(bottom).toBeLessThanOrEqual(SIZE[1] + 1e-6)
  }
}

describe('fitMarks', () => {
  it('returns undefined when no mark is cut', () => {
    expect(fitMarks([mark(10, 10), mark(190, 90)], SIZE, 0.5)).toBeUndefined()
    expect(fitMarks([], SIZE, 0.5)).toBeUndefined()
  })

  it.each([
    ['left', mark(4, 50)],
    ['right', mark(196, 50)],
    ['top', mark(100, 4)],
    ['bottom', mark(100, 96)],
  ])('makes a mark cut on the %s edge whole', (_edge, cut) => {
    const fit = fitMarks([cut], SIZE, 0.5)!
    expect(fit.ratio).toBeLessThan(1)
    expect(fit.ratio).toBeGreaterThan(0.5)
    expectWhole([cut], fit)
  })

  it('shrinks no more than marks cut on opposite edges need', () => {
    const marks = [mark(0, 50), mark(200, 50)]
    const fit = fitMarks(marks, SIZE, 0.5)!
    expect(fit.ratio).toBeCloseTo(0.9)
    expect(fit.offset[0]).toBeCloseTo(10)
    expectWhole(marks, fit)
  })

  it('stops at the smallest ratio, with the marks cut evenly', () => {
    const marks = [mark(0, 50, 80), mark(200, 50, 80)]
    const fit = fitMarks(marks, SIZE, 0.5)!
    const { left } = edgesOf(marks[0], fit)
    const { right } = edgesOf(marks[1], fit)
    expect(fit.ratio).toBe(0.5)
    expect(-left).toBeCloseTo(right - SIZE[0])
    expect(left).toBeLessThan(0)
  })
})
