import { describe, expect, it } from 'vitest'
import { extrusion, groundPoint, groundRect, tiltMatrix, tiltPoint } from './tilt'

const SIZE: [number, number] = [400, 300]

describe('tilt', () => {
  it('tilt 0 is the identity', () => {
    expect(tiltPoint([10, 20], 0, SIZE)).toEqual([10, 20])
    expect(tiltMatrix(0, SIZE)).toBe('matrix(1,0,0,1,0,0)')
    expect(groundRect(0, SIZE)).toEqual({ x: 0, y: 0, width: 400, height: 300 })
    expect(extrusion(50, 0, 1)).toBe(0)
  })

  it('tilt squashes about the plot centre', () => {
    const [x, y] = tiltPoint([200, 0], 60, SIZE)
    expect(x).toBe(200)
    expect(y).toBeCloseTo(75)
    expect(tiltPoint([10, 150], 60, SIZE)[1]).toBeCloseTo(150)
  })

  it('the matrix moves a point like tiltPoint does', () => {
    const [a, b, c, d, e, f] = tiltMatrix(35, SIZE).match(/-?[\d.]+/g)!.map(Number)
    const [x, y] = tiltPoint([120, 40], 35, SIZE)
    expect(a * 120 + c * 40 + e).toBeCloseTo(x)
    expect(b * 120 + d * 40 + f).toBeCloseTo(y)
  })

  it('groundPoint undoes tiltPoint', () => {
    const [x, y] = groundPoint(tiltPoint([120, 40], 50, SIZE), 50, SIZE)
    expect(x).toBe(120)
    expect(y).toBeCloseTo(40)
  })

  it('the ground in sight fills the plot once tilted', () => {
    const { x, y, width, height } = groundRect(60, SIZE)
    expect(tiltPoint([x, y], 60, SIZE)[1]).toBeCloseTo(0)
    expect(tiltPoint([x + width, y + height], 60, SIZE)[1]).toBeCloseTo(300)
  })

  it('extrusion grows with the height, the tilt and the scale', () => {
    expect(extrusion(50, 30, 1)).toBeCloseTo(25)
    expect(extrusion(50, 30, 2)).toBeCloseTo(12.5)
    expect(extrusion(50, 60, 1)).toBeGreaterThan(extrusion(50, 30, 1))
  })
})
