import { readFileSync } from 'node:fs'
import { configureMapSources, render } from '@blueprint-chart/lib'

const { Response, process } = globalThis

const MAP = 'chart map { basemap = "gb:FRA-ADM1" tiles = "light" relief = true center = "2.362,48.883" zoom = 15 }'
const TILE_URL = new URL('../../src/charts/types/map/tiles/__fixtures__/14-8299-5634.pbf', import.meta.url)
const TILE_JSON = { tiles: ['https://maps.test/tiles/{z}/{x}/{y}.pbf'] }
const REGION = { type: 'Polygon', arcs: [[0]], properties: { shapeID: '1', shapeName: 'Paris', shapeISO: 'FR-75' } }
const BOUNDARIES = {
  type: 'Topology',
  arcs: [[[2, 48], [2, 49], [3, 49], [3, 48], [2, 48]]],
  objects: { regions: { type: 'GeometryCollection', geometries: [REGION] } },
}

const urls = []

globalThis.fetch = async (url) => {
  urls.push(url)
  if (url.endsWith('.topojson')) {
    return Response.json(BOUNDARIES)
  }
  if (url.endsWith('.pbf')) {
    return new Response(readFileSync(TILE_URL))
  }
  if (url.endsWith('.png')) {
    return new Response(null, { status: 404 })
  }
  return Response.json(TILE_JSON)
}

const handle = await render(MAP)
configureMapSources({
  assetBase: 'https://maps.test/geo/',
  catalogTemplate: 'https://maps.test/boundaries/{iso3}-{level}.topojson',
  tileJsonUrl: 'https://maps.test/tiles.json',
  tileAttribution: 'City tiles',
  reliefTemplate: 'https://maps.test/relief/{z}/{x}/{y}.png',
  reliefAttribution: 'City relief',
})
const svg = await handle.toSvg()
const html = await handle.toHtml()
const credited = [svg, html].map(markup => markup.includes('City tiles'))
const output = JSON.stringify({ urls, credited })
process.stdout.write(output)
