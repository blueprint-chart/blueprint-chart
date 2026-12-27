import * as d3 from 'd3'
import { featureJoin, getSceneTransition } from '../../../transitions'
import type { AttrMap } from '../../../transitions/types'
import { DEFAULT_COLORS } from '../../palettes'
import { numberRepeatedLabels } from '../../parse-data'
import type { LayerConfig } from '../../types'
import { peekInlineBasemap, type Basemap, type RegionFeature } from './basemaps'
import { layersOf, parseInRange } from './config'
import { raiseLayerGroup, registerMapLayer, type MapContext } from './context'
import { mapInk } from './ink'
import { AUTHORED_LABEL, drawLabels, POSITIONS_AROUND, type LabelCandidate, type LabelPosition } from './labels'
import { findRegion } from './match'
import { clippedRegion, coverRegions, regionCentre, type RegionCover } from './region-labels'
import { textProp } from './regions'
import { isInView } from './symbols'
import { tileCodeBox } from './tile-labels'
import { geometryKinds } from './upload'
import { followOutlines } from './view-tween'

type LonLat = [number, number]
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

/** Dash and gap, relative to the width of the line. */
const DASHES = new Map<string, [number, number]>([
  ['dashed', [3, 2]],
  ['dotted', [1, 2]],
])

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
  const name = textProp(layer, 'geometry')
  if (name) {
    return geometryShape(ctx, layer, name)
  }
  if (layer.kind === 'path') {
    return 'A path needs a geometry'
  }
  if (!layer.target) {
    return 'An area needs a region or a geometry'
  }
  const region = findRegion(layer.target, ctx.basemap?.features ?? [])
  return region ? { id: region.properties.id, features: [region], layer } : `Region "${layer.target}" not found`
}

function resolveShapes(ctx: MapContext, kind: ShapeKind): { shapes: ShapeMark[], issues: string[] } {
  const resolved = layersOf(ctx.config, kind).map(layer => resolveShape(ctx, layer))
  const shapes = resolved.filter(shape => typeof shape !== 'string')
  const issues = resolved.filter(shape => typeof shape === 'string')
  const keys = numberRepeatedLabels(shapes.map(({ id }) => id))
  return { shapes: shapes.map((shape, index) => ({ ...shape, key: `${kind}-${keys[index]}` })), issues }
}

function dashArray(dash: string | undefined, width: number): string {
  const lengths = DASHES.get(dash ?? '')
  return lengths ? lengths.map(length => length * width).join() : 'none'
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

/** Halfway along the longest line. */
function pathMidpoint({ features }: Shape): LonLat | undefined {
  const lines = features.flatMap(({ geometry }) => linesOf(geometry))
  const longest = d3.greatest(lines, lengthOf) ?? []
  let remaining = lengthOf(longest) / 2
  for (const [start, end] of d3.pairs(longest as LonLat[])) {
    const length = d3.geoDistance(start, end)
    if (length > 0 && length >= remaining) {
      return d3.geoInterpolate(start, end)(remaining / length)
    }
    remaining -= length
  }
  return undefined
}

/** On a tile grid, the center of an area is taken by its code. */
function roomBesideCodes(ctx: MapContext, { features: [tile] }: Shape, basemap: Basemap): Partial<LabelCandidate> {
  const { width, height } = tileCodeBox(ctx, tile)
  return {
    positions: BESIDE_POSITIONS,
    offset: CODE_GAP,
    extent: { top: height / 2, bottom: height / 2, halfWidth: width / 2 },
    avoid: basemap.features.map(feature => tileCodeBox(ctx, feature)),
    // The line would strike through the code.
    callout: false,
  }
}

function shapeLabel(ctx: MapContext, shape: Shape): LabelCandidate | undefined {
  const { id, layer } = shape
  const text = textProp(layer, 'label')
  const isArea = layer.kind === 'area'
  const lonLat = isArea ? areaCentre(ctx, shape) : pathMidpoint(shape)
  const anchor = lonLat && ctx.project(lonLat)
  if (!text || !anchor || !isInView(ctx, { x: anchor[0], y: anchor[1] })) {
    return undefined
  }
  const candidate = { ...AUTHORED_LABEL, ...mapInk(ctx), id, text, anchor, priority: 0 }
  if (isArea && ctx.basemap?.entry.planar) {
    return { ...candidate, ...roomBesideCodes(ctx, shape, ctx.basemap) }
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

function drawShapeLabels(ctx: MapContext): void {
  const areas = resolveShapes(ctx, 'area').shapes
  const covers = areas.map(area => toCover(ctx, area))
  coverRegions(ctx, covers)
  const paths = resolveShapes(ctx, 'path').shapes
  const shown = [...areas, ...paths].filter(shape => !isClippedOut(ctx, shape))
  const candidates = shown.map(shape => shapeLabel(ctx, shape))
  const labels = candidates.filter(candidate => candidate !== undefined)
  if (labels.length > 0) {
    drawLabels(ctx, 'bc-map__shape-labels', labels)
  }
}

registerMapLayer('shape-labels', drawShapeLabels, SHAPE_LABELS_ORDER, true)
// Also called without a layer, so that the shapes of the previous scene leave.
registerMapLayer('area', ctx => drawShapes(ctx, 'area'), AREAS_ORDER, true)
registerMapLayer('path', ctx => drawShapes(ctx, 'path'), PATHS_ORDER, true)
