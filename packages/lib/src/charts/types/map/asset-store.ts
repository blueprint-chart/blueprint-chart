import { version } from '../../../../package.json'

export type AssetState<T = unknown>
  = | { status: 'idle' | 'loading' }
    | { status: 'ready', value: T }
    | { status: 'error', error: string }

/** `path` is relative to the geo asset root ("world-countries.json") or an absolute http(s) URL. */
export type AssetLoader = (path: string) => Promise<unknown>

/** Every remote source of the map feature, in one place. */
export interface MapSources {
  assetBase: string
  /** Hosted geographies. `{iso3}` and `{level}` are replaced. */
  catalogTemplate: string
  tileJsonUrl: string
  /** Who to credit for the tiles of `tileJsonUrl`. */
  tileAttribution: string
  /** Elevation tiles, in the terrarium encoding. `{z}`, `{x}` and `{y}` are replaced. */
  reliefTemplate: string
  /** Who to credit for the tiles of `reliefTemplate`. */
  reliefAttribution: string
}

interface AssetEntry<T> {
  state: AssetState<T>
  promise: Promise<T>
}

type AssetEntries<T> = Map<string, AssetEntry<T>>

const ABSOLUTE_URL = /^https?:\/\//
/** For a server to start answering. A slow download may then take as long as it needs. */
const ANSWER_TIMEOUT_MS = 20_000

const jsonEntries: AssetEntries<unknown> = new Map()
const binaryEntries: AssetEntries<ArrayBuffer> = new Map()

let sources: MapSources = {
  assetBase: `https://cdn.jsdelivr.net/npm/@blueprint-chart/lib@${version}/geo/`,
  catalogTemplate: 'https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/{iso3}/ADM{level}/geoBoundaries-{iso3}-ADM{level}_simplified.topojson',
  tileJsonUrl: 'https://tiles.openfreemap.org/planet',
  tileAttribution: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
  reliefTemplate: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  reliefAttribution: 'USGS, NOAA, Copernicus terrain data',
}

let assetLoader: AssetLoader = fetchAsset

export function configureMapSources(overrides: Partial<MapSources>): void {
  sources = { ...sources, ...overrides }
}

export function mapSources(): MapSources {
  return sources
}

export function isAbsoluteUrl(path: string): boolean {
  return ABSOLUTE_URL.test(path)
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  }
  catch (cause) {
    throw new Error('not JSON', { cause })
  }
}

async function fetchInTime(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ANSWER_TIMEOUT_MS)
  try {
    return await fetch(url, { signal: controller.signal })
  }
  finally {
    clearTimeout(timer)
  }
}

/** Resolves relative paths against `assetBase`. */
async function fetchFile(path: string): Promise<Response> {
  const url = isAbsoluteUrl(path) ? path : `${sources.assetBase}${path}`
  const response = await fetchInTime(url)
  if (!response.ok) {
    throw new Error(String(response.status))
  }
  return response
}

/** The default loader. */
export async function fetchAsset(path: string): Promise<unknown> {
  const response = await fetchFile(path)
  const text = await response.text()
  return parseJson(text)
}

async function fetchBinary(path: string): Promise<ArrayBuffer> {
  const response = await fetchFile(path)
  return response.arrayBuffer()
}

/** `null` restores the fetch loader. */
export function setAssetLoader(loader: AssetLoader | null): void {
  assetLoader = loader ?? fetchAsset
}

async function settleEntry<T>(entry: AssetEntry<T>, path: string, load: (path: string) => Promise<T>): Promise<T> {
  try {
    const value = await load(path)
    entry.state = { status: 'ready', value }
    return value
  }
  catch (cause) {
    const error = `Could not load ${path}`
    entry.state = { status: 'error', error }
    throw new Error(error, { cause })
  }
}

function loadOnce<T>(entries: AssetEntries<T>, path: string, load: (path: string) => Promise<T>): Promise<T> {
  const known = entries.get(path)
  if (known) {
    return known.promise
  }
  const entry = { state: { status: 'loading' } } as AssetEntry<T>
  entry.promise = settleEntry(entry, path, load)
  entries.set(path, entry)
  return entry.promise
}

/** Deduped and cached, failures included: `forgetFailedAssets()` allows a retry. */
export function loadAsset(path: string): Promise<unknown> {
  return loadOnce(jsonEntries, path, assetLoader)
}

export function peekAsset(path: string): AssetState {
  return jsonEntries.get(path)?.state ?? { status: 'idle' }
}

/** Same contract as `loadAsset`, for the raw bytes of a file. Always fetched, in Node too. */
export function loadBinaryAsset(url: string): Promise<ArrayBuffer> {
  return loadOnce(binaryEntries, url, fetchBinary)
}

export function peekBinaryAsset(url: string): AssetState<ArrayBuffer> {
  return binaryEntries.get(url)?.state ?? { status: 'idle' }
}

export function forgetAsset(path: string): void {
  jsonEntries.delete(path)
}

/** Only for a retry that someone asked for: a map that asks again by itself would never settle while offline. */
export function forgetFailedAssets(): void {
  for (const entries of [jsonEntries, binaryEntries]) {
    const failed = [...entries].filter(([, { state }]) => state.status === 'error')
    failed.forEach(([path]) => entries.delete(path))
  }
}

export function clearAssets(): void {
  jsonEntries.clear()
  binaryEntries.clear()
}
