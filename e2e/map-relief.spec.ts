import { test, expect, type Page } from '@playwright/test'
import { nodeImageCodec } from '../packages/lib/src/render/backends/node-image-codec'
import { gotoRender } from './support/render'

const RELIEF = '.bc-frame-body g.bc-map__relief'
const TILE_SIDE = 32
const FIRST_COLUMN = 531
const FIRST_ROW = 367
const METERS_PER_PIXEL = 240
/** Centered on the corner that the four tiles share. */
const MAP = 'chart map { basemap = "none" relief = true center = "7.03125,45.089" zoom = 11 }'
const REACH = 20

/** One slope down to the south-east through all the tiles, so the shade is the same everywhere. */
async function slopeTile(column: number, row: number): Promise<Buffer> {
  const data = new Uint8ClampedArray(TILE_SIDE * TILE_SIDE * 4)
  const left = (column - FIRST_COLUMN) * TILE_SIDE
  const top = (row - FIRST_ROW) * TILE_SIDE
  for (let y = 0; y < TILE_SIDE; y += 1) {
    for (let x = 0; x < TILE_SIDE; x += 1) {
      const distance = left + x + top + y
      const height = 31000 - distance * METERS_PER_PIXEL + 32768
      const start = (y * TILE_SIDE + x) * 4
      data.set([Math.floor(height / 256), height % 256, 0, 255], start)
    }
  }
  const url = await nodeImageCodec.encode({ width: TILE_SIDE, height: TILE_SIDE, data })
  const [, base64] = url.split(',')
  return Buffer.from(base64, 'base64')
}

/** Out of 255, the shade beside the corner and how far from it the pixels around the corner are, once the relief is moved. */
async function shadeAtCorner(page: Page, move: number): Promise<{ shade: number, offset: number }> {
  const corner = await page.locator(RELIEF).evaluate((group: SVGGElement, offset) => {
    group.setAttribute('transform', `translate(${offset},${offset})`)
    const frame = group.querySelector('clipPath rect')!
    const right = Number(frame.getAttribute('x')) + Number(frame.getAttribute('width'))
    const bottom = Number(frame.getAttribute('y')) + Number(frame.getAttribute('height'))
    const { x, y } = new DOMPoint(right, bottom).matrixTransform(group.getScreenCTM()!)
    return { x, y }
  }, move)
  const clip = { x: Math.round(corner.x) - REACH, y: Math.round(corner.y) - REACH, width: 2 * REACH, height: 2 * REACH }
  const png = await page.screenshot({ clip })
  const { data } = await nodeImageCodec.decode(new Uint8Array(png).buffer)
  const reds = [...data].filter((_, index) => index % 4 === 0)
  const [shade] = reds
  const offsets = reds.map(red => Math.abs(red - shade))
  return { shade, offset: Math.max(...offsets) }
}

for (const ratio of [1, 1.5]) {
  test.describe(`at a pixel ratio of ${ratio}`, () => {
    test.use({ deviceScaleFactor: ratio, viewport: { width: 640, height: 600 } })

    test('no line shows where two relief images meet, even between two pixels', async ({ page }) => {
      await page.route('https://s3.amazonaws.com/elevation-tiles-prod/**', async (route) => {
        const [column, row] = route.request().url().match(/\d+/g)!.slice(-2).map(Number)
        const headers = { 'Access-Control-Allow-Origin': '*' }
        return route.fulfill({ headers, contentType: 'image/png', body: await slopeTile(column, row) })
      })
      await gotoRender(page, MAP)
      await expect(page.locator(`${RELIEF} image`)).toHaveCount(4)
      for (const move of [0, 0.25, 0.5, 1]) {
        const { shade, offset } = await shadeAtCorner(page, move)
        expect(shade, `shade when moved by ${move}`).toBeLessThan(220)
        // The browser rounds the part of each image.
        expect(offset, `offset when moved by ${move}`).toBeLessThanOrEqual(1)
      }
    })
  })
}
