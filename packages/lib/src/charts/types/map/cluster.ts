import * as d3 from 'd3'

export interface ClusterInput {
  id: string
  x: number
  y: number
  value: number
}

export interface Cluster {
  /** Id of the largest member. */
  id: string
  /** Value-weighted centre. */
  x: number
  y: number
  value: number
  /** Ids, largest first. */
  members: string[]
}

type Grid = Map<string, ClusterInput[]>

const NEIGHBORS = d3.cross([-1, 0, 1], [-1, 0, 1])

function toCluster(points: ClusterInput[]): Cluster {
  const [largest] = points
  const members = points.map(({ id }) => id)
  const value = d3.sum(points, point => point.value)
  if (points.length === 1 || value <= 0) {
    return { ...largest, value, members }
  }
  const x = d3.sum(points, point => point.x * point.value) / value
  const y = d3.sum(points, point => point.y * point.value) / value
  return { id: largest.id, x, y, value, members }
}

function cellKey(column: number, row: number): string {
  return `${column},${row}`
}

function cellOf({ x, y }: ClusterInput, size: number): [number, number] {
  return [Math.floor(x / size), Math.floor(y / size)]
}

function buildGrid(points: ClusterInput[], size: number): Grid {
  return d3.group(points, (point) => {
    const [column, row] = cellOf(point, size)
    return cellKey(column, row)
  })
}

/** Cells are as large as the tolerance, so nothing within reach is farther than the next cell. */
function pointsWithin(grid: Grid, seed: ClusterInput, tolerance: number): ClusterInput[] {
  const [column, row] = cellOf(seed, tolerance)
  const nearby = NEIGHBORS.flatMap(([dx, dy]) => grid.get(cellKey(column + dx, row + dy)) ?? [])
  return nearby.filter(({ x, y }) => Math.hypot(x - seed.x, y - seed.y) <= tolerance)
}

function largestFirst(a: ClusterInput, b: ClusterInput): number {
  return b.value - a.value || d3.ascending(a.id, b.id)
}

/** Deterministic: same input order and tolerance always give the same clusters. tolerance <= 0 returns one cluster per input. */
export function clusterPoints(points: ClusterInput[], tolerance: number): Cluster[] {
  if (tolerance <= 0) {
    return points.map(point => toCluster([point]))
  }
  const seeds = d3.sort(points, largestFirst)
  const grid = buildGrid(seeds, tolerance)
  const assigned = new Set<string>()
  const clusters: Cluster[] = []
  for (const seed of seeds) {
    if (assigned.has(seed.id)) {
      continue
    }
    const members = pointsWithin(grid, seed, tolerance).filter(({ id }) => !assigned.has(id))
    members.forEach(({ id }) => assigned.add(id))
    const sorted = d3.sort(members, largestFirst)
    clusters.push(toCluster(sorted))
  }
  return clusters
}
