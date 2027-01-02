import { loadAsset, peekAsset } from './asset-store'
import { normalizeName } from './match'

/** A geography hosted online, to use as `basemap = "gb:FRA-ADM1"`. */
export interface CatalogEntry {
  id: string
  label: string
  country: string
  iso3: string
  level: 0 | 1 | 2
}

const CATALOG_FILE = 'catalog.json'
const DEFAULT_LIMIT = 20

export async function loadCatalog(): Promise<CatalogEntry[]> {
  const entries = await loadAsset(CATALOG_FILE)
  return entries as CatalogEntry[]
}

export function isCatalogPending(): boolean {
  const { status } = peekAsset(CATALOG_FILE)
  return status === 'idle' || status === 'loading'
}

/** Undefined until the catalog has loaded. */
function peekCatalog(): CatalogEntry[] | undefined {
  const state = peekAsset(CATALOG_FILE)
  return state.status === 'ready' && Array.isArray(state.value) ? state.value : undefined
}

/** Undefined until the catalog has loaded, or when it does not list the geography. */
export function peekCatalogLabel(id: string): string | undefined {
  return peekCatalog()?.find(entry => entry.id === id)?.label
}

/** False until the catalog has loaded. */
export function isLeftOutOfCatalog(id: string): boolean {
  const entries = peekCatalog()
  return entries !== undefined && !entries.some(entry => entry.id === id)
}

function searchWords({ label, iso3 }: CatalogEntry): string[] {
  const text = normalizeName(`${label} ${iso3}`)
  return text.split(' ')
}

/** Every word of the query must start a word of the entry. Countries that start with the query come first. */
export function searchCatalog(entries: CatalogEntry[], query: string, limit = DEFAULT_LIMIT): CatalogEntry[] {
  const terms = normalizeName(query).split(' ')
  const matches = entries.filter((entry) => {
    const words = searchWords(entry)
    return terms.every(term => words.some(word => word.startsWith(term)))
  })
  const startsWithQuery = ({ country }: CatalogEntry) => normalizeName(country).startsWith(terms[0])
  const first = matches.filter(startsWithQuery)
  const others = matches.filter(entry => !startsWithQuery(entry))
  return [...first, ...others].slice(0, limit)
}
