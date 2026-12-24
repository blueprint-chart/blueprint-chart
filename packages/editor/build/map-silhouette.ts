import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

type Point = [number, number]

interface Topology {
  transform: { scale: Point, translate: Point }
  arcs: Point[][]
  objects: { regions: { geometries: RegionGeometry[] } }
}

type RegionGeometry = { properties: { name: string } } & (
  | { type: 'Polygon', arcs: number[][] }
  | { type: 'MultiPolygon', arcs: number[][][] }
)

const BASEMAP_URL = new URL('../../lib/geo/world-countries.json', import.meta.url)
const HIDDEN_REGION = 'Antarctica'
const WIDTH = 96
const MARGIN = 3
const EQUATOR_Y = 38
const MIN_AREA = 1

const UNITS_PER_DEGREE = (WIDTH - 2 * MARGIN) / 360

function decodeArcs({ arcs, transform }: Topology): Point[][] {
  const { scale, translate } = transform
  return arcs.map((arc) => {
    let x = 0
    let y = 0
    return arc.map(([dx, dy]): Point => {
      x += dx
      y += dy
      const longitude = x * scale[0] + translate[0]
      const latitude = y * scale[1] + translate[1]
      const left = MARGIN + (longitude + 180) * UNITS_PER_DEGREE
      const top = EQUATOR_Y - latitude * UNITS_PER_DEGREE
      return [Math.round(left), Math.round(top)]
    })
  })
}

function ringPoints(ring: number[], arcs: Point[][]): Point[] {
  const points = ring.flatMap(index => index < 0 ? arcs[~index].toReversed() : arcs[index])
  const distinct = points.filter(([x, y], i) => i === 0 || x !== points[i - 1][0] || y !== points[i - 1][1])
  return distinct.filter((_, i) => isCorner(distinct, i))
}

function isCorner(points: Point[], index: number): boolean {
  const [x, y] = points[index]
  const [previousX, previousY] = points.at(index - 1)!
  const [nextX, nextY] = points[(index + 1) % points.length]
  return (x - previousX) * (nextY - y) !== (y - previousY) * (nextX - x)
}

function ringArea(points: Point[]): number {
  const doubled = points.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = points[(i + 1) % points.length]
    return sum + x * nextY - nextX * y
  }, 0)
  return Math.abs(doubled) / 2
}

function outlineOf(geometry: RegionGeometry, arcs: Point[][]): string {
  const polygons = geometry.type === 'Polygon' ? [geometry.arcs] : geometry.arcs
  const rings = polygons.map(([outerRing]) => ringPoints(outerRing, arcs))
  const visible = rings.filter(points => ringArea(points) >= MIN_AREA)
  return visible.map(points => `M${points.join(' ')}Z`).join('')
}

/** Coarse outline of each country by name, sized for a chart type thumbnail. */
export function mapSilhouette(): Map<string, string> {
  const source = readFileSync(fileURLToPath(BASEMAP_URL), 'utf-8')
  const topology = JSON.parse(source) as Topology
  const arcs = decodeArcs(topology)
  const { geometries } = topology.objects.regions
  const shown = geometries.filter(({ properties }) => properties.name !== HIDDEN_REGION)
  return new Map(shown.map(geometry => [geometry.properties.name, outlineOf(geometry, arcs)]))
}
