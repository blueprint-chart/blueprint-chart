import type { Basemap } from '@blueprint-chart/lib'

type Region = Basemap['features'][number]

function region(id: string, name: string, iso2: string): Region {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [0, 0] },
    properties: { id, name, iso2, iso3: id },
  }
}

/** A small world for tests, so that none of them loads real geometry. */
export const WORLD: Basemap = {
  entry: {
    id: 'world-countries',
    label: 'World countries',
    file: 'world-countries.json',
    defaultProjection: 'equal-earth',
    keys: ['name', 'iso2', 'iso3'],
    attribution: 'Natural Earth',
  },
  features: [
    region('FRA', 'France', 'FR'),
    region('GRC', 'Greece', 'GR'),
    region('IRN', 'Iran', 'IR'),
    region('IRQ', 'Iraq', 'IQ'),
    region('JPN', 'Japan', 'JP'),
    region('NGA', 'Nigeria', 'NG'),
    region('NER', 'Niger', 'NE'),
  ],
}
