export type AssetState
  = | { status: 'idle' | 'loading' }
    | { status: 'ready', value: unknown }
    | { status: 'error', error: string }

/** `path` is relative to the geo asset root ("world-countries.json") or an absolute http(s) URL. */
export type AssetLoader = (path: string) => Promise<unknown>

/** Every remote URL of the map feature, in one place. */
export interface MapSources {
  assetBase: string
  /** Hosted geographies. `{iso3}` and `{level}` are replaced. */
  catalogTemplate: string
  tileJsonUrl: string
  reliefTemplate: string
}

interface AssetEntry {
  state: AssetState
  promise: Promise<unknown>
}

const ABSOLUTE_URL = /^https?:\/\//

const entries = new Map<string, AssetEntry>()

let sources: MapSources = {
  assetBase: 'https://cdn.jsdelivr.net/npm/@blueprint-chart/lib/geo/',
  catalogTemplate: 'https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/{iso3}/ADM{level}/geoBoundaries-{iso3}-ADM{level}_simplified.topojson',
  tileJsonUrl: '',
  reliefTemplate: '',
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

/** The default loader: resolves relative paths against `assetBase`. */
export async function fetchAsset(path: string): Promise<unknown> {
  const url = isAbsoluteUrl(path) ? path : `${sources.assetBase}${path}`
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(String(response.status))
  }
  const text = await response.text()
  return parseJson(text)
}

/** `null` restores the fetch loader. */
export function setAssetLoader(loader: AssetLoader | null): void {
  assetLoader = loader ?? fetchAsset
}

async function settleEntry(entry: AssetEntry, path: string): Promise<unknown> {
  try {
    const value = await assetLoader(path)
    entry.state = { status: 'ready', value }
    return value
  }
  catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause)
    const error = `Could not load ${path}: ${reason}`
    entry.state = { status: 'error', error }
    throw new Error(error, { cause })
  }
}

/** Deduped and cached, failures included: `clearAssets()` allows a retry. */
export function loadAsset(path: string): Promise<unknown> {
  const known = entries.get(path)
  if (known) {
    return known.promise
  }
  const entry: AssetEntry = { state: { status: 'loading' }, promise: Promise.resolve() }
  entry.promise = settleEntry(entry, path)
  entries.set(path, entry)
  return entry.promise
}

export function peekAsset(path: string): AssetState {
  return entries.get(path)?.state ?? { status: 'idle' }
}

export function clearAssets(): void {
  entries.clear()
}
