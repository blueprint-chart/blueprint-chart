import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { csvParse } from 'd3'
import type { CatalogEntry } from '../../src/charts/types/map/catalog'

const SOURCE_URL = 'https://raw.githubusercontent.com/wmgeolab/geoBoundaries/8ce2700661a28ee944350e2b329bbabb58d2ff83/releaseData/geoBoundariesOpen-meta.csv'
const OUTPUT_FILE = resolve(import.meta.dirname, '../../geo/catalog.json')
const LEVELS: Record<string, CatalogEntry['level']> = { ADM0: 0, ADM1: 1, ADM2: 2 }

const response = await fetch(SOURCE_URL)
if (!response.ok) {
  throw new Error(`Could not download ${SOURCE_URL}: ${response.status}`)
}
const text = await response.text()
const entries = new Map<string, CatalogEntry>()
for (const { boundaryISO: iso3, boundaryName: country, boundaryType } of csvParse(text)) {
  if (boundaryType in LEVELS) {
    const id = `gb:${iso3}-${boundaryType}`
    const level = LEVELS[boundaryType]
    entries.set(id, { id, label: `${country}, level ${level} (${boundaryType})`, country, iso3, level })
  }
}
const catalog = [...entries.values()]
catalog.sort((a, b) => a.country.localeCompare(b.country, 'en') || a.level - b.level)
await writeFile(OUTPUT_FILE, `${JSON.stringify(catalog)}\n`)
console.log(`Wrote ${catalog.length} geographies to ${OUTPUT_FILE}`)
