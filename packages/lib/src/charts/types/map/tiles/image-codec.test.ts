import { createCanvas, loadImage } from '@napi-rs/canvas'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { imageCodec, setImageCodec, type ImageCodec, type Pixels } from './image-codec'

const PIXELS: Pixels = {
  width: 2,
  height: 1,
  data: new Uint8ClampedArray([1, 2, 3, 255, 250, 128, 0, 255]),
}

describe('setImageCodec', () => {
  it('replaces the codec of the browser, which null restores', () => {
    const browserCodec = imageCodec()
    const codec: ImageCodec = { decode: async () => PIXELS, encode: async () => '' }
    setImageCodec(codec)
    expect(imageCodec()).toBe(codec)
    setImageCodec(null)
    expect(imageCodec()).toBe(browserCodec)
  })
})

describe('the codec of the browser', () => {
  const close = vi.fn()
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')

  /** jsdom draws nothing by itself. */
  function drawForReal(this: HTMLCanvasElement) {
    const canvas = createCanvas(this.width, this.height)
    return canvas.getContext('2d') as unknown as CanvasRenderingContext2D
  }

  beforeEach(() => {
    getContext.mockImplementation(drawForReal as unknown as HTMLCanvasElement['getContext'])
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    getContext.mockReset()
    close.mockReset()
  })

  function stubBitmap(source: string) {
    const createBitmap = vi.fn(async (_blob: Blob, _options: ImageBitmapOptions) => {
      const image = await loadImage(source)
      return Object.assign(image, { close })
    })
    vi.stubGlobal('createImageBitmap', createBitmap)
    return createBitmap
  }

  it('reads back the pixels it writes', async () => {
    const url = await imageCodec().encode(PIXELS)
    expect(url).toMatch(/^data:image\/png;base64,/)
    stubBitmap(url)
    const { width, height, data } = await imageCodec().decode(new ArrayBuffer(8))
    expect([width, height]).toEqual([2, 1])
    expect([...data]).toEqual([1, 2, 3, 255, 250, 128, 0, 255])
  })

  it('has the browser read the picture without correcting its colors, then frees it', async () => {
    const url = await imageCodec().encode(PIXELS)
    const createBitmap = stubBitmap(url)
    await imageCodec().decode(new ArrayBuffer(8))
    const [blob, options] = createBitmap.mock.calls[0]
    expect([blob.type, blob.size]).toEqual(['image/png', 8])
    expect(options).toEqual({ colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    expect(close).toHaveBeenCalledOnce()
  })

  it('says so when there is no canvas', async () => {
    getContext.mockImplementation(() => null)
    await expect(imageCodec().encode(PIXELS)).rejects.toThrow('Canvas is not available')
  })
})
