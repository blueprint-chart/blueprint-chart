import type { ClipRect } from '../../clip-path-helper'

type Point = [number, number]
type Size = [number, number]

const RADIANS_PER_DEGREE = Math.PI / 180

/** How much of its height the ground keeps, and how far down that moves it to stay centred. */
function squash(tiltDeg: number, height: number): { ratio: number, shift: number } {
  const ratio = Math.cos(tiltDeg * RADIANS_PER_DEGREE)
  const middle = height / 2
  return { ratio, shift: middle * (1 - ratio) }
}

/** The transform that leans the ground back about the plot centre, then moves it on the screen. */
export function tiltMatrix(tiltDeg: number, [, height]: Size, [moveX, moveY]: Point = [0, 0]): string {
  const { ratio, shift } = squash(tiltDeg, height)
  return `matrix(1,0,0,${ratio},${moveX},${shift + moveY})`
}

/** From the ground, as it is projected, to the screen. */
export function tiltPoint([x, y]: Point, tiltDeg: number, [, height]: Size): Point {
  const { ratio, shift } = squash(tiltDeg, height)
  return [x, y * ratio + shift]
}

/** From the screen to the ground, as it is projected. */
export function groundPoint([x, y]: Point, tiltDeg: number, [, height]: Size): Point {
  const { ratio, shift } = squash(tiltDeg, height)
  return [x, (y - shift) / ratio]
}

/** The ground in sight: once tilted, it fills the plot. */
export function groundRect(tiltDeg: number, size: Size): ClipRect {
  const [width, height] = size
  const [, top] = groundPoint([0, 0], tiltDeg, size)
  const [, bottom] = groundPoint([0, height], tiltDeg, size)
  return { x: 0, y: top, width, height: bottom - top }
}

/** Screen pixels of vertical rise for a height in metres at this latitude and scale. 0 when tilt is 0. */
export function extrusion(heightMeters: number, tiltDeg: number, metersPerPixel: number): number {
  const rise = Math.sin(tiltDeg * RADIANS_PER_DEGREE)
  return heightMeters / metersPerPixel * rise
}
