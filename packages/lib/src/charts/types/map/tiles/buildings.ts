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
  /** Far to near, grouped by those that cannot hide each other. */
  walls: Point[][][]
  /** How far down the screen it reaches. */
  depth: number
}

const BUILDINGS_ORDER = 30
const MAX_BUILDINGS = 4000
const DEFAULT_HEIGHT = 8
const OUTLINE_DIGITS = 1
const EDGE_WIDTH = 0.5
/** On the screen, in radians. */
const MIN_CORNER = Math.PI / 6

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

/** The runs of walls with the building behind them, whichever way the ring turns. */
function frontChains(ring: Point[], isCourtyard: boolean): Point[][] {
  const turn = Math.sign(d3.polygonArea(ring))
  const direction = isCourtyard ? -turn : turn
  const isFront = ([start, end]: Edge) => (end[0] - start[0]) * direction > 0
  const edges = d3.pairs(ring)
  // The ring may start in the middle of a run.
  const firstBack = edges.findIndex(edge => !isFront(edge))
  const ordered = [...edges.slice(firstBack), ...edges.slice(0, firstBack)]
  const chains: Point[][] = []
  for (const edge of ordered) {
    const [, end] = edge
    if (isFront(edge)) {
      chains.at(-1)?.push(end)
    }
    else {
      chains.push([end])
    }
  }
  return chains.filter(({ length }) => length > 1)
}

function slopeAngle([start, end]: Edge): number {
  return Math.atan((end[1] - start[1]) / (end[0] - start[0]))
}

/** A round wall stays whole. */
function splitAtCorners(chain: Point[]): Point[][] {
  const angles = d3.pairs(chain).map(slopeAngle)
  const isCorner = (index: number) => Math.abs(angles[index] - angles[index - 1]) > MIN_CORNER
  const corners = d3.range(1, angles.length).filter(isCorner)
  const ends = [0, ...corners, angles.length]
  return d3.pairs(ends, (from, to) => chain.slice(from, to + 1))
}

function chainDepth(chain: Point[]): number {
  return d3.max(chain, ([, y]) => y)!
}

function overlapAcross(a: Point[], b: Point[]): boolean {
  const [aLeft, aRight] = d3.extent(a, ([x]) => x) as Point
  const [bLeft, bRight] = d3.extent(b, ([x]) => x) as Point
  return aLeft < bRight && bLeft < aRight
}

/** Puts each chain over the farther ones it may hide, in as few layers as possible. */
function layerChains(chains: Point[][]): Point[][][] {
  const layers: Point[][][] = []
  for (const chain of d3.sort(chains, chainDepth)) {
    const overlaps = layers.map(layer => layer.some(other => overlapAcross(other, chain)))
    const level = overlaps.lastIndexOf(true) + 1
    const layer = layers[level] ?? []
    layers[level] = [...layer, chain]
  }
  return layers
}

function raiseWall(face: Point[], rise: number): Point[] {
  const top = lift(face, rise).reverse()
  return [...face, ...top, face[0]]
}

function raiseWalls(footprint: Point[][], rise: number): Point[][][] {
  if (rise === 0) {
    return []
  }
  const chains = footprint.flatMap((ring, index) => frontChains(ring, index > 0))
  return layerChains(chains).map((layer) => {
    const faces = layer.flatMap(splitAtCorners)
    return faces.map(face => raiseWall(face, rise))
  })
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
