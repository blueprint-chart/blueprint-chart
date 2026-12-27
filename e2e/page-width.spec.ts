import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { urlSafeB64Encode } from './support/bpc64'

const RUNTIME = readFileSync(new URL('../packages/lib/dist/lib/lib.iife.js', import.meta.url))
const BAR = 'chart bar-vertical { title = "Bars" data { "A" = 10 "B" = 20 } }'
const WIDE_BAR = BAR.replace('data', 'sizing = "fixed" fixedWidth = 900 data')
const SCENES = BAR.replace(/}$/, 'scene "One" { title = "First" } scene "Two" { title = "Second" } }')

async function openEmbed(page: Page, baseURL: string, dsl: string) {
  await page.setViewportSize({ width: 900, height: 800 })
  await page.route('**/embed-runtime.js', route => route.fulfill({ contentType: 'text/javascript', body: RUNTIME }))
  const body = `<!doctype html><body><script type="application/blueprint-chart">${dsl}</script><script src="/embed-runtime.js"></script>`
  await page.route('**/embed-host', route => route.fulfill({ contentType: 'text/html', body }))
  await page.goto(`${baseURL}/embed-host`)
  const frame = page.frameLocator('iframe')
  await expect(frame.locator('.bc-frame-body svg')).toBeVisible()
  return frame
}

async function openArticle(page: Page, dsl: string) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(dsl)}`)
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Export' }).click()
  await expect(page).toHaveURL(/\/export$/)
  await expect(page.locator('.export-article__column .bc-frame-body svg')).toBeVisible()
}

test('a script-tag embed follows the width of the page and stays on its scene', async ({ page, baseURL }) => {
  const frame = await openEmbed(page, baseURL!, SCENES)
  const next = frame.getByRole('button', { name: 'Next scene' })
  await next.click()
  await next.click()
  await expect(frame.locator('.bc-frame-title')).toHaveText('Second')
  await page.setViewportSize({ width: 375, height: 800 })
  const svg = frame.locator('.bc-frame-body svg')
  const width = async () => (await svg.boundingBox())!.width
  await expect.poll(width).toBeLessThanOrEqual(375)
  await expect(frame.locator('.bc-frame-title')).toHaveText('Second')
  await expect(next).toBeVisible()
})

test('the export page has no cut content once narrowed', async ({ page }) => {
  await openArticle(page, BAR)
  await page.setViewportSize({ width: 375, height: 900 })
  const canvas = page.locator('.export-panel__canvas')
  const overflow = () => canvas.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)
  await expect.poll(overflow).toBe(0)
  const svg = page.locator('.export-article__column .bc-frame-body svg')
  const width = async () => (await svg.boundingBox())!.width
  await expect.poll(width).toBeLessThanOrEqual(375)
})

test('the article still grows around a chart with a large fixed width', async ({ page }) => {
  await openArticle(page, WIDE_BAR)
  const widthOf = async (selector: string) => (await page.locator(selector).boundingBox())!.width
  expect(await widthOf('.export-panel__canvas__card')).toBe(900)
  expect(await widthOf('.export-article__column')).toBeGreaterThanOrEqual(900)
})
