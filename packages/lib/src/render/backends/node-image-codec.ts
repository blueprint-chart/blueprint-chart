import { createCanvas, ImageData, loadImage } from '@napi-rs/canvas'
import type { ImageCodec, Pixels } from '../../charts/types/map/tiles/image-codec'

async function decode(png: ArrayBuffer): Promise<Pixels> {
  const image = await loadImage(Buffer.from(png))
  const { width, height } = image
  const context = createCanvas(width, height).getContext('2d')
  context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, width, height)
  return { width, height, data }
}

async function encode({ width, height, data }: Pixels): Promise<string> {
  const canvas = createCanvas(width, height)
  const image = new ImageData(data, width, height)
  const context = canvas.getContext('2d')
  context.putImageData(image, 0, 0)
  return canvas.toDataURL('image/png')
}

/** Reads and writes pictures without a browser. */
export const nodeImageCodec: ImageCodec = { decode, encode }
