import * as d3 from 'd3'
import { featureJoin, getSceneTransition } from '../../../transitions'
import type { AttrMap } from '../../../transitions/types'
import { DEFAULT_COLORS } from '../../palettes'
import { numberRepeatedLabels } from '../../parse-data'
import type { LayerConfig } from '../../types'
import { peekInlineBasemap, type Basemap, type RegionFeature } from './basemaps'
import { DASH_STYLES, layersOf, parseInRange } from './config'
import { raiseLayerGroup, registerMapLayer, type MapContext } from './context'
import { labelInk } from './ink'
import { shapeIssue } from './issues'
import { AUTHORED_LABEL, drawLabels, isCovered, LABEL_LINE_HEIGHT, placeLabels, POSITIONS_AROUND, type LabelBox, type LabelCandidate, type LabelPosition } from './labels'
import { findRegion } from './match'
import { noticeText } from './references'
import { clippedRegion, coverRegions, regionCentre, type RegionCover } from './region-labels'
import { textProp } from './regions'
import { isInView } from './symbols'
import { CAPITAL_HEIGHT, tileCodeBox } from './tile-labels'
import { geometryKinds } from './upload'
import { followOutlines } from './view-tween'

type LonLat = [number, number]
type Point = [number, number]
type ShapeKind = 'area' | 'path'

interface Shape {
  /** Region id, or the name of the geometry. */
  id: string
  features: RegionFeature[]
  layer: LayerConfig
}

type ShapeMark = Shape & { key: string }

interface ShapeStyle {
  attrs: AttrMap
  fillOpacity: number
}

const GROUP_CLASSES: Record<ShapeKind, string> = { area: 'bc-map__areas', path: 'bc-map__paths' }
export const SHAPE_GROUPS_SELECTOR = Object.values(GROUP_CLASSES).map(name => `g.${name}`).join()
/** After the labels of the markers, before those of the regions. */
const SHAPE_LABELS_ORDER = 6
const AREAS_ORDER = 20
const PATHS_ORDER = 22
const DEFAULT_AREA_OPACITY = 0.4
const DEFAULT_AREA_STROKE_WIDTH = 1
const DEFAULT_PATH_STROKE_WIDTH = 2
const AREA_LABEL_POSITIONS: LabelPosition[] = ['C', ...POSITIONS_AROUND]
const BESIDE_POSITIONS: LabelPosition[] = ['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW']
const CODE_GAP = 2
/** Half of it goes outside the letters, which leaves some of the gap to the codes. */
const TIGHT_HALO_WIDTH = 1.5
/** Where along a path its label may point when the middle is covered, in order of preference. */
const OTHER_PATH_LABEL_RATIOS = [0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]

/** Dash and gap, relative to the width of the line. */
const DASHES: Record<typeof DASH_STYLES[number], number[]> = {
  solid: [],
  dashed: [3, 2],
  dotted: [1, 2],
}

function canFill({ geometry }: RegionFeature): boolean {
  return geometryKinds(geometry).every(kind => kind === 'polygons')
}

/** A polygon is drawn as its outline. */
function canTrace({ geometry }: RegionFeature): boolean {
  return geometryKinds(geometry).every(kind => kind !== 'points')
}

/** The shape of an uploaded geometry, or what is wrong with it. */
function geometryShape(ctx: MapContext, layer: LayerConfig, name: string): Shape | string {
  const state = peekInlineBasemap(ctx.config, name)
  if (state.status !== 'ready') {
    return 'error' in state ? state.error : ''
  }
  const isArea = layer.kind === 'area'
  const features = state.value.features.filter(isArea ? canFill : canTrace)
  if (features.length === 0) {
    const problem = isArea ? 'has no area to fill' : 'has no line to draw'
    return `Geometry "${name}" ${problem}`
  }
  return { id: name, features, layer }
}

function resolveShape(ctx: MapContext, layer: LayerConfig): Shape | string {
  const issue = shapeIssue(ctx.config.layers, layer)
  if (issue) {
    return noticeText(issue)
  }
  const name = textProp(layer, 'geometry')
  if (name) {
    return geometryShape(ctx, layer, name)
  }
  const region = findRegion(layer.target ?? '', ctx.basemap?.features ?? [])
  return region ? { id: region.properties.id, features: [region], layer } : `Region "${layer.target}" not found`
}

function resolveShapes(ctx: MapContext, kind: ShapeKind): { shapes: ShapeMark[], issues: string[] } {
  const resolved = layersOf(ctx.config, kind).map(layer => resolveShape(ctx, layer))
  const shapes = resolved.filter(shape => typeof shape !== 'string')
  const issues = resolved.filter(shape => typeof shape === 'string')
  const keys = numberRepeatedLabels(shapes.map(({ id }) => id))
  return { shapes: shapes.map((shape, index) => ({ ...shape, key: `${kind}-${keys[index]}` })), issues }
}

export function shapeIds(ctx: MapContext): string[] {
  const { shapes: areas } = resolveShapes(ctx, 'area')
  const { shapes: paths } = resolveShapes(ctx, 'path')
  return [...areas, ...paths].map(({ id }) => id)
}

function dashArray(dash: string | undefined, width: number): string {
  const style = DASH_STYLES.find(name => name === dash) ?? 'solid'
  const lengths = DASHES[style].map(length => length * width)
  return lengths.join() || 'none'
}

function areaStyle(ctx: MapContext, { layer }: Shape): ShapeStyle {
  const [defaultColor] = ctx.options.colors ?? DEFAULT_COLORS
  const stroke = textProp(layer, 'stroke')
  const attrs = {
    'fill': textProp(layer, 'fill') ?? stroke ?? defaultColor,
    'stroke': stroke ?? 'none',
    'stroke-width': parseInRange(layer.props.strokeWidth, [0, Infinity]) ?? DEFAULT_AREA_STROKE_WIDTH,
  }
  const fillOpacity = parseInRange(layer.props.opacity, [0, 1]) ?? DEFAULT_AREA_OPACITY
  return { attrs, fillOpacity }
}

function pathStyle(ctx: MapContext, { layer }: Shape): ShapeStyle {
  const [defaultColor] = ctx.options.colors ?? DEFAULT_COLORS
  const width = parseInRange(layer.props.strokeWidth, [0, Infinity]) ?? DEFAULT_PATH_STROKE_WIDTH
  const attrs = {
    'fill': 'none',
    'stroke': textProp(layer, 'stroke') ?? defaultColor,
    'stroke-width': width,
    'stroke-dasharray': dashArray(textProp(layer, 'dash'), width),
  }
  return { attrs, fillOpacity: 0 }
}

function outlineOf(ctx: MapContext, { features }: Shape): string {
  const collection: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features }
  return ctx.path(collection) ?? ''
}

function drawShapes(ctx: MapContext, kind: ShapeKind): void {
  const { shapes, issues } = resolveShapes(ctx, kind)
  issues.forEach(ctx.notice)
  const group = raiseLayerGroup(ctx.plane, GROUP_CLASSES[kind], shapes.length === 0)
  if (!group) {
    return
  }
  const name = `bc-map__${kind}`
  const styleOf = kind === 'area' ? areaStyle : pathStyle
  // The emphasis owns the opacity itself.
  const attrsOf = (shape: ShapeMark, isShown: boolean): AttrMap => {
    const { attrs, fillOpacity } = styleOf(ctx, shape)
    return {
      ...attrs,
      'data-emphasis-id': shape.id,
      ...(ctx.flight ? {} : { d: outlineOf(ctx, shape) }),
      'stroke-linejoin': 'round',
      'fill-opacity': isShown ? fillOpacity : 0,
      'stroke-opacity': isShown ? 1 : 0,
    }
  }
  featureJoin<ShapeMark>(getSceneTransition(ctx.container), {
    role: 'mark-per-category',
    parent: group,
    selector: `path.${name}`,
    data: shapes,
    key: ({ key }) => key,
    insert: enter => enter.append('path').attr('class', name),
    attrs: shape => attrsOf(shape, true),
    enterFrom: shape => attrsOf(shape, false),
    exitTo: () => ({ 'fill-opacity': 0, 'stroke-opacity': 0 }),
  })
  followOutlines<ShapeMark>(ctx, group, `path.${name}`, outlineOf)
}

function areaCentre(ctx: MapContext, { features }: Shape): LonLat | undefined {
  const largest = d3.greatest(features, feature => ctx.path.area(feature))
  return largest && regionCentre(largest)
}

function linesOf(geometry: GeoJSON.Geometry): GeoJSON.Position[][] {
  switch (geometry.type) {
    case 'LineString': return [geometry.coordinates]
    case 'MultiLineString':
    case 'Polygon': return geometry.coordinates
    case 'MultiPolygon': return geometry.coordinates.flat()
    case 'GeometryCollection': return geometry.geometries.flatMap(linesOf)
    default: return []
  }
}

function lengthOf(coordinates: GeoJSON.Position[]): number {
  return d3.geoLength({ type: 'LineString', coordinates })
}

function longestLine({ features }: Shape): LonLat[] {
  const lines = features.flatMap(({ geometry }) => linesOf(geometry))
  const longest = d3.greatest(lines, lengthOf) ?? []
  return longest as LonLat[]
}

/** Part of the way along a line. */
function pointAlong(line: LonLat[], ratio: number): LonLat | undefined {
  let remaining = lengthOf(line) * ratio
  for (const [start, end] of d3.pairs(line)) {
    const length = d3.geoDistance(start, end)
    if (length > 0 && length >= remaining) {
      return d3.geoInterpolate(start, end)(remaining / length)
    }
    remaining -= length
  }
  return undefined
}

function isVisible(ctx: MapContext, [x, y]: Point): boolean {
  return isInView(ctx, { x, y })
}

function areaAnchor(ctx: MapContext, shape: Shape): Point | null | undefined {
  const centre = areaCentre(ctx, shape)
  return centre && ctx.project(centre)
}

/** The middle of the path, or a point near it when a label or a marker covers the middle. */
function pathAnchor(ctx: MapContext, shape: Shape): Point | null | undefined {
  const line = longestLine(shape)
  const projectAt = (ratio: number): Point | null | undefined => {
    const place = pointAlong(line, ratio)
    return place && ctx.project(place)
  }
  const middle = projectAt(0.5)
  if (!middle || !isCovered(ctx, middle)) {
    return middle
  }
  const others = OTHER_PATH_LABEL_RATIOS.map(projectAt)
  const uncovered = others.find(point => point && isVisible(ctx, point) && !isCovered(ctx, point))
  return uncovered ?? middle
}

function trimBox({ x, y, width, height }: LabelBox, trim: number): LabelBox {
  return { x, y: y + trim, width, height: height - trim * 2 }
}

/** On a tile grid, the center of an area is taken by its code. */
function besideCodes(ctx: MapContext, candidate: LabelCandidate, { features: [tile] }: Shape, basemap: Basemap): LabelCandidate {
  const code = tileCodeBox(ctx, tile)
  const codes = basemap.features.map(feature => tileCodeBox(ctx, feature))
  const withTrim = (trim: number): LabelCandidate => {
    const reach = code.height / 2 - trim
    return {
      ...candidate,
      positions: BESIDE_POSITIONS,
      offset: CODE_GAP,
      extent: { top: reach, bottom: reach, halfWidth: code.width / 2 },
      avoid: codes.map(box => trimBox(box, trim)),
      // The line would strike through the code.
      callout: false,
    }
  }
  const roomy = withTrim(0)
  const [free] = placeLabels([{ ...roomy, required: false }], ctx)
  if (free) {
    return roomy
  }
  // Between two rows of a small grid, only the letters fit: the blank above and below them goes over the codes.
  const blank = (LABEL_LINE_HEIGHT - CAPITAL_HEIGHT) / 2 * AUTHORED_LABEL.fontSize
  const trim = Math.min(blank, code.height / 2)
  return { ...withTrim(trim), haloWidth: TIGHT_HALO_WIDTH }
}

function shapeLabel(ctx: MapContext, shape: Shape): LabelCandidate | undefined {
  const { id, layer } = shape
  const text = textProp(layer, 'label')
  const isArea = layer.kind === 'area'
  const anchor = isArea ? areaAnchor(ctx, shape) : pathAnchor(ctx, shape)
  if (!text || !anchor || !isVisible(ctx, anchor)) {
    return undefined
  }
  const candidate = { ...AUTHORED_LABEL, id, text, anchor, priority: 0 }
  if (isArea && ctx.basemap?.entry.planar) {
    return besideCodes(ctx, candidate, shape, ctx.basemap)
  }
  const positions = isArea ? AREA_LABEL_POSITIONS : BESIDE_POSITIONS
  return { ...candidate, positions }
}

/** On a map clipped to one region, the areas on the others are out of sight. */
function isClippedOut(ctx: MapContext, { layer, features }: Shape): boolean {
  const clipRegion = clippedRegion(ctx)
  const isRegion = !textProp(layer, 'geometry')
  return isRegion && clipRegion !== undefined && features[0] !== clipRegion
}

function toCover(ctx: MapContext, shape: Shape): RegionCover {
  const { attrs, fillOpacity } = areaStyle(ctx, shape)
  return { features: shape.features, fill: String(attrs.fill), opacity: fillOpacity }
}

function labelShapes(ctx: MapContext, shapes: Shape[]): void {
  const shown = shapes.filter(shape => !isClippedOut(ctx, shape))
  const candidates = shown.map(shape => shapeLabel(ctx, shape))
  const labels = candidates.filter(candidate => candidate !== undefined)
  if (labels.length > 0) {
    const inkAt = labelInk(ctx)
    drawLabels(ctx, 'bc-map__shape-labels', labels, inkAt)
  }
}

function drawShapeLabels(ctx: MapContext): void {
  const areas = resolveShapes(ctx, 'area').shapes
  const covers = areas.map(area => toCover(ctx, area))
  coverRegions(ctx, covers)
  labelShapes(ctx, areas)
  const paths = resolveShapes(ctx, 'path').shapes
  // The label of a path points where those of the areas leave it free.
  labelShapes(ctx, paths)
}

registerMapLayer('shape-labels', drawShapeLabels, SHAPE_LABELS_ORDER, true)
// Also called without a layer, so that the shapes of the previous scene leave.
registerMapLayer('area', ctx => drawShapes(ctx, 'area'), AREAS_ORDER, true)
registerMapLayer('path', ctx => drawShapes(ctx, 'path'), PATHS_ORDER, true)
