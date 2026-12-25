export interface Pixels {
  width: number
  height: number
  /** Red, green, blue and alpha of each pixel, row by row. */
  data: Uint8ClampedArray
}

/** Reading and writing pixels differs between a browser and Node. */
export interface ImageCodec {
  decode: (png: ArrayBuffer) => Promise<Pixels>
  /** As the data URL of a PNG. */
  encode: (pixels: Pixels) => Promise<string>
}

function createContext(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    throw new Error('Canvas is not available')
  }
  return context
}

/** The pixels hold numbers rather than colors, which the browser must not correct. */
async function decodeInBrowser(png: ArrayBuffer): Promise<Pixels> {
  const blob = new Blob([png], { type: 'image/png' })
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const { width, height } = bitmap
  const context = createContext(width, height)
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  const { data } = context.getImageData(0, 0, width, height)
  return { width, height, data }
}

async function encodeInBrowser({ width, height, data }: Pixels): Promise<string> {
  const context = createContext(width, height)
  const image = context.createImageData(width, height)
  image.data.set(data)
  context.putImageData(image, 0, 0)
  return context.canvas.toDataURL('image/png')
}

const BROWSER_CODEC: ImageCodec = { decode: decodeInBrowser, encode: encodeInBrowser }

let currentCodec = BROWSER_CODEC

/** `null` restores the browser canvas. */
export function setImageCodec(codec: ImageCodec | null): void {
  currentCodec = codec ?? BROWSER_CODEC
}

export function imageCodec(): ImageCodec {
  return currentCodec
}
