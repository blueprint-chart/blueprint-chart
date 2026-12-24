import { quantize } from 'topojson-client'
import { topology as toTopology } from 'topojson-server'
import { presimplify, quantile, simplify } from 'topojson-simplify'

const QUANTIZATION = 1e5
const MIN_KEPT_SHARE = 1e-6
/** With its end point, enough to draw a ring made of one or two arcs. */
const PINNED_POINTS = 2

type Topology = Parameters<typeof presimplify>[0]
type Ring = number[]

interface ArcGeometry {
  type: string
  arcs: unknown
}

export function byteSize(text: string): number {
  return new TextEncoder().encode(text).length
}

function encodeTopology(topology: Topology): string {
  const quantized = quantize(topology, QUANTIZATION)
  return JSON.stringify(quantized)
}

function outerRings({ type, arcs }: ArcGeometry): Ring[] {
  if (type === 'Polygon') {
    const [outer] = arcs as Ring[]
    return [outer]
  }
  if (type === 'MultiPolygon') {
    return (arcs as Ring[][]).map(([outer]) => outer)
  }
  return []
}

/** A small region would otherwise collapse to a point, and vanish, long before a large one looks rough. */
function pinRegions(weighted: Topology): void {
  const arcOf = (id: number) => weighted.arcs[id < 0 ? ~id : id]
  const pointCount = (ring: Ring) => ring.reduce((count, id) => count + arcOf(id).length, 0)
  const { geometries } = weighted.objects.regions as unknown as { geometries: ArcGeometry[] }
  for (const geometry of geometries) {
    const [mainRing = []] = outerRings(geometry).sort((a, b) => pointCount(b) - pointCount(a))
    if (mainRing.length > PINNED_POINTS) {
      continue
    }
    for (const arc of mainRing.map(arcOf)) {
      const heaviest = arc.slice(1, -1).sort((a, b) => b[2] - a[2])
      for (const point of heaviest.slice(0, PINNED_POINTS)) {
        point[2] = Infinity
      }
    }
  }
}

/** TopoJSON text of at most `maxBytes`, or undefined when even the roughest shapes do not fit. */
export function encodeWithin(features: GeoJSON.Feature[], maxBytes: number): { topojson: string, simplified: boolean } | undefined {
  const regions: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features }
  // Stores each border once, so that both sides of it are simplified alike and leave no gap.
  const topology = toTopology({ regions }) as Topology
  const whole = encodeTopology(topology)
  if (byteSize(whole) <= maxBytes) {
    return { topojson: whole, simplified: false }
  }
  const weighted = presimplify(topology)
  pinRegions(weighted)
  for (let keptShare = 0.5; keptShare > MIN_KEPT_SHARE; keptShare /= 2) {
    const minWeight = quantile(weighted, keptShare)
    const simplified = simplify(weighted, minWeight)
    const topojson = encodeTopology(simplified)
    if (byteSize(topojson) <= maxBytes) {
      return { topojson, simplified: true }
    }
  }
  return undefined
}
