import * as d3 from 'd3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settleAssets } from '../../../../render/assets'
import { loadGeoAsset } from '../../../../render/backends/geo-loader'
import { render as renderSource } from '../../../../render/public-render'
import type { ChartData, ChartOptions, LayerConfig } from '../../../types'
import { clearAssets, setAssetLoader } from '../asset-store'
import { registerMapLayer, type MapContext } from '../context'
import { render } from '../map'
import { scaleBarSpec } from '../scale-bar'
import { answerTileFixture } from '../test-helpers'
import { extrusion, tiltMatrix } from '../tilt'
import { buildingBlocks } from './buildings'

type Point = [number, number]

/** The tile of the fixture and the one around it. The others are left empty, to draw less. */
const BUILT_TILES = ['/14/8299/5634.', '/13/4149/2817.']
const TILE_JSON_URL = 'https://tiles.openfreemap.org/planet'
const TILE_JSON = { tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] }
const NO_DATA: ChartData = { labels: [], values: [] }
const MIDDLE: Point = [2.362, 48.883]
const CENTER = MIDDLE.join(',')
const FLAT: ChartOptions = { basemap: 'none', tiles: 'light', buildings: true, center: CENTER, zoom: '16' }
const TILTED: ChartOptions = { ...FLAT, tilt: '45' }
const MARKER: LayerConfig = { kind: 'marker', target: 'A', props: { at: CENTER } }
const DEFAULT_HEIGHT = 8
const MAX_BUILDINGS = 4000

/** Clockwise from its north-west corner, in degrees around the middle of the map. */
function squareRing(west: number, north: number, side: number): Point[] {
  const [lon, lat] = MIDDLE
  const left = lon + west
  const top = lat + north
  return [[left, top], [left + side, top], [left + side, top - side], [left, top - side], [left, top]]
}

function answerTile(url: string): Response {
  const isBuilt = BUILT_TILES.some(tile => url.includes(tile))
  return isBuilt ? answerTileFixture(url) : new Response('')
}

function building(rings: Point[][], properties: GeoJSON.GeoJsonProperties = {}): GeoJSON.Feature {
  return { type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: rings } }
}

describe('buildings layer', () => {
  let container: HTMLElement
  let lastContext: MapContext

  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const roofs = () => all('g.bc-map__buildings path.bc-map__building__roof')
  const walls = () => all('g.bc-map__buildings path.bc-map__building__wall')
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
  const overlayGroups = () => all('.bc-map__overlay > g').map(group => group.getAttribute('class'))

  async function draw(options: ChartOptions, layers: LayerConfig[] = []): Promise<void> {
    render(container, NO_DATA, { ...options, layers })
    let wasPending = true
    while (wasPending) {
      wasPending = await settleAssets(container)
      await Promise.resolve()
    }
  }

  function riseOf(meters: number): number {
    const { projection, width, height, config } = lastContext
    const spec = scaleBarSpec(projection, [width, height])
    return extrusion(meters, config.view.tilt, spec.meters / spec.px)
  }

  beforeEach(() => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    vi.stubGlobal('fetch', async (url: string) => {
      return url === TILE_JSON_URL ? Response.json(TILE_JSON) : answerTile(url)
    })
    registerMapLayer('test-buildings', (ctx) => {
      lastContext = ctx
    }, 90, true)
    container = document.createElement('div')
    container.dataset.bcContentWidth = '640'
    container.dataset.bcContentHeight = '400'
    document.body.replaceChildren(container)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('buildings are flat footprints at tilt 0 and blocks when tilted', async () => {
    await draw(FLAT)
    expect(roofs().length).toBeGreaterThan(10)
    expect(walls()).toHaveLength(0)
    await draw(TILTED)
    expect(roofs().length).toBeGreaterThan(10)
    expect(walls().length).toBeGreaterThan(10)
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
  })

  it('draws nothing without the option', async () => {
    await draw({ ...TILTED, buildings: false })
    expect(all('.bc-map__buildings')).toHaveLength(0)
    expect(notice()).toBe('')
  })

  it('buildings need tiles: without them a notice explains', async () => {
    await draw({ ...TILTED, basemap: 'world-countries', tiles: 'none' })
    expect(notice()).toBe('Buildings need a detailed basemap (set tiles)')
    expect(all('.bc-map__buildings')).toHaveLength(0)
  })

  it('buildings appear from zoom 14', async () => {
    await draw({ ...TILTED, zoom: '13.9' })
    expect(all('.bc-map__buildings')).toHaveLength(0)
    expect(notice()).toBe('Buildings need a zoom of 14 or more')
    await draw({ ...TILTED, zoom: '14' })
    expect(roofs().length).toBeGreaterThan(10)
    expect(notice()).toBe('')
  })

  describe('on a very large map', () => {
    const LARGE: ChartOptions = { ...FLAT, center: '2.3553,48.8809', zoom: '14', tilt: '60' }
    let requested: string[]

    /** As on the real server, only the tiles from zoom 13 hold buildings. */
    function stubLargeServer(): void {
      requested = []
      vi.stubGlobal('fetch', async (url: string) => {
        if (url === TILE_JSON_URL) {
          return Response.json(TILE_JSON)
        }
        requested.push(url)
        return answerTile(url)
      })
    }

    async function drawAt(width: number, height: number, options = LARGE): Promise<void> {
      const boundingRect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      boundingRect.mockReturnValue({ width, height } as DOMRect)
      stubLargeServer()
      await draw(options)
      boundingRect.mockRestore()
      expect([lastContext.width, lastContext.height]).toEqual([width, height])
    }

    it('still draws the buildings', async () => {
      await drawAt(1888, 899)
      expect(roofs().length).toBeGreaterThan(10)
      expect(notice()).toBe('')
      expect(requested.length).toBeLessThanOrEqual(48)
    })

    it('asks for no more tiles than before without buildings', async () => {
      await drawAt(1888, 899, { ...LARGE, buildings: false })
      expect(requested.length).toBeLessThanOrEqual(24)
    })

    it('draws no buildings past the last tiles, near a pole', async () => {
      const pole = { ...LARGE, projection: 'orthographic', center: '0,-89', tilt: '0' }
      await drawAt(640, 400, pole)
      expect(requested).toEqual([])
      expect(roofs()).toHaveLength(0)
    })

    it('says why there are none when they would take too many tiles', async () => {
      await drawAt(5000, 3000)
      expect(roofs()).toHaveLength(0)
      expect(notice()).toBe('Buildings need more detailed tiles than this map can load')
      expect(requested.length).toBeLessThanOrEqual(24)
    })
  })

  it('stands under the names of the places, the labels and the markers', async () => {
    await draw({ ...TILTED, zoom: '14' }, [MARKER])
    const groups = overlayGroups()
    expect(groups[0]).toBe('bc-map__buildings')
    expect(groups[1]).toBe('bc-map__place')
    expect(groups).toContain('bc-map__marker-labels')
  })

  it('takes its colors from the style of the tiles, with walls darker than roofs', async () => {
    const lightness = (element: Element) => {
      const [, fallback] = element.getAttribute('fill')!.match(/^var\(--bc-map-tiles-[a-z]+, (#\w+)\)$/)!
      return d3.lab(fallback).l
    }
    await draw(TILTED)
    const lightRoof = lightness(roofs()[0])
    expect(lightness(walls()[0])).toBeLessThan(lightRoof)
    await draw({ ...TILTED, tiles: 'dark' })
    expect(lightness(walls()[0])).toBeLessThan(lightness(roofs()[0]))
    expect(lightness(roofs()[0])).toBeLessThan(lightRoof)
  })

  it.each(['light', 'dark', 'terrain'] as const)('sets the walls apart with a thin edge (%s)', async (tiles) => {
    await draw({ ...TILTED, tiles })
    const roofFill = roofs()[0].getAttribute('fill')
    for (const wall of walls()) {
      expect(wall.getAttribute('stroke')).toBe(roofFill)
      expect(Number(wall.getAttribute('stroke-width'))).toBeLessThanOrEqual(0.5)
    }
  })

  it('leaves out the buildings outside the clip region', async () => {
    const world = { ...TILTED, basemap: 'world-countries' }
    await draw({ ...world, clip: 'FRA' })
    expect(roofs().length).toBeGreaterThan(10)
    await draw({ ...world, clip: 'DEU' })
    expect(roofs()).toHaveLength(0)
  })

  it('a tilted map exports to SVG with the same geometry', async () => {
    const chart = `chart map { basemap = "none" tiles = "light" buildings = true tilt = 45 center = "${CENTER}" zoom = 16 }`
    const handle = await renderSource(chart)
    const svg = await handle.toSvg()
    expect(svg).toContain('matrix(1,0,0,0.707')
    expect(svg).toContain('bc-map__building__wall')
    expect(svg).toContain('bc-map__building__roof')
  })

  describe('buildingBlocks', () => {
    const SIDE = 0.0005
    const NEAR_CENTER = squareRing(0, 0, SIDE)

    it('raises the roof by the height of the building', async () => {
      await draw(TILTED)
      const [block] = buildingBlocks([building([NEAR_CENTER], { render_height: 30 })], lastContext)
      const [x, y] = lastContext.project(NEAR_CENTER[0])!
      expect(block.roof[0][0]).toBeCloseTo(x)
      expect(block.roof[0][1]).toBeCloseTo(y - riseOf(30))
    })

    it('stands 8 m high when the tiles do not say', async () => {
      await draw(TILTED)
      const [block] = buildingBlocks([building([NEAR_CENTER])], lastContext)
      const [, y] = lastContext.project(NEAR_CENTER[0])!
      expect(block.roof[0][1]).toBeCloseTo(y - riseOf(DEFAULT_HEIGHT))
    })

    it.each([
      ['clockwise', NEAR_CENTER],
      ['counterclockwise', [...NEAR_CENTER].reverse()],
    ])('only has the walls that face the viewer (%s)', async (_, ring) => {
      await draw(TILTED)
      const [block] = buildingBlocks([building([ring])], lastContext)
      const [, south] = lastContext.project(NEAR_CENTER[2])!
      expect(block.walls).toHaveLength(1)
      expect(d3.max(block.walls[0].flat(), ([, y]) => y)).toBeCloseTo(south)
      expect(block.depth).toBeCloseTo(south)
    })

    it('leaves a courtyard open, with the wall at its back', async () => {
      await draw(TILTED)
      const courtyard = squareRing(0.0001, -0.0001, SIDE - 0.0002).reverse()
      const [solid] = buildingBlocks([building([NEAR_CENTER])], lastContext)
      const [open] = buildingBlocks([building([NEAR_CENTER, courtyard])], lastContext)
      const area = (ring: Point[]) => Math.abs(d3.polygonArea(ring))
      expect(open.walls).toHaveLength(2)
      expect(area(open.roof)).toBeLessThan(area(solid.roof))
    })

    it('keeps the walls that stand side by side together', async () => {
      await draw(TILTED)
      const [west, , , south] = NEAR_CENTER
      const middle: Point = [west[0] + SIDE / 2, south[1] - SIDE / 2]
      const corner = [...NEAR_CENTER.slice(0, 3), middle, ...NEAR_CENTER.slice(3)]
      const [block] = buildingBlocks([building([corner])], lastContext)
      expect(block.walls).toHaveLength(1)
      expect(block.walls[0]).toHaveLength(2)
    })

    it('keeps them together when the ring starts in the middle of a wall', async () => {
      await draw(TILTED)
      const [northWest, northEast, southEast, southWest] = NEAR_CENTER
      const southMiddle: Point = [southWest[0] + SIDE / 2, southWest[1]]
      const ring = [southMiddle, southWest, northWest, northEast, southEast, southMiddle]
      const [block] = buildingBlocks([building([ring])], lastContext)
      expect(block.walls).toHaveLength(1)
      expect(block.walls[0]).toHaveLength(1)
    })

    it('draws no edge along a round wall, only where a wall turns', async () => {
      await draw(TILTED)
      const [lon, lat] = MIDDLE
      const round = d3.range(49).map((step): Point => {
        const angle = step / 48 * 2 * Math.PI
        return [lon + SIDE * Math.cos(angle), lat + SIDE * Math.sin(angle)]
      })
      const [block] = buildingBlocks([building([round])], lastContext)
      expect(block.walls).toHaveLength(1)
      expect(block.walls[0]).toHaveLength(1)
    })

    it('draws walls that cannot hide each other as one shape', async () => {
      await draw(TILTED)
      const wing = (west: number) => squareRing(west, -0.0001, 0.0001).reverse()
      const courtyards = [wing(0.0001), wing(0.0003)]
      const [block] = buildingBlocks([building([NEAR_CENTER, ...courtyards])], lastContext)
      const faceCounts = block.walls.map(faces => faces.length)
      expect(faceCounts).toEqual([2, 1])
    })

    it('paints the walls of a building far to near, so that no edge shows through', async () => {
      await draw(TILTED)
      const courtyard = squareRing(0.0001, -0.0001, SIDE - 0.0002).reverse()
      const [block] = buildingBlocks([building([NEAR_CENTER, courtyard], { render_height: 60 })], lastContext)
      const bottoms = block.walls.map(faces => d3.max(faces.flat(), ([, y]) => y)!)
      expect(bottoms).toHaveLength(2)
      expect(bottoms[0]).toBeLessThan(bottoms[1])
    })

    it('blocks are painted far to near', async () => {
      await draw(TILTED)
      const norths = [-0.0005, 0.0015, 0.0005]
      const features = norths.map(north => building([squareRing(0, north, SIDE)]))
      const depths = buildingBlocks(features, lastContext).map(({ depth }) => depth)
      const bottoms = norths.map(north => lastContext.project(squareRing(0, north, SIDE)[2])![1])
      expect(depths).toEqual(d3.sort(depths))
      depths.forEach((depth, index) => expect(depth).toBeCloseTo(d3.sort(bottoms)[index]))
    })

    it('keeps a building that is only partly in sight, and drops one out of sight', async () => {
      await draw(TILTED)
      const wide = squareRing(-0.02, 0.005, 0.02)
      const away = squareRing(0.05, 0, SIDE)
      expect(buildingBlocks([building([wide]), building([away])], lastContext)).toHaveLength(1)
    })

    it('skips the outlines of buildings that are drawn by parts', async () => {
      await draw(TILTED)
      expect(buildingBlocks([building([NEAR_CENTER], { hide_3d: true })], lastContext)).toHaveLength(0)
    })

    it('draws at most 4,000 buildings, the largest ones', async () => {
      await draw(TILTED)
      const small = Array.from({ length: MAX_BUILDINGS }, () => building([squareRing(0, 0, 0.0001)]))
      const large = building([NEAR_CENTER])
      const blocks = buildingBlocks([...small, large], lastContext)
      const widths = blocks.map(({ roof }) => d3.max(roof, ([x]) => x)! - d3.min(roof, ([x]) => x)!)
      expect(blocks).toHaveLength(MAX_BUILDINGS)
      expect(d3.max(widths)).toBeGreaterThan(4 * d3.min(widths)!)
    })
  })

  it('squashes the ground, not the blocks', async () => {
    await draw(TILTED)
    const { width, height } = lastContext
    expect(container.querySelector('.bc-map__plane')!.getAttribute('transform')).toBe(tiltMatrix(45, [width, height]))
    expect(container.querySelector('.bc-map__overlay')!.hasAttribute('transform')).toBe(false)
  })
})
