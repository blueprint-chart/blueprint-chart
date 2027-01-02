import { feature } from 'topojson-client'
import { nearest } from '../../../dsl/suggest'
import type { LayerConfig } from '../../types'
import { forgetAsset, forgetFailedAssets, loadAsset, mapSources, peekAsset } from './asset-store'
import { isCatalogPending, isLeftOutOfCatalog, peekCatalogLabel } from './catalog'
import type { MapConfig } from './config'
import { geometryIssue, noticeText, type ReferenceIssue } from './references'
import { geometryFeatures, GeometryImportError } from './upload'

const GEOMETRY_PREFIX = 'geometry:'

export type ProjectionName = 'equal-earth' | 'natural-earth' | 'mercator' | 'albers-usa' | 'conic-conformal' | 'conic-equal-area' | 'orthographic'
export type MatchKey = 'name' | 'iso2' | 'iso3' | 'fips' | 'nuts'

export interface RegionProps {
  id: string
  name: string
  /** Of a country whose name is a local one. */
  nameEn?: string
  iso2?: string
  iso3?: string
  fips?: string
  nuts?: string
}

export type RegionFeature = GeoJSON.Feature<GeoJSON.Geometry, RegionProps>

/** West and south, then east and north. */
export type LonLatBox = [[number, number], [number, number]]

export interface BasemapEntry {
  id: string
  label: string
  file: string
  defaultProjection: ProjectionName
  keys: MatchKey[]
  attribution: string
  /** Limit on the use of the boundaries, to show to whoever picks them. */
  licenceNote?: string
  planar?: boolean
  /** Around the land to frame by default. */
  mainBox?: LonLatBox
}

export interface Basemap {
  entry: BasemapEntry
  features: RegionFeature[]
  /** The basemap with every region, when this one leaves some out. */
  whole?: Basemap
}

export type BasemapState
  = | { status: 'idle' | 'loading' }
    | { status: 'ready', value: Basemap }
    | { status: 'error', error: string }

type Topology = Parameters<typeof feature>[0]

interface HostedProps {
  shapeID: string
  /** The source leaves a few regions unnamed. */
  shapeName: string | null
  shapeISO: string | null
}

const HOSTED_ID = /^gb:([A-Z]{3})-ADM([0-2])$/

const NON_COMMERCIAL_NOTE = 'Non-commercial use only'
/** Without Antarctica. */
const WORLD_BOX: LonLatBox = [[-180, -60], [180, 90]]
/** From Iceland to Turkey and from Crete to the North Cape, without Svalbard, Madeira and the Azores. */
const EUROPE_BOX: LonLatBox = [[-25, 34], [45, 72]]

export const CORE_BASEMAPS: BasemapEntry[] = [
  {
    id: 'world-countries',
    label: 'World countries',
    file: 'world-countries.json',
    defaultProjection: 'equal-earth',
    keys: ['name', 'iso2', 'iso3'],
    attribution: 'Natural Earth',
    mainBox: WORLD_BOX,
  },
  {
    id: 'continents',
    label: 'Continents',
    file: 'continents.json',
    defaultProjection: 'equal-earth',
    keys: ['name'],
    attribution: 'Natural Earth',
    mainBox: WORLD_BOX,
  },
  {
    id: 'us-states',
    label: 'US states',
    file: 'us-states.json',
    defaultProjection: 'albers-usa',
    keys: ['name', 'iso2', 'fips'],
    attribution: 'US Census Bureau',
  },
  {
    id: 'us-counties',
    label: 'US counties',
    file: 'us-counties.json',
    defaultProjection: 'albers-usa',
    keys: ['fips', 'name'],
    attribution: 'US Census Bureau',
  },
  {
    id: 'nuts-0',
    label: 'Europe, countries (NUTS 0)',
    file: 'nuts-0.json',
    defaultProjection: 'conic-conformal',
    keys: ['nuts', 'name', 'iso2', 'iso3'],
    attribution: '© EuroGeographics',
    licenceNote: NON_COMMERCIAL_NOTE,
    mainBox: EUROPE_BOX,
  },
  {
    id: 'nuts-1',
    label: 'Europe, major regions (NUTS 1)',
    file: 'nuts-1.json',
    defaultProjection: 'conic-conformal',
    keys: ['nuts', 'name'],
    attribution: '© EuroGeographics',
    licenceNote: NON_COMMERCIAL_NOTE,
    mainBox: EUROPE_BOX,
  },
  {
    id: 'nuts-2',
    label: 'Europe, regions (NUTS 2)',
    file: 'nuts-2.json',
    defaultProjection: 'conic-conformal',
    keys: ['nuts', 'name'],
    attribution: '© EuroGeographics',
    licenceNote: NON_COMMERCIAL_NOTE,
    mainBox: EUROPE_BOX,
  },
  {
    id: 'us-states-hex',
    label: 'US states, hexagons',
    file: 'us-states-hex.json',
    defaultProjection: 'albers-usa',
    keys: ['name', 'iso2', 'fips'],
    attribution: 'Blueprint Chart',
    planar: true,
  },
  {
    id: 'eu-countries-tiles',
    label: 'Europe, tiles',
    file: 'eu-countries-tiles.json',
    defaultProjection: 'conic-conformal',
    keys: ['name', 'iso2', 'iso3'],
    attribution: 'Blueprint Chart',
    planar: true,
  },
  {
    id: 'world-countries-tiles',
    label: 'World, tiles',
    file: 'world-countries-tiles.json',
    defaultProjection: 'equal-earth',
    keys: ['name', 'iso2', 'iso3'],
    attribution: 'Blueprint Chart',
    planar: true,
  },
]

/** `basemap = "none"`: no regions, for a map of background tiles or markers only. */
const EMPTY_BASEMAP: Basemap = {
  entry: {
    id: 'none',
    label: 'None',
    file: '',
    defaultProjection: 'mercator',
    keys: [],
    attribution: '',
  },
  features: [],
}

/** Keyed by the raw asset, so a cleared asset store drops the conversion too. */
const convertedBasemaps = new WeakMap<object, Basemap>()

function hostedEntry(id: string): BasemapEntry | undefined {
  const [, iso3, level] = HOSTED_ID.exec(id) ?? []
  if (!iso3) {
    return undefined
  }
  const { catalogTemplate } = mapSources()
  const countryTemplate = catalogTemplate.replaceAll('{iso3}', iso3)
  return {
    id,
    label: `${iso3} ADM${level}`,
    file: countryTemplate.replaceAll('{level}', level),
    defaultProjection: 'conic-equal-area',
    keys: ['name', 'iso3'],
    attribution: 'geoBoundaries',
  }
}

/** A core basemap, a hosted geography such as `gb:FRA-ADM1`, or `none`. */
export function findBasemapEntry(id: string): BasemapEntry | undefined {
  if (id === EMPTY_BASEMAP.entry.id) {
    return EMPTY_BASEMAP.entry
  }
  return CORE_BASEMAPS.find(entry => entry.id === id) ?? hostedEntry(id)
}

/** ISO 3 code of the country that a hosted geography shows. */
export function hostedCountry(id: string): string | undefined {
  return HOSTED_ID.exec(id)?.[1]
}

export function isHosted(entry: BasemapEntry): boolean {
  return HOSTED_ID.test(entry.id)
}

function unknownBasemapMessage(id: string): string {
  return `Unknown basemap "${id}"`
}

function catalogIssue(id: string): ReferenceIssue | undefined {
  if (findBasemapEntry(id)) {
    return undefined
  }
  const suggestion = nearest(id, CORE_BASEMAPS.map(entry => entry.id))
  return { code: 'unknown-basemap', key: 'basemap', message: unknownBasemapMessage(id), suggestion }
}

/** Whether a hosted geography that failed to load does not exist, as far as the catalog can tell. */
export function isUnlisted(entry: BasemapEntry): boolean {
  return isHosted(entry) && isLeftOutOfCatalog(entry.id)
}

/** Names the basemap as the pickers do. */
function failureMessage(entry: BasemapEntry): string {
  if (isUnlisted(entry)) {
    return unknownBasemapMessage(entry.id)
  }
  const name = peekCatalogLabel(entry.id) ?? entry.label
  return `Could not load the map "${name}"`
}

/** Whether the catalog may still bring the name of a hosted geography. */
export function isNamePending(entry: BasemapEntry): boolean {
  return isHosted(entry) && isCatalogPending()
}

function readFeatures<P>(topology: Topology): GeoJSON.Feature<GeoJSON.Geometry, P>[] {
  const [objectName] = Object.keys(topology.objects)
  const { features } = feature(topology, objectName) as unknown as GeoJSON.FeatureCollection<GeoJSON.Geometry, P>
  if (!features) {
    throw new Error('no region collection')
  }
  return features
}

function toRegionProps({ shapeID, shapeName, shapeISO }: HostedProps): RegionProps {
  const props: RegionProps = { id: shapeID, name: shapeName ?? '' }
  if (shapeISO?.length === 2) {
    props.iso2 = shapeISO
  }
  if (shapeISO?.length === 3) {
    props.iso3 = shapeISO
  }
  return props
}

function readHostedRegions(topology: Topology): RegionFeature[] {
  const features = readFeatures<HostedProps>(topology)
  return features.map(hosted => ({ ...hosted, properties: toRegionProps(hosted.properties) }))
}

function toBasemap(entry: BasemapEntry, asset: unknown): Basemap {
  const topology = asset as Topology
  const converted = convertedBasemaps.get(topology)
  if (converted) {
    return converted
  }
  const features = isHosted(entry) ? readHostedRegions(topology) : readFeatures<RegionProps>(topology)
  const basemap: Basemap = { entry, features }
  convertedBasemaps.set(topology, basemap)
  return basemap
}

async function loadEntryAsset(entry: BasemapEntry): Promise<unknown> {
  try {
    return await loadAsset(entry.file)
  }
  catch (cause) {
    throw new Error(failureMessage(entry), { cause })
  }
}

export async function loadBasemap(id: string): Promise<Basemap> {
  if (id === EMPTY_BASEMAP.entry.id) {
    return EMPTY_BASEMAP
  }
  const issue = catalogIssue(id)
  if (issue) {
    throw new Error(noticeText(issue))
  }
  const entry = findBasemapEntry(id)!
  const asset = await loadEntryAsset(entry)
  try {
    return toBasemap(entry, asset)
  }
  catch (cause) {
    throw new Error(failureMessage(entry), { cause })
  }
}

export function peekBasemap(id: string): BasemapState {
  if (id === EMPTY_BASEMAP.entry.id) {
    return { status: 'ready', value: EMPTY_BASEMAP }
  }
  const issue = catalogIssue(id)
  if (issue) {
    return { status: 'error', error: noticeText(issue) }
  }
  const entry = findBasemapEntry(id)!
  const state = peekAsset(entry.file)
  if (state.status === 'error') {
    return { status: 'error', error: failureMessage(entry) }
  }
  if (state.status !== 'ready') {
    return state
  }
  try {
    const value = toBasemap(entry, state.value)
    return { status: 'ready', value }
  }
  catch {
    return { status: 'error', error: failureMessage(entry) }
  }
}

/** Lets everything that failed be asked for again, along with a file that is not a basemap. */
export function forgetFailedBasemap(id: string): void {
  forgetFailedAssets()
  const entry = findBasemapEntry(id)
  if (entry && peekBasemap(id).status === 'error') {
    forgetAsset(entry.file)
  }
}

/** Name of the geometry block that `basemap = "geometry:name"` refers to. */
export function geometryName(basemap: string): string | undefined {
  return basemap.startsWith(GEOMETRY_PREFIX) ? basemap.slice(GEOMETRY_PREFIX.length) : undefined
}

/** What is wrong with the name of a basemap, be it a geometry of the chart or in the catalog. */
export function basemapIssue(layers: LayerConfig[], basemap: string): ReferenceIssue | undefined {
  const name = geometryName(basemap)
  if (name === undefined) {
    return basemap ? catalogIssue(basemap) : undefined
  }
  const issue = geometryIssue(layers, name)
  const suggestion = issue?.suggestion && `${GEOMETRY_PREFIX}${issue.suggestion}`
  return issue && { ...issue, key: 'basemap', suggestion }
}

/** Sync: a basemap from a geometry layer of the chart. Undefined when the name is not defined. */
export function inlineBasemap(config: Pick<MapConfig, 'layers'>, name: string): Basemap | undefined {
  const layer = config.layers.find(({ kind, target }) => kind === 'geometry' && target === name)
  if (!layer) {
    return undefined
  }
  const topojson = String(layer.props.topojson ?? '')
  const features = geometryFeatures(topojson)
  const id = `${GEOMETRY_PREFIX}${name}`
  const entry: BasemapEntry = { id, label: name, file: '', defaultProjection: 'mercator', keys: ['name'], attribution: '' }
  return { entry, features }
}

export function peekInlineBasemap(config: Pick<MapConfig, 'layers'>, name: string): BasemapState {
  try {
    const issue = geometryIssue(config.layers, name)
    if (issue) {
      return { status: 'error', error: noticeText(issue) }
    }
    const value = inlineBasemap(config, name)!
    return { status: 'ready', value }
  }
  catch (error) {
    if (error instanceof GeometryImportError) {
      return { status: 'error', error: `Geometry "${name}" could not be read` }
    }
    throw error
  }
}

/** The basemap a map asks for, be it uploaded with the chart or from the catalog. */
export function peekMapBasemap(config: MapConfig): BasemapState {
  const issue = basemapIssue(config.layers, config.basemap)
  if (issue) {
    return { status: 'error', error: noticeText(issue) }
  }
  const name = geometryName(config.basemap)
  return name === undefined ? peekBasemap(config.basemap) : peekInlineBasemap(config, name)
}
