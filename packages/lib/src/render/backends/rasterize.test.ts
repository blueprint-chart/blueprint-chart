// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { rasterizeToPng } from './rasterize'

function square(fill: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="${fill}"/></svg>`
}

describe('rasterizeToPng', () => {
  it.each([
    ['var(--bc-map-land, #e9e9e6)', '#e9e9e6'],
    ['var(--bc-text-color, rgb(10, 20, 30))', 'rgb(10, 20, 30)'],
    ['var(--a, var(--b, #ffcc00))', '#ffcc00'],
    ['var(--a, var(--b, rgb(10, 20, 30)))', 'rgb(10, 20, 30)'],
  ])('paints the fallback of %s', async (variable, fallback) => {
    const actual = await rasterizeToPng(square(variable))
    const expected = await rasterizeToPng(square(fallback))
    expect(actual.equals(expected)).toBe(true)
  })
})
