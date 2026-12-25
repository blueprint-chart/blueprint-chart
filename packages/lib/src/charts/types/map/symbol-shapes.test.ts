import * as d3 from 'd3'
import { describe, expect, it } from 'vitest'
import { resolveShape, symbolExtent, symbolPath, symbolTop, type SymbolShapeName } from './symbol-shapes'

type Point = [number, number]

/** Corners of a path made of straight lines. */
function corners(path: string): Point[] {
  const points: Point[] = []
  let [x, y] = [0, 0]
  for (const [, command, args] of path.matchAll(/([MLhv])([^MLhvZ]*)/g)) {
    const [first, second] = args.split(',').map(Number)
    if (command === 'h') {
      x += first
    }
    else if (command === 'v') {
      y += first
    }
    else {
      [x, y] = [first, second]
    }
    points.push([x, y])
  }
  return points
}

function pathArea(path: string): number {
  return Math.abs(d3.polygonArea(corners(path)))
}

function pathBox(path: string) {
  const points = corners(path)
  const [left, right] = d3.extent(points, ([x]) => x) as Point
  const [top, bottom] = d3.extent(points, ([, y]) => y) as Point
  return { left, right, top, bottom }
}

describe('symbolPath', () => {
  it.each(['square', 'triangle', 'diamond'] as const)('%s has the same area as the circle of radius r', (shape) => {
    expect(pathArea(symbolPath(shape, 10))).toBeCloseTo(Math.PI * 100, 0)
  })

  it('a circle has the radius r', () => {
    expect(symbolPath('circle', 10)).toMatch(/^M10,0A10,10/)
  })

  it('a spike is anchored at its base and 4r tall', () => {
    expect(pathBox(symbolPath('spike', 10))).toEqual({ left: -3.5, right: 3.5, top: -40, bottom: 0 })
  })

  it('an arrow points up at 0° and right at 90°', () => {
    const [up] = corners(symbolPath('arrow', 10))
    const [right] = corners(symbolPath('arrow', 10, 90))
    expect(up).toEqual([0, -15])
    expect(right[0]).toBeCloseTo(15)
    expect(right[1]).toBeCloseTo(0)
  })

  it('an arrow is 3r long', () => {
    const { top, bottom } = pathBox(symbolPath('arrow', 10))
    expect(bottom - top).toBe(30)
  })

  it('an unknown shape falls back to circle', () => {
    expect(symbolPath('blob' as SymbolShapeName, 10)).toBe(symbolPath('circle', 10))
    expect(resolveShape('blob')).toBe('circle')
    expect(resolveShape(undefined)).toBe('circle')
    expect(resolveShape('spike')).toBe('spike')
  })

  it.each(['circle', 'square', 'spike', 'arrow'] as const)('r = 0 returns an empty path (%s)', (shape) => {
    expect(symbolPath(shape, 0)).toBe('')
  })
})

describe('symbolExtent', () => {
  it.each(['square', 'triangle', 'diamond', 'spike', 'arrow'] as const)('is the box of the path (%s)', (shape) => {
    const { left, right, top, bottom } = pathBox(symbolPath(shape, 10))
    const extent = symbolExtent(shape, 10)
    expect(extent.top).toBeCloseTo(-top, 2)
    expect(extent.bottom).toBeCloseTo(bottom, 2)
    expect(extent.halfWidth).toBeCloseTo((right - left) / 2, 2)
    expect(symbolTop(shape, 10)).toBe(extent.top)
  })

  it.each([90, 180, 200])('is the box around an arrow turned by %d°', (angle) => {
    const { left, right, top, bottom } = pathBox(symbolPath('arrow', 10, angle))
    const extent = symbolExtent('arrow', 10, angle)
    expect(extent.top).toBeCloseTo(-top, 2)
    expect(extent.bottom).toBeCloseTo(bottom, 2)
    expect(extent.halfWidth).toBeCloseTo(Math.max(-left, right), 2)
  })

  it('is the radius for a circle', () => {
    expect(symbolExtent('circle', 10)).toEqual({ top: 10, bottom: 10, halfWidth: 10 })
  })
})
