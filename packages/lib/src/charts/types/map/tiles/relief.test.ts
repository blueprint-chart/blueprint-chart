import * as d3 from 'd3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../../dsl/parser'
import { settleAssets } from '../../../../render/assets'
import { astToDefinition } from '../../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../../render/backends/geo-loader'
import { nodeImageCodec } from '../../../../render/backends/node-image-codec'
import { rasterizeToPng } from '../../../../render/backends/rasterize'
import { renderChart } from '../../../../render/render-chart'
import type { ChartData, ChartOptions, LayerConfig } from '../../../types'
import { clearAssets, configureMapSources, mapSources, setAssetLoader } from '../asset-store'
import { registerMapLayer, type MapContext } from '../context'
import { render } from '../map'
import { answerTileFixture, controlClock } from '../test-helpers'
import { setImageCodec, type Pixels } from './image-codec'
import { hillshade } from './relief'
import { tileBounds, tileCenter } from './tile-math'

const TILE_JSON_URL = 'https://tiles.openfreemap.org/planet'
const TILE_JSON = { tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] }
const RELIEF_HOST = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'
const NO_DATA: ChartData = { labels: [], values: [] }
const PARIS: ChartOptions = { basemap: 'none', relief: true, center: '2.362,48.883', zoom: '15' }
const PARIS_ON_WORLD: ChartOptions = { ...PARIS, basemap: 'world-countries', projection: 'mercator' }
/** With its side in pixels, on a map of zoom 12. */
const PARIS_TILE = { z: 11, x: 1037, y: 704, side: 512 }
/** Close enough for a single relief tile. */
const STREET: ChartOptions = { ...PARIS, zoom: '18' }
const ALPS: ChartOptions = { ...PARIS, center: '7.03,45.09', zoom: '11' }
const CREDIT = 'USGS, NOAA, Copernicus terrain data'
const FAILURE_NOTICE = 'Some relief tiles could not be loaded'
const SIDE = 8

type ElevationAt = (x: number, y: number) => number

/** Terrarium encoding of whole meters. */
function terrain(elevationAt: ElevationAt, side = SIDE): Pixels {
  const cells = d3.cross(d3.range(side), d3.range(side), (y, x) => elevationAt(x, y) + 32768)
  const bytes = cells.flatMap(value => [Math.floor(value / 256), value % 256, 0, 255])
  return { width: side, height: side, data: new Uint8ClampedArray(bytes) }
}

function rowOf(...colors: [number, number, number][]): Pixels {
  const bytes = colors.flatMap(color => [...color, 255])
  return { width: colors.length, height: 1, data: new Uint8ClampedArray(bytes) }
}

function alphas({ data }: Pixels): number[] {
  return [...data].filter((_, index) => index % 4 === 3)
}

/** From 0 for black to 255 for white, over a gray background. */
function brightnessAt({ width, data }: Pixels, x: number, y: number): number {
  const start = (y * width + x) * 4
  const opacity = data[start + 3] / 255
  return data[start] * opacity + 128 * (1 - opacity)
}

async function toBytes(pixels: Pixels): Promise<ArrayBuffer> {
  const url = await nodeImageCodec.encode(pixels)
  const bytes = Buffer.from(url.split(',')[1], 'base64')
  return new Uint8Array(bytes).buffer
}

describe('hillshade', () => {
  const transparent = Array(SIDE * SIDE).fill(0)
  /** Downhill to the north-west, then to the south-east. */
  const facingNorthWest = terrain((x, y) => (x + y) * 10)
  const facingSouthEast = terrain((x, y) => (2 * SIDE - x - y) * 10)

  it('flat terrain is fully transparent', () => {
    const shade = hillshade(terrain(() => 1200), () => 30, 'light')
    expect(alphas(shade)).toEqual(transparent)
  })

  it.each(['light', 'dark'] as const)('a slope facing north-west is lit and one facing south-east is shaded (%s)', (tone) => {
    const lit = hillshade(facingNorthWest, () => 30, tone)
    const shaded = hillshade(facingSouthEast, () => 30, tone)
    expect(lit.data[0]).toBe(255)
    expect(shaded.data[0]).toBe(0)
    expect(alphas(lit)[0]).toBeGreaterThan(0)
    expect(alphas(shaded)[0]).toBeGreaterThan(alphas(lit)[0])
  })

  it('is as strong on the edges of a tile as inside, or the seams would show', () => {
    const shade = hillshade(facingSouthEast, () => 30, 'light')
    const strengths = new Set(alphas(shade))
    expect(strengths.size).toBe(1)
  })

  describe('beside other tiles', () => {
    const bumpy: ElevationAt = (x, y) => (x * x + y * y + x * y) % 97
    const whole = alphas(hillshade(terrain(bumpy, 2 * SIDE), () => 30, 'light'))
    const wholeAt = (x: number, y: number) => whole[y * 2 * SIDE + x]
    const tileAt = (column: number, row: number) => terrain((x, y) => bumpy(x + column * SIDE, y + row * SIDE))
    /** The other ends of the edge have a third tile beside them. */
    const along = d3.range(SIDE - 1)

    it('goes on across the edge between west and east', () => {
      const west = tileAt(0, 0)
      const east = tileAt(1, 0)
      const left = alphas(hillshade(west, () => 30, 'light', { east }))
      const right = alphas(hillshade(east, () => 30, 'light', { west }))
      expect(along.map(y => left[y * SIDE + SIDE - 1])).toEqual(along.map(y => wholeAt(SIDE - 1, y)))
      expect(along.map(y => right[y * SIDE])).toEqual(along.map(y => wholeAt(SIDE, y)))
    })

    it('has a border that goes on into all the tiles around', () => {
      const [northWest, north, northEast] = d3.range(3).map(column => tileAt(column, 0))
      const [west, middle, east] = d3.range(3).map(column => tileAt(column, 1))
      const [southWest, south, southEast] = d3.range(3).map(column => tileAt(column, 2))
      const around = { northWest, north, northEast, west, east, southWest, south, southEast }
      const all = alphas(hillshade(terrain(bumpy, 3 * SIDE), () => 30, 'light'))
      const bordered = hillshade(middle, () => 30, 'light', around, 2)
      const reach = d3.range(SIDE - 2, 2 * SIDE + 2)
      const expected = reach.flatMap(y => reach.map(x => all[y * 3 * SIDE + x]))
      expect(bordered.width).toBe(SIDE + 4)
      expect(bordered.height).toBe(SIDE + 4)
      expect(alphas(bordered)).toEqual(expected)
    })

    it('goes on across the edge between north and south', () => {
      const north = tileAt(0, 0)
      const south = tileAt(0, 1)
      const top = alphas(hillshade(north, () => 30, 'light', { south }))
      const bottom = alphas(hillshade(south, () => 30, 'light', { north }))
      expect(along.map(x => top[(SIDE - 1) * SIDE + x])).toEqual(along.map(x => wholeAt(x, SIDE - 1)))
      expect(along.map(x => bottom[x])).toEqual(along.map(x => wholeAt(x, SIDE)))
    })
  })

  it('follows the size of a pixel, which changes with the latitude', () => {
    const shade = alphas(hillshade(facingSouthEast, row => 30 + 5 * row, 'light'))
    const firstColumn = d3.range(SIDE).map(row => shade[row * SIDE])
    expect(new Set(firstColumn).size).toBe(SIDE)
  })

  it('decodes terrarium elevation', () => {
    // 1600 m higher over 1600 m, then half a meter over half a meter: 45° both times.
    const high = hillshade(rowOf([128, 0, 0], [134, 64, 0]), () => 1600, 'light')
    const low = hillshade(rowOf([128, 0, 0], [128, 0, 128]), () => 0.5, 'light')
    const gentle = hillshade(rowOf([128, 0, 0], [134, 64, 0]), () => 16000, 'light')
    expect(alphas(high)[0]).toBeGreaterThan(alphas(gentle)[0])
    expect(alphas(low)).toEqual(alphas(high))
  })

  it('leaves the sea floor out', () => {
    const shade = hillshade(terrain((x, y) => -3000 + (x + y) * 50), () => 30, 'light')
    expect(alphas(shade)).toEqual(transparent)
  })
})

describe('relief layer', () => {
  let container: HTMLElement
  let requested: string[]
  let reliefTile: ArrayBuffer
  let lastContext: MapContext

  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const relief = () => container.querySelector('g.bc-map__relief')
  const images = () => all('g.bc-map__relief image')
  /** The part of each image that is shown. */
  const frames = () => images().map((image) => {
    const id = image.getAttribute('clip-path')!.slice('url(#'.length, -1)
    return container.querySelector(`clipPath[id="${id}"] rect`)!
  })
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
  const source = () => container.querySelector('.bc-frame-source')?.textContent ?? ''
  const answerRelief = () => new Response(reliefTile.slice(0))

  function stubServer(answer: (index: number) => Response): void {
    requested = []
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === TILE_JSON_URL) {
        return Response.json(TILE_JSON)
      }
      if (!url.startsWith(RELIEF_HOST)) {
        return answerTileFixture(url)
      }
      requested.push(url)
      return answer(requested.length - 1)
    })
  }

  async function settle(): Promise<void> {
    let wasPending = true
    while (wasPending) {
      wasPending = await settleAssets(container)
      await Promise.resolve()
    }
  }

  async function draw(options: ChartOptions, layers: LayerConfig[] = [], data = NO_DATA): Promise<void> {
    render(container, data, { ...options, layers })
    await settle()
  }

  function numberOf(image: Element, name: string): number {
    return Number(image.getAttribute(name))
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    setImageCodec(nodeImageCodec)
    reliefTile = await toBytes(terrain((x, y) => (x + y) * 100))
    stubServer(answerRelief)
    registerMapLayer('test-context', (ctx) => {
      lastContext = ctx
    }, 95, true)
    container = document.createElement('div')
    container.dataset.bcContentWidth = '640'
    container.dataset.bcContentHeight = '400'
    document.body.replaceChildren(container)
  })

  afterEach(() => {
    setImageCodec(null)
    vi.unstubAllGlobals()
  })

  it('draws one <image> per relief tile with a PNG data URL, positioned on its tile bounds', async () => {
    await draw(ALPS)
    expect(requested.length).toBeGreaterThan(1)
    expect(images()).toHaveLength(requested.length)
    for (const [index, image] of images().entries()) {
      const frame = frames()[index]
      const path = requested[index].slice(RELIEF_HOST.length, -'.png'.length)
      const [z, x, y] = path.split('/').map(Number)
      const lon = x / 2 ** z * 360 - 180
      const mercatorY = Math.PI * (1 - 2 * y / 2 ** z)
      const lat = Math.atan(Math.sinh(mercatorY)) * 180 / Math.PI
      const [left, top] = lastContext.projection([lon, lat])!
      const side = lastContext.projection.scale() * 2 * Math.PI / 2 ** z
      expect(image.getAttribute('href')).toMatch(/^data:image\/png;base64,/)
      // Drawn on whole pixels.
      expect(Math.abs(numberOf(frame, 'x') - left)).toBeLessThan(0.51)
      expect(Math.abs(numberOf(frame, 'y') - top)).toBeLessThan(0.51)
      expect(Math.abs(numberOf(frame, 'width') - side)).toBeLessThan(1.01)
      expect(Math.abs(numberOf(frame, 'height') - side)).toBeLessThan(1.01)
    }
  })

  it.each<[string, string, ChartOptions]>([
    ['background tiles', '.bc-map__tiles', { relief: false, tiles: 'light' }],
    ['relief', '.bc-map__relief', {}],
  ])('draws the map again when a drag goes past its %s', async (_, selector, options) => {
    const { z, x, y, side } = PARIS_TILE
    const hiddenWidth = 20
    const START_X = 200
    const mouseTo = async (type: string, target: EventTarget, clientX: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 150 })
      Object.defineProperty(event, 'view', { value: window })
      target.dispatchEvent(event)
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
    const map = { ...PARIS, zoom: '12', ...options, interactive: true }
    await draw(map)
    const column = x + (hiddenWidth + lastContext.width / 2) / side
    const longitude = column / 2 ** z * 360 - 180
    const [, latitude] = tileCenter({ z, x, y })
    await draw({ ...map, center: `${longitude},${latitude}` })
    const ground = container.querySelector(selector)!
    await mouseTo('mousedown', container.querySelector('svg.bc-map')!, START_X)
    await mouseTo('mousemove', window, START_X + hiddenWidth - 5)
    expect(ground.isConnected).toBe(true)
    await mouseTo('mousemove', window, START_X + hiddenWidth + 5)
    expect(ground.isConnected).toBe(false)
    await mouseTo('mouseup', window, START_X + hiddenWidth + 5)
  })

  it('leaves no gap between two tiles', async () => {
    await draw({ ...ALPS, zoom: '11.3' })
    const lefts = frames().map(frame => numberOf(frame, 'x'))
    const rights = frames().map(frame => numberOf(frame, 'x') + numberOf(frame, 'width'))
    const innerRights = rights.filter(right => right < Math.max(...rights))
    expect(innerRights.length).toBeGreaterThan(0)
    expect(lefts).toEqual(expect.arrayContaining(innerRights))
  })

  describe('where four tiles meet', () => {
    const TILE_SIDE = 32
    const FIRST_COLUMN = 1063
    const FIRST_ROW = 735
    const ridges: ElevationAt = (x, y) => Math.round(1500 + 500 * Math.sin(x * 0.9 + y * 0.4) + 400 * Math.cos(y * 0.8 - x * 0.3))

    async function ridgeTile(url: string): Promise<Response> {
      const path = url.slice(RELIEF_HOST.length, -'.png'.length)
      const [, column, row] = path.split('/').map(Number)
      const left = (column - FIRST_COLUMN) * TILE_SIDE
      const top = (row - FIRST_ROW) * TILE_SIDE
      const tile = terrain((x, y) => ridges(x + left, y + top), TILE_SIDE)
      return new Response(await toBytes(tile))
    }

    async function drawnPixels(): Promise<Pixels> {
      const svg = container.querySelector('svg')!
      const markup = new XMLSerializer().serializeToString(svg)
      const png = await rasterizeToPng(markup)
      return nodeImageCodec.decode(new Uint8Array(png).buffer)
    }

    /** The mean change of brightness from the pixels before a line to those on it. */
    function stepAt(pixels: Pixels, line: number, middle: number, isVertical: boolean): number {
      const along = d3.range(middle - 100, middle + 100)
      const steps = along.map((place) => {
        const before = isVertical ? brightnessAt(pixels, line - 1, place) : brightnessAt(pixels, place, line - 1)
        const after = isVertical ? brightnessAt(pixels, line, place) : brightnessAt(pixels, place, line)
        return Math.abs(after - before)
      })
      return d3.mean(steps)!
    }

    it.each([['vertical', true], ['horizontal', false]])('changes across a %s edge as much as just inside', async (_, isVertical) => {
      vi.stubGlobal('fetch', ridgeTile)
      await draw(ALPS)
      expect(images()).toHaveLength(4)
      const pixels = await drawnPixels()
      const [[, south], [east]] = tileBounds({ z: 11, x: FIRST_COLUMN, y: FIRST_ROW })
      const corner = lastContext.projection([east, south])!
      const [x, y] = corner.map(Math.round)
      const [edge, middle] = isVertical ? [x, y] : [y, x]
      const inside = [-3, -2, 2, 3].map(offset => stepAt(pixels, edge + offset, middle, isVertical))
      const across = stepAt(pixels, edge, middle, isVertical)
      expect(across / d3.mean(inside)!).toBeLessThan(1.3)
    })
  })

  describe('where the heights are squeezed, along a whole degree of latitude', () => {
    const TILE_SIDE = 64
    /** Where 45° north crosses the tiles of the row 736 at zoom 11. */
    const DEGREE_ROW = 46
    const RISE = 200
    /** The heights stall before the line, then jump. */
    const SHIFTS = new Map([[DEGREE_ROW - 2, -0.3], [DEGREE_ROW - 1, -0.9], [DEGREE_ROW, 0.9], [DEGREE_ROW + 1, 0.3]])

    async function rowShades(isSqueezed: boolean, options: ChartOptions): Promise<number[]> {
      const heightAt: ElevationAt = (_, y) => {
        const shift = isSqueezed ? SHIFTS.get(y) ?? 0 : 0
        return 20000 - Math.round((y + shift) * RISE)
      }
      reliefTile = await toBytes(terrain(heightAt, TILE_SIDE))
      const encoded: Pixels[] = []
      const encode = (pixels: Pixels) => {
        encoded.push(pixels)
        return nodeImageCodec.encode(pixels)
      }
      setImageCodec({ ...nodeImageCodec, encode })
      clearAssets()
      await draw(options)
      const [shade] = encoded
      const column = alphas(shade).filter((_, index) => index % shade.width === shade.width / 2)
      return column.slice(DEGREE_ROW - 6, DEGREE_ROW + 10)
    }

    /** Small enough for one row of tiles. */
    const ON_THE_LINE: ChartOptions = { ...ALPS, center: '6.94,45.02', zoom: '12' }

    beforeEach(() => {
      container.dataset.bcContentWidth = '200'
      container.dataset.bcContentHeight = '150'
    })

    it('is shaded as evenly as the slope around', async () => {
      const shades = await rowShades(true, ON_THE_LINE)
      expect(requested).toContain(`${RELIEF_HOST}11/1063/736.png`)
      expect(requested.filter(url => !url.endsWith('/736.png'))).toEqual([])
      expect(d3.max(shades)! - d3.min(shades)!).toBeLessThanOrEqual(1)
    })

    it('keeps an even slope as it is', async () => {
      const shades = await rowShades(false, ON_THE_LINE)
      expect(d3.max(shades)! - d3.min(shades)!).toBeLessThanOrEqual(1)
    })
  })

  it('stands above the fills of the tiles and below their lines', async () => {
    await draw({ ...PARIS, tiles: 'light' })
    const group = relief()!
    expect(group.parentElement!.getAttribute('class')).toBe('bc-map__tiles')
    expect(group.previousElementSibling!.getAttribute('fill')).not.toBe('none')
    expect(group.nextElementSibling!.getAttribute('fill')).toBe('none')
    expect(group.nextElementSibling!.getAttribute('stroke')).not.toBeNull()
  })

  it('shades the land of a basemap without tiles, from scene to scene', async () => {
    await draw(PARIS_ON_WORLD)
    expect(all('.bc-map__region').length).toBeGreaterThan(100)
    expect(relief()!.previousElementSibling?.classList).toContain('bc-map__region')
    expect(all('.bc-map__relief ~ .bc-map__region')).toHaveLength(0)
    render(container, NO_DATA, { ...PARIS_ON_WORLD, zoom: '14.8' }, true)
    await settle()
    expect(all('g.bc-map__relief')).toHaveLength(1)
    expect(relief()!.previousElementSibling?.classList).toContain('bc-map__region')
    expect(all('.bc-map__relief ~ .bc-map__region')).toHaveLength(0)
  })

  it('is held, scaled, while the camera moves', async () => {
    const source = 'chart map { basemap = "none" projection = "mercator" relief = true center = "7.03,45.09" zoom = 11 scene "Closer" { zoom = 12 } }'
    const definition = astToDefinition(parse(source))
    renderChart(container, definition)
    await settle()
    const held = relief()
    const advance = controlClock()
    renderChart(container, definition, { sceneIndex: 0, transition: true })
    const requestCount = requested.length
    await advance(250)
    expect(relief()).toBe(held)
    expect(relief()!.getAttribute('transform')).toMatch(/scale\(1\.\d+\)/)
    expect(frames()).not.toContain(null)
    expect(requested).toHaveLength(requestCount)
    await advance(500)
    await settle()
    expect(all('g.bc-map__relief')).toHaveLength(1)
    expect(relief()).not.toBe(held)
    vi.restoreAllMocks()
  })

  it('stays under the colors of a choropleth, which it would change', async () => {
    const data = { labels: ['FRA'], values: [1] }
    await draw(PARIS_ON_WORLD, [{ kind: 'regions', props: { noDataColor: 'transparent' } }], data)
    const france = container.querySelector('[data-region-id="FRA"]')!
    expect(france.classList).not.toContain('bc-map__region--no-data')
    expect(container.querySelector('.bc-map__plane')!.firstElementChild).toBe(relief())
  })

  it.each<[string, string, ChartOptions, LayerConfig['props'], boolean]>([
    ['all of the view', 'world-countries', {}, {}, true],
    ['all of the view, by finer regions', 'nuts-2', {}, {}, true],
    ['all of the clipped region', 'nuts-2', { ...ALPS, clip: 'ITC1' }, {}, true],
    ['a part of the view', 'nuts-2', { center: '7.03,45.09', zoom: '3' }, {}, false],
    ['nothing on an island the basemap lacks', 'world-countries', { center: '55.5,-21.1', zoom: '10' }, {}, false],
    ['all but Hong Kong, which the basemap lacks', 'world-countries', { center: '114.17,22.28', zoom: '9' }, {}, false],
    ['all but Singapore, which the basemap lacks', 'world-countries', { center: '103.82,1.35', zoom: '8' }, {}, false],
    ['all but Malta, which the basemap lacks', 'world-countries', { center: '14.4,36.6', zoom: '7' }, {}, false],
    ['nothing without data', 'world-countries', {}, { noDataColor: 'transparent' }, false],
    ['too little, once dimmed by a highlight', 'world-countries', { highlights: [{ target: 'ITA' }] }, {}, false],
  ])('is only left out when colored regions cover %s', async (_, basemap, options, props, isHidden) => {
    const data = { labels: ['Unknown'], values: [1] }
    await draw({ ...PARIS_ON_WORLD, ...options, basemap, projection: 'mercator' }, [{ kind: 'regions', props }], data)
    expect(relief() === null).toBe(isHidden)
    expect(notice().includes('Colored regions hide the relief')).toBe(isHidden)
    expect(source().includes(CREDIT)).toBe(!isHidden)
  })

  it('never asks for more than zoom 12', async () => {
    await draw(STREET)
    expect(requested).toEqual([`${RELIEF_HOST}12/2074/1408.png`])
  })

  it('shades a tile once per tone', async () => {
    const encode = vi.fn(nodeImageCodec.encode)
    setImageCodec({ ...nodeImageCodec, encode })
    await draw({ ...STREET, tiles: 'light' })
    await draw({ ...STREET, tiles: 'minimal' })
    expect(encode).toHaveBeenCalledTimes(1)
    const light = images()[0].getAttribute('href')
    await draw({ ...STREET, tiles: 'dark' })
    expect(encode).toHaveBeenCalledTimes(2)
    expect(images()[0].getAttribute('href')).not.toBe(light)
    expect(requested).toHaveLength(1)
  })

  it('shades a tile again once others come beside it, and keeps the old shade until then', async () => {
    const hrefs = () => images().map(image => image.getAttribute('href'))
    await draw(STREET)
    const [alone] = hrefs()
    render(container, NO_DATA, { ...STREET, zoom: '13' })
    expect(hrefs()).toEqual([alone])
    await settle()
    expect(hrefs().length).toBeGreaterThan(1)
    expect(hrefs()).not.toContain(alone)
    expect(images()).toHaveLength(requested.length)
  })

  it('shades each tile once, however often the map is drawn meanwhile', async () => {
    const encode = vi.fn(nodeImageCodec.encode)
    setImageCodec({ ...nodeImageCodec, encode })
    render(container, NO_DATA, ALPS)
    render(container, NO_DATA, ALPS)
    await settle()
    expect(encode).toHaveBeenCalledTimes(images().length)
  })

  it('relief is skipped with a notice on non-mercator projections', async () => {
    await draw({ ...PARIS_ON_WORLD, projection: 'equal-earth' })
    expect(notice()).toBe('Relief needs the mercator projection')
    expect(relief()).toBeNull()
    expect(requested).toEqual([])
    expect(source()).toBe('Map: Natural Earth')
  })

  it('is skipped with a notice below zoom 3', async () => {
    await draw({ ...PARIS_ON_WORLD, zoom: '2.9' })
    expect(notice()).toBe('Relief needs a zoom of 3 or more')
    expect(requested).toEqual([])
  })

  it('a failed relief tile leaves the map intact, with a notice', async () => {
    stubServer(index => index === 0 ? new Response('', { status: 500 }) : answerRelief())
    const marker = { kind: 'marker', target: 'Turin', props: { at: '7.03,45.09' } }
    await draw({ ...ALPS, basemap: 'world-countries', projection: 'mercator' }, [marker])
    expect(requested.length).toBeGreaterThan(1)
    expect(images()).toHaveLength(requested.length - 1)
    expect(notice()).toBe(FAILURE_NOTICE)
    expect(all('.bc-map__marker')).toHaveLength(1)
    expect(all('.bc-map__region').length).toBeGreaterThan(100)
  })

  it('a tile that cannot be read counts as one that failed, once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubServer(() => new Response('not a picture'))
    await draw(STREET)
    await draw(STREET)
    expect(notice()).toBe(FAILURE_NOTICE)
    expect(relief()).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('credits the terrain source when relief is on', async () => {
    await draw(PARIS_ON_WORLD)
    expect(source()).toBe(`Map: Natural Earth, ${CREDIT}`)
    await draw({ ...PARIS_ON_WORLD, relief: false })
    expect(source()).toBe('Map: Natural Earth')
  })

  it('asks the configured server and credits it', async () => {
    const defaults = mapSources()
    const fetched = vi.fn(async (_url: string) => answerRelief())
    vi.stubGlobal('fetch', fetched)
    configureMapSources({ reliefTemplate: 'https://relief.test/{z}/{x}/{y}.png', reliefAttribution: 'City of Paris' })
    await draw(STREET)
    configureMapSources(defaults)
    expect(fetched).toHaveBeenCalledExactlyOnceWith('https://relief.test/12/2074/1408.png')
    expect(source()).toBe('Map: City of Paris')
  })
})
