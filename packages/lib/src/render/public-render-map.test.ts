// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { clearAssets } from '../charts/types/map/asset-store'
import { render } from './public-render'

const MAP = 'chart map { basemap = "world-countries" marker "A" { at = "0,0" } }'
const PNG_SIGNATURE = [0x89, 0x50, 0x4E, 0x47]

describe('map export in Node', () => {
  beforeEach(() => {
    clearAssets()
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
})
