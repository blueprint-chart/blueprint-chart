import * as d3 from 'd3'
import { afterEach, describe, expect, it } from 'vitest'
import { AUTHORED_LABEL, boxMark, crosses, labelSize, overlaps, placeLabels, POSITIONS_AROUND, type LabelBox, type LabelCandidate, type PlacedLabel } from './labels'

type Point = [number, number]

interface Grid {
  count: number
  spacing: number
  columns?: number
  left?: number
  width?: number
  height?: number
  required?: boolean
}

const RADIUS = 6
const originalMax = Math.max

function gridOfSpots({ count, spacing, columns = 18, left = 60 }: Grid): Point[] {
  return d3.range(count).map(index => [left + index % columns * spacing, 40 + Math.floor(index / columns) * spacing])
}

function dotsAt(spots: Point[], required = true): LabelCandidate[] {
  const boxes = spots.map(([x, y]) => ({ x: x - RADIUS, y: y - RADIUS, width: RADIUS * 2, height: RADIUS * 2 }))
  const marks = boxes.map(boxMark)
  const extent = { top: RADIUS, bottom: RADIUS, halfWidth: RADIUS }
  const look = required ? AUTHORED_LABEL : {}
  return spots.map((anchor, index) => ({
    ...look,
    id: `${index}`,
    text: `Place ${index}`,
    anchor,
    priority: required ? 0 : spots.length - index,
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

function placeDots(candidates: LabelCandidate[], bounds: Pick<LabelBox, 'width' | 'height'>) {
  const markBoxes = candidates.map(({ markBox }) => markBox!)
  const labels = placeLabels(candidates, bounds, markBoxes)
  const candidateById = new Map(candidates.map(candidate => [candidate.id, candidate]))
  const names = labels.map(label => ({ label, box: boxOf(label, candidateById.get(label.id)!) }))
  const pairs = d3.cross(names, names).filter(([a, b]) => a !== b)
  const crossed = pairs.filter(([{ label: { callout } }, { box }]) => callout && crosses(callout, box))
  const covered = pairs.filter(([a, b]) => overlaps(a.box, b.box))
  return { labels, crossed, covered, crossingCount: crossed.length, overlapCount: covered.length / 2 }
}

function place(grid: Grid) {
  const { width = 600, height = 400, required } = grid
  const candidates = dotsAt(gridOfSpots(grid), required)
  return placeDots(candidates, { width, height })
}

interface UnevenMap {
  clusterSize: number
  spacing: number
  required?: boolean
  /** Dots in a row, from the cluster to the loose group. */
  bridgeSize?: number
  isClusterDrawn?: boolean
}

/** Counts what goes wrong in a loose group of 30 dots, far from a tight cluster. */
function placeBesideCluster({ clusterSize, spacing, required, bridgeSize = 0, isClusterDrawn = true }: UnevenMap) {
  const cluster = gridOfSpots({ count: clusterSize, spacing: 10, columns: 8 })
  const loose = gridOfSpots({ count: 30, spacing, columns: 6, left: 450 })
  const bridge = d3.range(bridgeSize).map((index): Point => [160 + index * 45, 60])
  const spots = [...cluster, ...loose, ...bridge]
  const candidates = dotsAt(spots, required)
  const drawn = isClusterDrawn ? candidates : candidates.slice(clusterSize)
  const { labels, crossed, covered } = placeDots(drawn, { width: 900, height: 600 })
  const isLoose = ({ id }: PlacedLabel) => Number(id) >= clusterSize && Number(id) < clusterSize + 30
  const looseCrossed = crossed.filter(([line, name]) => isLoose(line.label) || isLoose(name.label))
  const looseCovered = covered.filter(([a, b]) => isLoose(a.label) || isLoose(b.label))
  return { nameCount: labels.filter(isLoose).length, crossingCount: looseCrossed.length, overlapCount: looseCovered.length / 2 }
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

  it.each(d3.cross([40, 48, 52, 60, 70], [35, 40]))('keeps 30 loose names clear when %i markers crowd another corner (%i px apart)', (clusterSize, spacing) => {
    const counts = placeBesideCluster({ clusterSize, spacing })
    expect(counts).toEqual({ nameCount: 30, crossingCount: 0, overlapCount: 0 })
  })

  it.each(d3.cross([20, 40, 52], [22, 30], [0, 6]))('names as many of 30 loose symbols when %i larger ones crowd another corner (%i px apart, %i symbols in between)', (clusterSize, spacing, bridgeSize) => {
    const map = { clusterSize, spacing, bridgeSize, required: false }
    const alone = placeBesideCluster({ ...map, isClusterDrawn: false })
    const counts = placeBesideCluster(map)
    expect(counts).toEqual(alone)
  })

  // Some of the names left out had a line through another name before: 60 symbols showed 43 names, and 80 showed 47.
  it.each([[40, 20, 36], [40, 30, 38], [60, 25, 34], [80, 30, 40]])('names %i symbols %i px apart with no line over a name, at least %i of them', (count, spacing, minCount) => {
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

  it.each([
    [20, false, 25_000],
    [30, false, 19_000],
    [20, true, 38_000],
    [30, true, 6_500],
  ])('limits the search for 40 labels %i px apart (required = %s) to %i checks each', (spacing, required, maxChecks) => {
    const checkCount = countChecks({ count: 40, spacing, required })
    expect(checkCount / 40).toBeLessThan(maxChecks)
  })
})
