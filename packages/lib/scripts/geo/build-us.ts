import { downloadFeatures, toRegion, writeBasemap } from './geo-files'

/** 2017 boundaries: Connecticut has its former counties, not the planning regions used by the Census since 2022. */
const SOURCE_BASE = 'https://cdn.jsdelivr.net/npm/us-atlas@3.0.1'
const QUANTIZATION = 1e5

/** The 50 states and DC. The territories are left out: the Albers USA projection cannot draw them. */
const POSTAL_CODES: Record<string, string> = {
  '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '11': 'DC',
  '12': 'FL', '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY',
  '22': 'LA', '23': 'ME', '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT',
  '31': 'NE', '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH',
  '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI', '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT',
  '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI', '56': 'WY',
}

async function downloadRegions(level: 'states' | 'counties') {
  const features = await downloadFeatures(`${SOURCE_BASE}/${level}-10m.json`, level)
  const regions = features.map(({ id, geometry, properties }) => {
    const fips = String(id)
    return toRegion(geometry, { id: fips, name: properties.name, fips })
  })
  return regions.filter(({ properties }) => properties.id.slice(0, 2) in POSTAL_CODES)
}

const [states, counties] = await Promise.all([downloadRegions('states'), downloadRegions('counties')])
for (const { properties } of states) {
  properties.iso2 = POSTAL_CODES[properties.id]
}
await writeBasemap('us-states.json', states, QUANTIZATION)
await writeBasemap('us-counties.json', counties, QUANTIZATION)
