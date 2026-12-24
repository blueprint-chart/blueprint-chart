import { statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { geoArea, geoBounds, geoContains, geoPath } from 'd3'
import { topology } from 'topojson-server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearAssets, configureMapSources, mapSources, setAssetLoader } from './asset-store'
import { CORE_BASEMAPS, findBasemapEntry, loadBasemap, peekBasemap } from './basemaps'
import { createProjection } from './projection'

const GEO_DIR = resolve(import.meta.dirname, '../../../../geo')
const HEMISPHERE_AREA = 2 * Math.PI
const MAX_FILE_BYTES = 1e6
const FRENCH_GUIANA: [number, number] = [-53, 4]

async function readGeoFile(path: string): Promise<unknown> {
  const text = await readFile(join(GEO_DIR, path), 'utf8')
  return JSON.parse(text)
}

/** Same layout as the hosted files: one object, named after the geography. */
function hostedTopology(shapes: GeoJSON.GeoJsonProperties[]): unknown {
  const features = shapes.map((properties, index): GeoJSON.Feature => {
    const ring = [[index, 0], [index, 1], [index + 1, 1], [index + 1, 0], [index, 0]]
    return { type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [ring] } }
  })
  return topology({ FRAADM1gbOpen: { type: 'FeatureCollection', features } })
}

describe('basemaps', () => {
  beforeEach(() => {
    clearAssets()
    setAssetLoader(readGeoFile)
  })

  it('world-countries has ISO codes and names', async () => {
    const map = await loadBasemap('world-countries')
    const france = map.features.find(f => f.properties.iso3 === 'FRA')!
    expect(france.properties).toMatchObject({ id: 'FRA', name: 'France', iso2: 'FR' })
    expect(map.features.length).toBeGreaterThan(170)
    expect(new Set(map.features.map(f => f.properties.id)).size).toBe(map.features.length)
  })

  it('world-countries only carries well-formed ISO codes', async () => {
    const map = await loadBasemap('world-countries')
    for (const { properties } of map.features) {
      expect(properties.iso3).toMatch(/^[A-Z]{3}$/)
      expect(properties.iso2 ?? 'XX').toMatch(/^[A-Z]{2}$/)
    }
  })

  it('world-countries rings are wound so that no country covers the globe', async () => {
    const map = await loadBasemap('world-countries')
    const inverted = map.features.filter(f => geoArea(f) > HEMISPHERE_AREA)
    expect(inverted.map(f => f.properties.id)).toEqual([])
  })

  describe.each(['continents', 'us-states', 'us-counties', 'nuts-0', 'nuts-1', 'nuts-2'])('%s', (id) => {
    it('loads with unique ids and names', async () => {
      const map = await loadBasemap(id)
      expect(new Set(map.features.map(f => f.properties.id)).size).toBe(map.features.length)
      expect(map.features.every(f => f.properties.name)).toBe(true)
    })

    it('has rings wound so that no region covers the globe', async () => {
      const map = await loadBasemap(id)
      const inverted = map.features.filter(f => geoArea(f) > HEMISPHERE_AREA)
      expect(inverted.map(f => f.properties.id)).toEqual([])
    })

    it('can be drawn whole by its default projection', async () => {
      const { entry, features } = await loadBasemap(id)
      const path = geoPath(createProjection(entry.defaultProjection))
      const hidden = features.filter(f => !path(f))
      expect(hidden.map(f => f.properties.name)).toEqual([])
    })
  })

  it('continents are the seven continents', async () => {
    const map = await loadBasemap('continents')
    const names = map.features.map(f => f.properties.name).sort()
    expect(names).toEqual(['Africa', 'Antarctica', 'Asia', 'Europe', 'North America', 'Oceania', 'South America'])
  })

  it('continents puts French Guiana in South America, not in Europe', async () => {
    const map = await loadBasemap('continents')
    const europe = map.features.find(f => f.properties.id === 'europe')!
    const southAmerica = map.features.find(f => f.properties.id === 'south-america')!
    const [[, southernEdge]] = geoBounds(europe)
    expect(southernEdge).toBeGreaterThan(30)
    expect(geoContains(southAmerica, FRENCH_GUIANA)).toBe(true)
  })

  it('us-states carries postal codes and FIPS', async () => {
    const map = await loadBasemap('us-states')
    const california = map.features.find(f => f.properties.name === 'California')!
    expect(california.properties).toMatchObject({ iso2: 'CA', fips: '06' })
    const postalCodes = new Set(map.features.map(f => f.properties.iso2))
    expect(postalCodes.size).toBe(51)
    expect(postalCodes).not.toContain(undefined)
  })

  it('us-counties carries 5-digit FIPS', async () => {
    const map = await loadBasemap('us-counties')
    expect(map.features.length).toBeGreaterThan(3100)
    expect(map.features.every(f => /^\d{5}$/.test(f.properties.fips ?? ''))).toBe(true)
    const losAngeles = map.features.find(f => f.properties.fips === '06037')
    expect(losAngeles?.properties.name).toBe('Los Angeles')
  })

  it('nuts-0 carries ISO codes where they differ from NUTS codes', async () => {
    const map = await loadBasemap('nuts-0')
    const iso2Of = (nuts: string) => map.features.find(f => f.properties.nuts === nuts)?.properties.iso2
    expect(['FR', 'EL', 'UK'].map(iso2Of)).toEqual(['FR', 'GR', 'GB'])
  })

  it('nuts-2 carries NUTS codes', async () => {
    const map = await loadBasemap('nuts-2')
    const region = map.features.find(f => f.properties.nuts === 'FR10')!
    const name = region.properties.name.normalize('NFD').replace(/\p{M}/gu, '')
    expect(name).toBe('Ile-de-France')
  })

  it('every core basemap file exists and stays under 1 MB', () => {
    const sizes = CORE_BASEMAPS.map(({ file }) => statSync(join(GEO_DIR, file)).size)
    expect(sizes).toHaveLength(7)
    expect(Math.max(...sizes)).toBeLessThan(MAX_FILE_BYTES)
  })

  it('unknown basemap id rejects with the id in the message', async () => {
    await expect(loadBasemap('nope')).rejects.toThrow('Unknown basemap "nope"')
  })

  it('peeks an unknown basemap as an error', () => {
    expect(peekBasemap('nope')).toEqual({ status: 'error', error: 'Unknown basemap "nope"' })
  })

  it('reports a file that is not a basemap from both load and peek', async () => {
    setAssetLoader(async () => ({}))
    const error = 'Could not load world-countries.json: not a basemap'
    await expect(loadBasemap('world-countries')).rejects.toThrow(error)
    expect(peekBasemap('world-countries')).toEqual({ status: 'error', error })
  })

  it('peeks idle, then the same converted basemap on every call', async () => {
    expect(peekBasemap('world-countries')).toEqual({ status: 'idle' })
    const value = await loadBasemap('world-countries')
    const peeked = peekBasemap('world-countries')
    expect(peeked.status === 'ready' && peeked.value).toBe(value)
  })

  it('describes the world-countries entry', () => {
    expect(findBasemapEntry('world-countries')).toMatchObject({
      defaultProjection: 'equal-earth',
      keys: ['name', 'iso2', 'iso3'],
      attribution: 'Natural Earth',
    })
    expect(findBasemapEntry('nope')).toBeUndefined()
  })
})

describe('hosted basemaps', () => {
  const defaultSources = mapSources()

  beforeEach(() => {
    clearAssets()
    configureMapSources({ catalogTemplate: 'https://example.test/{iso3}/ADM{level}.topojson' })
  })

  afterEach(() => {
    configureMapSources(defaultSources)
  })

  it('loads a hosted geography by id through the template', async () => {
    const paths: string[] = []
    setAssetLoader(async (path) => {
      paths.push(path)
      return hostedTopology([{ shapeName: 'Bretagne', shapeID: 'B1', shapeISO: 'FR-BRE' }])
    })
    const map = await loadBasemap('gb:FRA-ADM1')
    expect(paths).toEqual(['https://example.test/FRA/ADM1.topojson'])
    expect(map.features[0].properties).toEqual({ id: 'B1', name: 'Bretagne' })
    expect(map.entry).toMatchObject({
      id: 'gb:FRA-ADM1',
      defaultProjection: 'mercator',
      keys: ['name', 'iso3'],
      attribution: 'geoBoundaries',
    })
  })

  it('reads ISO codes by their length, and survives a missing name', async () => {
    setAssetLoader(async () => hostedTopology([
      { shapeName: 'Brazil', shapeID: 'B1', shapeISO: 'BRA' },
      { shapeName: 'France', shapeID: 'B2', shapeISO: 'FR' },
      { shapeName: null, shapeID: 'B3', shapeISO: '' },
    ]))
    const map = await loadBasemap('gb:BRA-ADM0')
    expect(map.features.map(f => f.properties)).toEqual([
      { id: 'B1', name: 'Brazil', iso3: 'BRA' },
      { id: 'B2', name: 'France', iso2: 'FR' },
      { id: 'B3', name: '' },
    ])
  })

  it.each(['gb:FRANCE', 'gb:FRA-ADM3', 'gb:fra-ADM1', 'gb:FRA-ADM1/..'])('rejects the malformed id %s with a readable message', async (id) => {
    const error = `Unknown basemap "${id}"`
    await expect(loadBasemap(id)).rejects.toThrow(error)
    expect(peekBasemap(id)).toEqual({ status: 'error', error })
  })

  it('names the geography, not its URL, when a download fails', async () => {
    setAssetLoader(async () => {
      throw new Error('503')
    })
    const error = 'Could not load gb:FRA-ADM1: 503'
    await expect(loadBasemap('gb:FRA-ADM1')).rejects.toThrow(error)
    expect(peekBasemap('gb:FRA-ADM1')).toEqual({ status: 'error', error })
  })

  it('has a pinned https template by default', () => {
    expect(defaultSources.catalogTemplate).toMatch(/^https:\/\/.+\/[0-9a-f]{40,64}\/.+\{iso3\}.+\{level\}/)
  })
})
