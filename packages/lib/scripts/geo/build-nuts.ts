import { downloadFeatures, toRegion, writeBasemap } from './geo-files'

const SOURCE_BASE = 'https://raw.githubusercontent.com/eurostat/Nuts2json/master/pub/v2/2021/4326/20M'
const LEVELS = [0, 1, 2]
/** The grid of the source: a finer one adds bytes, not detail. */
const QUANTIZATION = 2e4
/** NUTS follows ISO 3166 but for these two countries. */
const ISO2_BY_NUTS: Record<string, string> = { EL: 'GR', UK: 'GB' }

async function buildLevel(level: number): Promise<void> {
  const features = await downloadFeatures(`${SOURCE_BASE}/${level}.json`, 'nutsrg')
  const regions = features.map(({ geometry, properties }) => {
    const { id: nuts, na: name } = properties
    const iso2 = level === 0 ? ISO2_BY_NUTS[nuts] ?? nuts : undefined
    return toRegion(geometry, { id: nuts, name, iso2, nuts })
  })
  await writeBasemap(`nuts-${level}.json`, regions, QUANTIZATION)
}

await Promise.all(LEVELS.map(buildLevel))
