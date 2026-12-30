import { test, expect, type Page } from '@playwright/test'
import { urlSafeB64Encode } from './support/bpc64'
import { gotoRender } from './support/render'

const SOURCE = 'chart map { title = "Trip" basemap = "none" center = "2,46" zoom = 5 marker "Lyon" { at = "4.84,45.76" } scene "Far" { zoom = 2 } scene "Close" { zoom = 6 } }'

test('the scene buttons of an embed keep the keyboard focus', async ({ page }) => {
  await gotoRender(page, SOURCE)
  const counter = page.locator('.bc-scene-player__counter')
  const next = page.locator('[data-action="next"]')
  const map = page.locator('svg.bc-map')
  const mapWidth = () => map.evaluate(svg => svg.getBoundingClientRect().width)

  await next.focus()
  await page.keyboard.press('Enter')
  await expect(counter).toHaveText('2 / 3')
  await expect(next).toBeFocused()

  const drawnMap = await map.elementHandle()
  await page.setViewportSize({ width: 375, height: 700 })
  await expect.poll(() => drawnMap!.evaluate(svg => svg.isConnected)).toBe(false)
  await expect.poll(mapWidth).toBeLessThanOrEqual(375)
  await expect(next).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(counter).toHaveText('3 / 3')
  await expect(page.locator('[data-action="previous"]')).toBeFocused()
})

const EMPTY_SCENE = 'chart bar-vertical { title = "Sales" data { "A" = 10 "B" = 20 } scene "No rows" { data { } } scene "Rows" { data { "A" = 5 } } }'

const surfaces = [
  { name: 'an embed', open: (page: Page) => gotoRender(page, EMPTY_SCENE) },
  { name: 'the editor', open: (page: Page) => page.goto(`/#/copy?bpc64=${urlSafeB64Encode(EMPTY_SCENE)}`) },
]

for (const { name, open } of surfaces) {
  test(`the scene buttons of ${name} keep the focus in a scene with nothing to draw`, async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 })
    await open(page)
    const counter = page.locator('.bc-scene-player__counter')
    const next = page.locator('.bc-scene-player [data-action="next"]')
    const placeholder = page.locator('.chart-placeholder')

    await next.focus()
    await page.keyboard.press('Enter')
    await expect(placeholder).toContainText('No data to preview')
    await page.waitForTimeout(400)
    await expect(counter).toHaveText('2 / 3')
    await expect(next).toBeFocused()

    await page.setViewportSize({ width: 1100, height: 900 })
    await page.waitForTimeout(400)
    await expect(next).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(counter).toHaveText('3 / 3')
    await expect(placeholder).toHaveCount(0)
    await expect(page.locator('.bc-scene-player [data-action="previous"]')).toBeFocused()
  })
}

for (const width of [1000, 375]) {
  for (const options of ['', 'interactive = true']) {
    test(`the Next button stays in place when a scene leaves the tiles, at ${width} px ${options}`, async ({ page }) => {
      await page.route('https://tiles.openfreemap.org/**', route => route.abort())
      await page.setViewportSize({ width, height: 900 })
      await gotoRender(page, `chart map { title = "Trip" tiles = "light" center = "2,46" zoom = 5 ${options} scene "Far" { zoom = 2 } scene "Close" { zoom = 6 } }`)
      const credit = page.locator('.bc-frame-source')
      const next = page.locator('[data-action="next"]')
      const readLayout = async () => {
        const frame = await page.locator('.bc-frame').boundingBox()
        const button = await next.boundingBox()
        return { height: frame!.height, x: button!.x, y: button!.y }
      }
      await expect(credit).toContainText('OpenFreeMap')
      const layout = await readLayout()

      await next.click()
      await expect(credit).toHaveText('Map: Natural Earth')
      expect(await readLayout()).toEqual(layout)

      await page.setViewportSize({ width: width - 20, height: 900 })
      await page.waitForTimeout(400)
      const narrowed = await readLayout()
      await next.click()
      await expect(credit).toContainText('OpenFreeMap')
      await page.waitForTimeout(1000)
      expect(await readLayout()).toEqual(narrowed)
    })
  }
}
