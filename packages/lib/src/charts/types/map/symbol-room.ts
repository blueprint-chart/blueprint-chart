import * as d3 from 'd3'

type Pair = [number, number]

/** What a mark takes along one axis, around a place that moves with the map while the mark keeps its size. */
interface Reach {
  place: number
  before: number
  after: number
}

/** A mark on the screen, with its reach on each axis. */
export interface MarkReach {
  x: Reach
  y: Reach
}

/** Takes a point of the plot to `ratio * point + offset`. */
export interface ViewFit {
  ratio: number
  offset: Pair
}

/** Halves the error of the ratio each time: far below a pixel. */
const RATIO_STEPS = 24

/** The first and last offsets that keep every mark, and the framed map itself, between 0 and the length. */
function offsetRange(reaches: Reach[], length: number, ratio: number): Pair {
  const starts = reaches.map(({ place, before }) => before - ratio * place)
  const ends = reaches.map(({ place, after }) => length - after - ratio * place)
  const first = Math.max(0, d3.max(starts) ?? 0)
  const last = Math.min(length * (1 - ratio), d3.min(ends) ?? length)
  return [first, last]
}

function fits(reaches: Reach[], length: number, ratio: number): boolean {
  const [first, last] = offsetRange(reaches, length, ratio)
  return first <= last
}

/** As close to the middle as the marks allow. */
function chooseOffset(reaches: Reach[], length: number, ratio: number): number {
  const [first, last] = offsetRange(reaches, length, ratio)
  if (first > last) {
    return (first + last) / 2
  }
  const centred = length * (1 - ratio) / 2
  return Math.min(Math.max(centred, first), last)
}

/** The least the map must shrink for every mark to be whole. Undefined when none is cut. */
export function fitMarks(marks: MarkReach[], [width, height]: Pair, minRatio: number): ViewFit | undefined {
  const xs = marks.map(({ x }) => x)
  const ys = marks.map(({ y }) => y)
  const isWhole = (ratio: number) => fits(xs, width, ratio) && fits(ys, height, ratio)
  if (minRatio >= 1 || isWhole(1)) {
    return undefined
  }
  let ratio = minRatio
  let tooLarge = 1
  for (let step = 0; step < RATIO_STEPS; step += 1) {
    const middle = (ratio + tooLarge) / 2
    if (isWhole(middle)) {
      ratio = middle
    }
    else {
      tooLarge = middle
    }
  }
  const offset: Pair = [chooseOffset(xs, width, ratio), chooseOffset(ys, height, ratio)]
  return { ratio, offset }
}
