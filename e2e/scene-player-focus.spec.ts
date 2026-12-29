import { test, expect } from '@playwright/test'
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
