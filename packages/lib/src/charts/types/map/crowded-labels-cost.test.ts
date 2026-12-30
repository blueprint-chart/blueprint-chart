import * as d3 from 'd3'
import { afterEach, expect, it } from 'vitest'
import { AUTHORED_LABEL, boxMark, placeLabels, POSITIONS_AROUND, type LabelCandidate } from './labels'

const COLUMNS = 18
const SPACING = 12
const RADIUS = 6
const BOUNDS = { width: 600, height: 400 }
const originalMax = Math.max

function closeDots(count: number): LabelCandidate[] {
  const spots = d3.range(count).map((index): [number, number] => {
    return [60 + index % COLUMNS * SPACING, 40 + Math.floor(index / COLUMNS) * SPACING]
  })
  const boxes = spots.map(([x, y]) => ({ x: x - RADIUS, y: y - RADIUS, width: RADIUS * 2, height: RADIUS * 2 }))
  const marks = boxes.map(boxMark)
  const extent = { top: RADIUS, bottom: RADIUS, halfWidth: RADIUS }
  return spots.map((anchor, index) => ({
    ...AUTHORED_LABEL,
    id: `${index}`,
    text: `Place ${index}`,
    anchor,
    priority: 0,
    positions: POSITIONS_AROUND,
    offset: 3,
    extent,
    mark: marks[index],
    marks,
    markBox: boxes[index],
    callout: true,
  }))
}

afterEach(() => {
  Math.max = originalMax
})

// Each check of a line or of a box against another takes a few calls to `Math.max`. A spy would keep the arguments of them all.
it.each([200, 300])('compares each label of %i close markers with the others only a few times', (count) => {
  const candidates = closeDots(count)
  const boxes = candidates.map(({ markBox }) => markBox!)
  let callCount = 0
  Math.max = (...values) => {
    callCount += 1
    return originalMax(...values)
  }
  const placed = placeLabels(candidates, BOUNDS, boxes)
  expect(placed).toHaveLength(count)
  expect(callCount / count).toBeLessThan(100_000)
})
