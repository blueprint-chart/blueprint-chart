import { levenshtein } from '../../../dsl/suggest'
import type { MatchKey, RegionFeature } from './basemaps'

export interface MatchResult {
  /** The key actually used, with `'auto'` resolved. */
  key: MatchKey
  /** One entry per input label, in the same order. */
  rows: (RegionFeature | undefined)[]
  /** Region id to row index. The first exact match wins, then the first approximate one. */
  rowByRegion: Map<string, number>
  /** Labels with no region, or with several to choose from. */
  unmatched: string[]
  /** Labels matched by approximation, with the name of the region they got. */
  fuzzy: { label: string, region: string }[]
  /** Labels that matched a region another row already took. */
  duplicates: string[]
}

export interface RegionSuggestion {
  id: string
  name: string
  /** What a row's label must be to match this region: its name, or its code. */
  value: string
}

type RegionLookup = (label: string) => RegionFeature | undefined
/** A value shared by several regions, such as a county name, maps to undefined. */
type RegionIndex = Map<string, RegionFeature | undefined>

/** The regions of a basemap never change, but each edit of the data matches them again. */
const indexesByFeatures = new WeakMap<RegionFeature[], Map<MatchKey, RegionIndex>>()

/** In tie-break order. */
export const MATCH_KEYS: MatchKey[] = ['iso3', 'iso2', 'fips', 'nuts', 'name']
const MIN_FUZZY_LENGTH = 5
/** Two edits would match "North Africa" to South Africa. */
const MAX_EDITS = 1
/** Edits per character. Less similar names look like valid fixes, but are other places. */
const MAX_SUGGESTION_DISTANCE = 0.4

/** Normalized country names that differ from the basemap's, by ISO 3166 alpha-3 code. */
const COUNTRY_ALIASES: Record<string, string[]> = {
  ARE: ['uae'],
  ATG: ['antigua and barbuda'],
  BHS: ['bahamas the'],
  BIH: ['bosnia and herzegovina', 'bosnia herzegovina', 'bosnia'],
  BOL: ['bolivia plurinational state of', 'plurinational state of bolivia'],
  BRN: ['brunei darussalam'],
  CAF: ['central african republic', 'car'],
  CIV: ['ivory coast'],
  COD: [
    'dr congo',
    'drc',
    'congo dr',
    'congo drc',
    'congo dem rep',
    'congo kinshasa',
    'congo democratic republic of the',
    'congo the democratic republic of the',
    'democratic republic of the congo',
    'democratic republic of congo',
  ],
  COG: ['republic of the congo', 'republic of congo', 'congo republic', 'congo rep', 'congo brazzaville'],
  CPV: ['cape verde'],
  CYN: ['northern cyprus'],
  CZE: ['czech republic'],
  DOM: ['dominican republic'],
  EGY: ['egypt arab rep'],
  ESH: ['western sahara'],
  FLK: ['falkland islands', 'falkland islands malvinas'],
  FSM: ['micronesia fed sts', 'micronesia federated states of', 'federated states of micronesia'],
  GBR: ['uk', 'great britain', 'britain', 'united kingdom of great britain and northern ireland'],
  GMB: ['gambia the'],
  GNQ: ['equatorial guinea'],
  HKG: ['hong kong sar china', 'china hong kong sar', 'hong kong sar'],
  IRN: ['iran islamic republic of', 'iran islamic rep', 'islamic republic of iran'],
  KGZ: ['kyrgyz republic'],
  KNA: ['saint kitts and nevis'],
  KOR: ['korea rep', 'korea republic of', 'korea south', 'republic of korea'],
  LAO: ['lao pdr', 'lao people s democratic republic'],
  LCA: ['st lucia'],
  MDA: ['republic of moldova', 'moldova republic of'],
  MHL: ['marshall islands'],
  MKD: ['macedonia'],
  MMR: ['burma'],
  NLD: ['holland'],
  PRK: [
    'korea dem people s rep',
    'korea democratic people s republic of',
    'korea north',
    'democratic people s republic of korea',
    'dprk',
  ],
  PSE: ['state of palestine', 'palestine state of', 'palestinian territories'],
  RUS: ['russian federation'],
  SLB: ['solomon islands'],
  SSD: ['south sudan'],
  SVK: ['slovak republic'],
  SWZ: ['swaziland'],
  SYR: ['syrian arab republic'],
  TLS: ['east timor'],
  TUR: ['turkiye'],
  TZA: ['united republic of tanzania', 'tanzania united republic of'],
  USA: ['united states', 'usa', 'us'],
  VAT: ['vatican city', 'holy see'],
  VCT: ['st vincent and the grenadines', 'saint vincent and the grenadines'],
  VEN: ['venezuela rb', 'venezuela bolivarian republic of'],
  VNM: ['viet nam'],
  YEM: ['yemen rep'],
}

export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}|\./gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^the /, '')
}

function normalizeCode(code: string, key: MatchKey): string {
  const normalized = code.trim().toUpperCase()
  // Spreadsheets read FIPS codes as numbers and drop their leading zeros.
  return key === 'fips' ? normalized.replace(/^0+/, '') : normalized
}

function normalizeLabel(label: string, key: MatchKey): string {
  return key === 'name' ? normalizeName(label) : normalizeCode(label, key)
}

function indexRegions(features: RegionFeature[], key: MatchKey): RegionIndex {
  const index: RegionIndex = new Map()
  for (const feature of features) {
    const value = normalizeLabel(feature.properties[key] ?? '', key)
    if (value) {
      const isShared = index.has(value)
      index.set(value, isShared ? undefined : feature)
    }
  }
  return index
}

function aliasesOf({ properties }: RegionFeature): string[] {
  const { iso3 = '', nameEn } = properties
  const aliases = COUNTRY_ALIASES[iso3] ?? []
  return nameEn ? [normalizeName(nameEn), ...aliases] : aliases
}

function addAliases(index: RegionIndex, features: RegionFeature[]): void {
  for (const feature of features) {
    for (const alias of aliasesOf(feature)) {
      if (!index.has(alias)) {
        index.set(alias, feature)
      }
    }
  }
}

function buildIndex(features: RegionFeature[], key: MatchKey): RegionIndex {
  const index = indexRegions(features, key)
  if (key === 'name') {
    addAliases(index, features)
  }
  return index
}

function indexSpellings(features: RegionFeature[], key: MatchKey): RegionIndex {
  const indexes = indexesByFeatures.get(features) ?? new Map<MatchKey, RegionIndex>()
  const index = indexes.get(key) ?? buildIndex(features, key)
  indexes.set(key, index)
  indexesByFeatures.set(features, indexes)
  return index
}

function fuzzyLookup(features: RegionFeature[]): RegionLookup {
  const candidates = features.map((feature) => {
    const name = normalizeName(feature.properties.name)
    return { feature, spellings: [name, ...aliasesOf(feature)] }
  })
  return (label) => {
    const name = normalizeName(label)
    if (name.length < MIN_FUZZY_LENGTH) {
      return undefined
    }
    const isClose = (spelling: string) => {
      const lengthGap = Math.abs(name.length - spelling.length)
      return lengthGap <= MAX_EDITS && levenshtein(name, spelling) <= MAX_EDITS
    }
    const close = candidates.filter(({ spellings }) => spellings.some(isClose))
    return close.length === 1 ? close[0].feature : undefined
  }
}

function detectKey(labels: string[], features: RegionFeature[]): { key: MatchKey, matches: string[] } {
  let best: { key: MatchKey, matches: string[] } = { key: 'name', matches: [] }
  for (const key of MATCH_KEYS) {
    const index = indexSpellings(features, key)
    const matches = labels.filter(label => index.get(normalizeLabel(label, key)))
    if (matches.length > best.matches.length) {
      best = { key, matches }
    }
  }
  return best
}

/** The labels that match a region exactly, by the key that suits them best. */
export function exactMatches(labels: string[], features: RegionFeature[]): string[] {
  return detectKey(labels, features).matches
}

function claimRegions(rowByRegion: Map<string, number>, regions: (RegionFeature | undefined)[]): void {
  regions.forEach((region, row) => {
    if (region && !rowByRegion.has(region.properties.id)) {
      rowByRegion.set(region.properties.id, row)
    }
  })
}

/**
 * Match each data label to a basemap region, by name or by code. Codes match
 * exactly; names also match through aliases and small typos. A label shared by
 * several regions matches none of them. `'auto'` picks the key with the most
 * exact matches, or `'name'` when nothing matches.
 */
export function matchRegions(labels: string[], features: RegionFeature[], key: MatchKey | 'auto' = 'auto'): MatchResult {
  const resolvedKey = key === 'auto' ? detectKey(labels, features).key : key
  const index = indexSpellings(features, resolvedKey)
  const findFuzzy = fuzzyLookup(features)
  const spellings = labels.map(label => normalizeLabel(label, resolvedKey))
  const exact = spellings.map(spelling => index.get(spelling))
  const approximate = labels.map((label, row) => {
    const canApproximate = resolvedKey === 'name' && !index.has(spellings[row])
    return canApproximate ? findFuzzy(label) : undefined
  })
  const rows = labels.map((_, row) => exact[row] ?? approximate[row])
  const result: MatchResult = { key: resolvedKey, rows, rowByRegion: new Map(), unmatched: [], fuzzy: [], duplicates: [] }

  claimRegions(result.rowByRegion, exact)
  claimRegions(result.rowByRegion, approximate)

  labels.forEach((label, row) => {
    const region = rows[row]
    if (!region) {
      result.unmatched.push(label)
      return
    }
    if (approximate[row]) {
      result.fuzzy.push({ label, region: region.properties.name })
    }
    if (result.rowByRegion.get(region.properties.id) !== row) {
      result.duplicates.push(label)
    }
  })

  return result
}

/** Edits per character: by raw edits, short aliases such as "drc" would look close to any short label. */
function relativeDistance(a: string, b: string): number {
  const length = Math.max(a.length, b.length, 1)
  return levenshtein(a, b) / length
}

/** The regions with a name or a code close to a label, nearest first. */
export function suggestRegions(label: string, features: RegionFeature[], key: MatchKey, limit = 5): RegionSuggestion[] {
  const index = indexSpellings(features, key)
  const target = normalizeName(label)
  const candidates = features.flatMap((feature) => {
    const { id, name, [key]: value = '' } = feature.properties
    const isMatchable = index.get(normalizeLabel(value, key)) === feature
    if (!isMatchable) {
      return []
    }
    const spellings = [normalizeName(name), normalizeName(value), ...aliasesOf(feature)]
    const distances = spellings.map(spelling => relativeDistance(target, spelling))
    const distance = Math.min(...distances)
    return [{ distance, suggestion: { id, name, value } }]
  })
  const close = candidates.filter(({ distance }) => distance <= MAX_SUGGESTION_DISTANCE)
  close.sort((a, b) => a.distance - b.distance)
  return close.slice(0, limit).map(({ suggestion }) => suggestion)
}

/** One region by id, name or code. */
export function findRegion(label: string, features: RegionFeature[]): RegionFeature | undefined {
  const byId = features.find(({ properties }) => properties.id === label)
  return byId ?? matchRegions([label], features).rows[0]
}
