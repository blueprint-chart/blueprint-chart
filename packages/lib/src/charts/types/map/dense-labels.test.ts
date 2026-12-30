import * as d3 from 'd3'
import { afterEach, describe, expect, it } from 'vitest'
import { AUTHORED_LABEL, boxMark, crosses, labelSize, overlaps, placeLabels, POSITIONS_AROUND, type LabelBox, type LabelCandidate, type PlacedLabel } from './labels'

interface Grid {
  count: number
  spacing: number
  columns?: number
  width?: number
  height?: number
  required?: boolean
}

const RADIUS = 6
const originalMax = Math.max

function gridOfDots({ count, spacing, columns = 18, required = true }: Grid): LabelCandidate[] {
  const spots = d3.range(count).map((index): [number, number] => {
    return [60 + index % columns * spacing, 40 + Math.floor(index / columns) * spacing]
  })
  const boxes = spots.map(([x, y]) => ({ x: x - RADIUS, y: y - RADIUS, width: RADIUS * 2, height: RADIUS * 2 }))
  const marks = boxes.map(boxMark)
  const extent = { top: RADIUS, bottom: RADIUS, halfWidth: RADIUS }
  const look = required ? AUTHORED_LABEL : {}
  return spots.map((anchor, index) => ({
    ...look,
    id: `${index}`,
    text: `Place ${index}`,
    anchor,
    priority: required ? 0 : count - index,
    positions: POSITIONS_AROUND,
    offset: 3,
    extent,
    mark: marks[index],
    marks,
    markBox: boxes[index],
    callout: true,
  }))
}

function boxOf({ text, x, y, textAnchor }: PlacedLabel, { fontSize, fontWeight }: LabelCandidate): LabelBox {
  const { width, height } = labelSize(text, fontSize, fontWeight)
  const share = { start: 0, middle: 0.5, end: 1 }[textAnchor]
  return { x: x - width * share, y: y - height / 2, width, height }
}

function place(grid: Grid) {
  const { width = 600, height = 400 } = grid
  const candidates = gridOfDots(grid)
  const markBoxes = candidates.map(({ markBox }) => markBox!)
  const labels = placeLabels(candidates, { width, height }, markBoxes)
  const names = labels.map(label => ({ label, box: boxOf(label, candidates[Number(label.id)]) }))
  const pairs = d3.cross(names, names).filter(([a, b]) => a !== b)
  const crossed = pairs.filter(([{ label: { callout } }, { box }]) => callout && crosses(callout, box))
  const covered = pairs.filter(([a, b]) => overlaps(a.box, b.box))
  return { labels, crossingCount: crossed.length, overlapCount: covered.length / 2 }
}

afterEach(() => {
  Math.max = originalMax
})

/** Each check of a line against a box takes a few calls to `Math.max`. A spy would keep the arguments of them all. */
function countChecks(grid: Grid): number {
  let callCount = 0
  Math.max = (...values) => {
    callCount += 1
    return originalMax(...values)
  }
  place(grid)
  return callCount
}

describe('labels of a dense map', () => {
  it.each([
    [150, { columns: 15, width: 750, height: 480 }],
    [200, { columns: 18, width: 900, height: 600 }],
  ])('keeps the names of %i markers 45 px apart off each other and off the lines', (count, size) => {
    const { labels, crossingCount, overlapCount } = place({ count, spacing: 45, ...size })
    expect(labels).toHaveLength(count)
    expect(crossingCount).toBeLessThanOrEqual(5)
    expect(overlapCount).toBeLessThanOrEqual(2)
  })

  it.each([[40, 20, 34], [40, 30, 38], [80, 30, 35]])('names enough of %i symbols %i px apart, with no line over a name', (count, spacing, minCount) => {
    const { labels, crossingCount, overlapCount } = place({ count, spacing, required: false })
    expect(labels.length).toBeGreaterThanOrEqual(minCount)
    expect(crossingCount).toBe(0)
    expect(overlapCount).toBe(0)
  })

  it('leaves out the names of small symbols before those of large ones', () => {
    const { labels } = place({ count: 40, spacing: 20, required: false })
    const ids = labels.map(({ id }) => id)
    expect(ids).toEqual(expect.arrayContaining(d3.range(10).map(String)))
  })

  it.each([200, 300])('compares each label of %i close markers with the others only a few times', (count) => {
    const checkCount = countChecks({ count, spacing: 12 })
    expect(checkCount / count).toBeLessThan(100_000)
  })

  it.each([[20, false], [30, false], [20, true], [30, true]])('limits the search for 40 labels %i px apart (required = %s)', (spacing, required) => {
    const checkCount = countChecks({ count: 40, spacing, required })
    expect(checkCount / 40).toBeLessThan(40_000)
  })
})
