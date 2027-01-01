// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import chroma from 'chroma-js'
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAssets } from '../charts/types/map/asset-store'
import { nodeImageCodec } from './backends/node-image-codec'
import { render } from './public-render'

const MAP = 'chart map { basemap = "world-countries" marker "A" { at = "0,0" } }'
const TILES_MAP = 'chart map { basemap = "none" tiles = "light" center = "2.362,48.883" zoom = 15 }'
const ALPS_MAP = 'chart map { basemap = "none" center = "7.03,45.09" zoom = 11 }'
const RELIEF_MAP = 'chart map { basemap = "none" relief = true center = "7.03,45.09" zoom = 11 }'
const TILE_JSON_URL = 'https://tiles.openfreemap.org/planet'
const TILE_JSON = '{"tiles":["https://tiles.test/{z}/{x}/{y}.pbf"]}'
const TILE_PATH = join(import.meta.dirname, '../charts/types/map/tiles/__fixtures__/14-8299-5634.pbf')
const PNG_SIGNATURE = [0x89, 0x50, 0x4E, 0x47]

describe('map export in Node', () => {
  beforeEach(() => {
    clearAssets()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('awaits the geometry in toSvg()', async () => {
    const handle = await render(MAP)
    const svg = await handle.toSvg()
    expect(svg).toContain('data-region-id="FRA"')
    expect(svg).not.toContain('Loading map')
  })

  it('awaits the geometry in toHtml()', async () => {
    const handle = await render(MAP)
    expect(await handle.toHtml()).toContain('data-region-id="FRA"')
  })

  it('awaits the geometry in toPng()', async () => {
    const handle = await render(MAP)
    const png = await handle.toPng()
    expect([...png.slice(0, 4)]).toEqual(PNG_SIGNATURE)
  })

  it.each([
    ['toSvg', true],
    ['toSvg', false],
    ['toHtml', true],
  ] as const)('%s() draws low values darker than high ones in dark mode (frame: %s)', async (method, frame) => {
    const source = 'chart map { data { "FRA" = 1 "DEU" = 2 "ESP" = 3 } regions { } }'
    const handle = await render(source, { theme: 'dark', frame })
    const page = new JSDOM(await handle[method]()).window.document
    const colors = [
      ...page.querySelectorAll('.bc-map__region:not(.bc-map__region--no-data)'),
      ...page.querySelectorAll('.bc-map__legend__item [fill]:not(text)'),
    ].map(mark => mark.getAttribute('fill')!)
    const fillOf = (id: string) => page.querySelector(`[data-region-id="${id}"]`)!.getAttribute('fill')!
    const luminanceOf = (id: string) => chroma(fillOf(id)).luminance()
    expect(luminanceOf('FRA')).toBeLessThan(luminanceOf('DEU'))
    expect(luminanceOf('DEU')).toBeLessThan(luminanceOf('ESP'))
    expect(colors.filter(color => color === fillOf('FRA'))).toHaveLength(2)
  })

  it('writes readable labels on low values in dark mode', async () => {
    const source = 'chart map { center = "2,47" zoom = 5 data { "FRA" = 1 "DEU" = 2 "ESP" = 3 } regions { labels = "value" } }'
    const handle = await render(source, { theme: 'dark' })
    const page = new JSDOM(await handle.toSvg()).window.document
    const label = [...page.querySelectorAll('.bc-map__overlay text')].find(({ textContent }) => textContent === '1')!
    expect(label.getAttribute('fill')).toBe('#fff')
  })

  it('draws the gradient of a continuous legend from dark to light in dark mode', async () => {
    const source = 'chart map { data { "FRA" = 1 "DEU" = 2 "ESP" = 3 } regions { steps = "continuous" } }'
    const handle = await render(source, { theme: 'dark' })
    const page = new JSDOM(await handle.toSvg()).window.document
    const stops = [...page.querySelectorAll('linearGradient stop')].map(stop => chroma(stop.getAttribute('stop-color')!).luminance())
    expect(stops.length).toBeGreaterThan(1)
    expect(stops).toEqual([...stops].sort((a, b) => a - b))
  })

  it('paints the dark ramp in toPng()', async () => {
    const source = 'chart map { data { "RUS" = 1 "USA" = 2 "BRA" = 3 } regions { } }'
    const handle = await render(source, { theme: 'dark' })
    const page = new JSDOM(await handle.toSvg()).window.document
    const fills = ['RUS', 'USA', 'BRA'].map(id => page.querySelector(`[data-region-id="${id}"]`)!.getAttribute('fill')!)
    const png = await handle.toPng()
    const { data } = await nodeImageCodec.decode(new Uint8Array(png).buffer)
    const painted = new Set<string>()
    for (let index = 0; index < data.length; index += 4) {
      painted.add(chroma(data[index], data[index + 1], data[index + 2]).hex())
    }
    expect(new Set(fills).size).toBe(3)
    expect(fills.filter(fill => !painted.has(fill))).toEqual([])
  })

  it('awaits the background tiles in toSvg()', async () => {
    const tile = readFileSync(TILE_PATH)
    vi.stubGlobal('fetch', async (url: string) => new Response(url === TILE_JSON_URL ? TILE_JSON : tile))
    const handle = await render(TILES_MAP)
    const svg = await handle.toSvg()
    expect(svg).toContain('class="bc-map__tiles"')
    expect(svg).toContain('class="bc-map__place"')
    expect(svg).toContain('OpenFreeMap © OpenMapTiles Data from OpenStreetMap')
  })

  it.each([
    ['dark', 'light'],
    ['light', 'dark'],
  ])('suits the regions and the legend to %s tiles on a %s page in toSvg()', async (tiles, theme) => {
    const tile = readFileSync(TILE_PATH)
    vi.stubGlobal('fetch', async (url: string) => new Response(url === TILE_JSON_URL ? TILE_JSON : tile))
    const source = `chart map { tiles = "${tiles}" center = "2,47" zoom = 4 data { "FRA" = 1 "DEU" = 2 "ESP" = 3 } regions { } }`
    const handle = await render(source, { theme })
    const page = new JSDOM(await handle.toSvg()).window.document
    const fillOf = (id: string) => page.querySelector(`[data-region-id="${id}"]`)!.getAttribute('fill')!
    const [lowest, highest] = ['FRA', 'ESP'].map(id => chroma(fillOf(id)).luminance())
    const swatch = page.querySelector('.bc-map__legend__item rect')!
    expect(lowest < highest).toBe(tiles === 'dark')
    expect(swatch.getAttribute('fill')).toBe(fillOf('FRA'))
  })

  it('relief survives SVG and PNG export', async () => {
    const slope = [128, 0, 0, 255, 134, 64, 0, 255]
    const data = new Uint8ClampedArray([...slope, ...slope])
    const dataUrl = await nodeImageCodec.encode({ width: 2, height: 2, data })
    const tile = Buffer.from(dataUrl.split(',')[1], 'base64')
    vi.stubGlobal('fetch', async () => new Response(tile))
    const relief = await render(RELIEF_MAP)
    const svg = await relief.toSvg()
    expect(svg).toContain('class="bc-map__relief"')
    expect(svg).toContain('data:image/png')
    expect(svg).not.toContain('could not be loaded')
    const flat = await render(ALPS_MAP)
    const png = await relief.toPng()
    expect([...png.slice(0, 4)]).toEqual(PNG_SIGNATURE)
    expect(png).not.toEqual(await flat.toPng())
  })
})
