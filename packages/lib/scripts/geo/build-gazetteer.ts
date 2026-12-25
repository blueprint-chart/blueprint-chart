import { execFile, spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import type { GazetteerFile, PlaceRow } from '../../src/charts/types/map/gazetteer'
import { normalizeName } from '../../src/charts/types/map/match'

/** GeoNames, CC-BY 4.0. Needs the `unzip` command. */
const SOURCE_BASE = 'https://download.geonames.org/export/dump'
const OUTPUT_FILE = resolve(import.meta.dirname, '../../geo/gazetteer.json')
const MAX_ALTERNATES = 5
/** A larger city must not take the name of one of this size: Guangzhou is also a "Canton". */
const PROTECTED_POPULATION = 50_000
/** Neighbourhoods, which are not cities and often share the name of one. */
const SECTION_CODE = 'PPLX'
/** By number of speakers. */
const MAX_LOCAL_LANGUAGES = 3
/** After English and the languages of the country. */
const COMMON_LANGUAGES = ['fr', 'es', 'de', 'it', 'pt']
const LATIN_NAME = /^[\p{Script=Latin}\p{M}\p{N}\s.'’‘()/-]+$/u

interface Country {
  name: string
  languages: string[]
}

interface City {
  id: string
  name: string
  asciiName: string
  country: string
  lonLat: [number, number]
  population: number
}

interface AlternateName {
  name: string
  /** Position of its language among those looked up for the city. */
  language: number
  /** Lower is better, within a language. */
  rank: number
}

async function download(file: string): Promise<Response> {
  const url = `${SOURCE_BASE}/${file}`
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Could not download ${url}: ${response.status}`)
  }
  return response
}

async function downloadCountries(): Promise<Map<string, Country>> {
  const response = await download('countryInfo.txt')
  const text = await response.text()
  const lines = text.split('\n').filter(line => line && !line.startsWith('#'))
  return new Map(lines.map((line) => {
    const fields = line.split('\t')
    const languages = fields[15].split(',').map(language => language.split('-')[0])
    const mainLanguages = languages.slice(0, MAX_LOCAL_LANGUAGES)
    return [fields[0], { name: fields[4], languages: mainLanguages }]
  }))
}

async function saveArchive(directory: string, name: string): Promise<string> {
  const response = await download(`${name}.zip`)
  const archive = join(directory, `${name}.zip`)
  const content = await response.arrayBuffer()
  await writeFile(archive, Buffer.from(content))
  return archive
}

async function readCities(directory: string): Promise<City[]> {
  const archive = await saveArchive(directory, 'cities15000')
  const { stdout } = await promisify(execFile)('unzip', ['-p', archive, 'cities15000.txt'], { maxBuffer: 2 ** 28 })
  const lines = stdout.split('\n').filter(Boolean)
  const rows = lines.map(line => line.split('\t'))
  const cityRows = rows.filter(fields => fields[7] !== SECTION_CODE)
  const cities = cityRows.map((fields): City => {
    const [id, name, asciiName] = fields
    const lonLat: City['lonLat'] = [Number(fields[5]), Number(fields[4])]
    return { id, name, asciiName, country: fields[8], lonLat, population: Number(fields[14]) }
  })
  return cities.sort((a, b) => b.population - a.population)
}

/** The city dump lists alternate names without their language, so they come from the full dump. */
async function readAlternates(directory: string, cities: City[], countries: Map<string, Country>): Promise<Map<string, AlternateName[]>> {
  const archive = await saveArchive(directory, 'alternateNamesV2')
  const languagesByCity = new Map(cities.map(({ id, country }) => {
    const local = countries.get(country)?.languages ?? []
    return [id, [...new Set(['en', ...local, ...COMMON_LANGUAGES])]]
  }))
  const alternates = new Map<string, AlternateName[]>()
  const { stdout } = spawn('unzip', ['-p', archive, 'alternateNamesV2.txt'])
  for await (const line of createInterface({ input: stdout })) {
    const [, cityId, languageCode, name, isPreferred, , isColloquial, isHistoric] = line.split('\t')
    const language = languagesByCity.get(cityId)?.indexOf(languageCode) ?? -1
    if (language !== -1 && !isColloquial && LATIN_NAME.test(name)) {
      const rank = (isPreferred ? 0 : 1) + (isHistoric ? 2 : 0)
      const names = alternates.get(cityId) ?? []
      names.push({ name, language, rank })
      alternates.set(cityId, names)
    }
  }
  return alternates
}

/** The best name of each language first, then the second best of each. */
function takeTurns(alternates: AlternateName[]): AlternateName[] {
  const turns = new Map<number, number>()
  const withTurn = alternates.map((alternate) => {
    const turn = turns.get(alternate.language) ?? 0
    turns.set(alternate.language, turn + 1)
    return { alternate, turn }
  })
  withTurn.sort((a, b) => a.turn - b.turn || a.alternate.language - b.alternate.language)
  return withTurn.map(({ alternate }) => alternate)
}

function pickAlternates(city: City, alternates: AlternateName[], protectedNames: Map<string, string>): string[] {
  const seen = new Set([city.name, city.asciiName].map(normalizeName))
  const ranked = alternates.toSorted((a, b) => a.language - b.language || a.rank - b.rank)
  const usable = ranked.filter(({ name }) => {
    const normalized = normalizeName(name)
    const owner = protectedNames.get(normalized) ?? city.id
    const isNew = normalized !== '' && !seen.has(normalized) && owner === city.id
    seen.add(normalized)
    return isNew
  })
  const picked = takeTurns(usable).slice(0, MAX_ALTERNATES)
  return picked.map(({ name }) => name)
}

function namesOfLargeCities(cities: City[]): Map<string, string> {
  const owners = new Map<string, string>()
  for (const { id, name, population } of cities) {
    const normalized = normalizeName(name)
    if (population >= PROTECTED_POPULATION && !owners.has(normalized)) {
      owners.set(normalized, id)
    }
  }
  return owners
}

function round(degrees: number): number {
  return Number(degrees.toFixed(3))
}

const directory = await mkdtemp(join(tmpdir(), 'gazetteer-'))
try {
  const countries = await downloadCountries()
  const cities = await readCities(directory)
  const alternates = await readAlternates(directory, cities, countries)
  const protectedNames = namesOfLargeCities(cities)
  const places = cities.map((city): PlaceRow => {
    const { id, name, asciiName, country, lonLat, population } = city
    const isPlain = normalizeName(asciiName) === normalizeName(name)
    const names = pickAlternates(city, alternates.get(id) ?? [], protectedNames)
    return [name, isPlain ? '' : asciiName, country, round(lonLat[0]), round(lonLat[1]), population, names.join('|')]
  })
  const countryNames = [...countries].map(([code, { name }]) => [code, name])
  const gazetteer: GazetteerFile = { countries: Object.fromEntries(countryNames), places }
  const text = JSON.stringify(gazetteer)
  await writeFile(OUTPUT_FILE, `${text}\n`)
  console.log(`Wrote ${places.length} places (${Buffer.byteLength(text)} bytes) to ${OUTPUT_FILE}`)
}
finally {
  await rm(directory, { recursive: true })
}
