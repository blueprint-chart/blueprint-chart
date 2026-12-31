import * as d3 from 'd3'
import { registerMapLayer, type MapContext } from '../context'
import { reachesZoom } from '../projection'
import { clippedRegion } from '../region-labels'
import { scaleBarSpec } from '../scale-bar'
import { extrusion, tiltPoint } from '../tilt'
import { BUILDINGS_CLASS, BUILDINGS_MIN_ZOOM, BUILDINGS_TILE_ZOOM, readTiles, tileStyle } from './tile-layer'

type Point = [number, number]
type Edge = [Point, Point]

export interface Block {
  /** The rings of courtyards follow the outer one, to be filled with the even-odd rule. */
  roof: Point[]
  /** Far to near, grouped by those that stand side by side. */
  walls: Point[][][]
  /** How far down the screen it reaches. */
  depth: number
}

const BUILDINGS_ORDER = 30
const MAX_BUILDINGS = 4000
const DEFAULT_HEIGHT = 8
const OUTLINE_DIGITS = 1
const EDGE_WIDTH = 0.5

function polygonsOf({ geometry }: GeoJSON.Feature): Point[][][] {
  switch (geometry.type) {
    case 'Polygon': return [geometry.coordinates as Point[][]]
    case 'MultiPolygon': return geometry.coordinates as Point[][][]
    default: return []
  }
}

function lift(ring: Point[], rise: number): Point[] {
  return ring.map(([x, y]) => [x, y - rise])
}

/** The edges with the building behind them, whichever way the ring turns. */
function frontEdges(ring: Point[], isCourtyard: boolean): Edge[] {
  const turn = Math.sign(d3.polygonArea(ring))
  const direction = isCourtyard ? -turn : turn
  return d3.pairs(ring).filter(([start, end]) => (end[0] - start[0]) * direction > 0)
}

/** Groups the edges that follow one another: side by side on the screen, they never hide each other. */
function chainEdges(edges: Edge[]): Edge[][] {
  const chains: Edge[][] = []
  for (const edge of edges) {
    const chain = chains.at(-1)
    const previousEnd = chain?.at(-1)?.[1]
    if (chain && previousEnd === edge[0]) {
      chain.push(edge)
    }
    else {
      chains.push([edge])
    }
  }
  return chains
}

function chainDepth(chain: Edge[]): number {
  return d3.max(chain.flat(), ([, y]) => y)!
}

function raiseWall([start, end]: Edge, rise: number): Point[] {
  return [start, end, ...lift([end, start], rise), start]
}

function raiseWalls(footprint: Point[][], rise: number): Point[][][] {
  if (rise === 0) {
    return []
  }
  const chains = footprint.flatMap((ring, index) => {
    const edges = frontEdges(ring, index > 0)
    return chainEdges(edges)
  })
  const farToNear = d3.sort(chains, chainDepth)
  return farToNear.map(chain => chain.map(edge => raiseWall(edge, rise)))
}

/** A single ring, that goes back to its start between two courtyards. */
function joinRings([outer, ...courtyards]: Point[][]): Point[] {
  const [start] = outer
  return [...outer, ...courtyards.flatMap(ring => [...ring, start])]
}

function raiseBlock(footprint: Point[][], rise: number): Block {
  const [outer] = footprint
  const roof = lift(joinRings(footprint), rise)
  const depth = d3.max(outer, ([, y]) => y)!
  return { roof, walls: raiseWalls(footprint, rise), depth }
}

function isInSight({ roof, depth }: Block, { width, height }: MapContext): boolean {
  const [left, right] = d3.extent(roof, ([x]) => x) as Point
  const top = d3.min(roof, ([, y]) => y)!
  return right >= 0 && left <= width && depth >= 0 && top <= height
}

function footprintArea({ roof }: Block): number {
  return Math.abs(d3.polygonArea(roof))
}

/** Sorted far to near, so that each block hides what stands behind it. */
export function buildingBlocks(features: GeoJSON.Feature[], ctx: MapContext): Block[] {
  const { projection, width, height, config } = ctx
  const { tilt } = config.view
  const { meters, px } = scaleBarSpec(projection, [width, height])
  const clipRegion = clippedRegion(ctx)
  // Unlike `ctx.project`, this also places the corners out of sight of a building partly in sight.
  const toScreen = (lonLat: Point) => tiltPoint(projection(lonLat)!, tilt, [width, height])
  const blocks = features.filter(({ properties }) => !properties?.hide_3d).flatMap((feature) => {
    const buildingHeight = Number(feature.properties?.render_height ?? DEFAULT_HEIGHT)
    const rise = extrusion(buildingHeight, tilt, meters / px)
    return polygonsOf(feature).flatMap((polygon) => {
      const footprint = polygon.map(ring => ring.map(toScreen))
      const block = raiseBlock(footprint, rise)
      const isShown = isInSight(block, ctx) && (!clipRegion || d3.geoContains(clipRegion, polygon[0][0]))
      return isShown ? [block] : []
    })
  })
  const largest = d3.sort(blocks, block => -footprintArea(block)).slice(0, MAX_BUILDINGS)
  return d3.sort(largest, ({ depth }) => depth)
}

function outlineOf(rings: Point[][]): string {
  const path = d3.geoPath().digits(OUTLINE_DIGITS)
  return path({ type: 'Polygon', coordinates: rings }) ?? ''
}

function drawBuildings(ctx: MapContext): void {
  if (!ctx.config.buildings) {
    return
  }
  const style = tileStyle(ctx)
  if (!style) {
    ctx.notice('Buildings need a detailed basemap (set tiles)')
    return
  }
  if (!reachesZoom(ctx.projection, [ctx.width, ctx.height], BUILDINGS_MIN_ZOOM)) {
    ctx.notice(`Buildings need a zoom of ${BUILDINGS_MIN_ZOOM} or more`)
    return
  }
  const { zoom, tiles } = readTiles(ctx)
  if (tiles.length > 0 && zoom < BUILDINGS_TILE_ZOOM) {
    ctx.notice('Buildings need more detailed tiles than this map can load')
  }
  const features = tiles.flatMap(({ building }) => building ?? [])
  if (features.length === 0 || ctx.flight) {
    return
  }
  // Labels and marks of the previous scene may already be there.
  const group = d3.select(ctx.overlay)
    .insert('g', ':first-child')
    .attr('class', BUILDINGS_CLASS)
    .attr('pointer-events', 'none')
  for (const { roof, walls } of buildingBlocks(features, ctx)) {
    for (const faces of walls) {
      group.append('path')
        .attr('class', 'bc-map__building__wall')
        .attr('d', outlineOf(faces))
        .attr('fill', style.wall)
        .attr('stroke', style.roof)
        .attr('stroke-width', EDGE_WIDTH)
        .attr('stroke-linejoin', 'round')
    }
    group.append('path')
      .attr('class', 'bc-map__building__roof')
      .attr('d', outlineOf([roof]))
      .attr('fill', style.roof)
      .attr('fill-rule', 'evenodd')
  }
}

registerMapLayer('buildings', drawBuildings, BUILDINGS_ORDER, true)
