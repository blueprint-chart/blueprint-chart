// @vitest-environment node
import { Resvg } from '@resvg/resvg-js'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { clearAssets } from '../charts/types/map/asset-store'
import { MAP_SAMPLE_IDS, stubTileServer } from '../charts/types/map/test-helpers'
import { samples } from '../samples'
import { nodeImageCodec } from './backends/node-image-codec'
import { render } from './public-render'

const FRAMED_BPC = `chart bar-vertical {
  title = "Headline here"
  description = "Subtitle here"
  source = "ACME"
  data { "a" = 1 "b" = 2 }
}`

const PNG_SIGNATURE = '89504e470d0a1a0a'

function ihdr(png: Uint8Array): { width: number, height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

function signature(png: Uint8Array): string {
  return Buffer.from(png.subarray(0, 8)).toString('hex')
}

describe('toPng() of a map (Node env)', { timeout: 30_000 }, () => {
  const SIZE = { width: 800, height: 500 }
  const RELIEF_MAP = 'chart map { basemap = "none" relief = true center = "7.03,45.09" zoom = 11 }'

  /** Paints the PNG once more to read its pixels back. */
  function countColors(png: Uint8Array): number {
    const base64 = Buffer.from(png).toString('base64')
    const image = `<image href="data:image/png;base64,${base64}" width="800" height="500"/>`
    const picture = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500">${image}</svg>`)
    const { pixels } = picture.render()
    const colors = new Set<number>()
    for (let offset = 0; offset < pixels.length; offset += 4) {
      colors.add(pixels.readUInt32BE(offset))
    }
    return colors.size
  }

  async function pngOf(dsl: string): Promise<Uint8Array> {
    const handle = await render(dsl)
    return handle.toPng(SIZE)
  }

  beforeEach(() => {
    clearAssets()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(MAP_SAMPLE_IDS)('%s has the requested size and is not blank', async (id) => {
    stubTileServer()
    const { dsl } = samples.find(sample => sample.id === id)!
    const png = await pngOf(dsl)
    expect(signature(png)).toBe(PNG_SIGNATURE)
    expect(ihdr(png)).toEqual(SIZE)
    expect(countColors(png)).toBeGreaterThan(3)
  })

  it('a map renders to a non-empty PNG of the requested size, including relief images', async () => {
    const slope = [128, 0, 0, 255, 134, 64, 0, 255]
    const data = new Uint8ClampedArray([...slope, ...slope])
    const dataUrl = await nodeImageCodec.encode({ width: 2, height: 2, data })
    const tile = Buffer.from(dataUrl.split(',')[1], 'base64')
    vi.stubGlobal('fetch', async () => new Response(tile))
    const relief = await pngOf(RELIEF_MAP)
    const flat = await pngOf(RELIEF_MAP.replace('relief = true', ''))
    expect(ihdr(relief)).toEqual(SIZE)
    expect(countColors(relief)).toBeGreaterThan(3)
    expect(relief).not.toEqual(flat)
  })
})

describe('toPng() output (Node env)', () => {
  it('rasterises the frame at the requested size (#7, #9)', async () => {
    const png = await (await render(FRAMED_BPC)).toPng({ width: 800, height: 500 })
    expect(signature(png)).toBe(PNG_SIGNATURE)
    expect(ihdr(png)).toEqual({ width: 800, height: 500 })
  })

  it('rasterises a title with a character that XML forbids', async () => {
    const chart = await render(FRAMED_BPC.replace('Headline here', 'Headline\\u001f here'))
    const png = await chart.toPng()
    expect(signature(png)).toBe(PNG_SIGNATURE)
  })

  it('a dark render is not byte-identical to a light one (#65)', async () => {
    const light = await (await render(FRAMED_BPC)).toPng({ width: 800, height: 500 })
    const dark = await (await render(FRAMED_BPC, { theme: 'dark' })).toPng({ width: 800, height: 500 })
    expect(signature(dark)).toBe(PNG_SIGNATURE)
    expect(Buffer.compare(Buffer.from(light), Buffer.from(dark))).not.toBe(0)
  })
})
