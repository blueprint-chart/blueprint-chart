import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { geoArea } from 'd3'
import { beforeEach, describe, expect, it } from 'vitest'
import { clearAssets, setAssetLoader } from './asset-store'
import { findBasemapEntry, loadBasemap, peekBasemap } from './basemaps'

const GEO_DIR = resolve(import.meta.dirname, '../../../../geo')
const HEMISPHERE_AREA = 2 * Math.PI

async function readGeoFile(path: string): Promise<unknown> {
  const text = await readFile(join(GEO_DIR, path), 'utf8')
  return JSON.parse(text)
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
